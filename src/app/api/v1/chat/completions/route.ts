import { NextRequest, NextResponse } from "next/server";
import {
  authenticateVirtualKey,
  getActiveProviderCredential,
  isModelAllowedForKey,
  recordProxyUsage,
} from "@/lib/proxy-service";
import { getProviderAdapter, resolveProviderAndModel } from "@/lib/providers/registry";
import { OpenAIChatRequest } from "@/lib/providers/types";
import { buildRateLimitHeaders, consumeVirtualKeyRpm } from "@/lib/key-rate-limit";
import { buildCacheKey, getCachedResponse, storeCachedResponse } from "@/lib/cache";
import { readJsonWithLimit } from "@/lib/http";

const MAX_PROXY_BODY_BYTES = 2 * 1024 * 1024; // 2 MB

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const startedAt = Date.now();

  const authResult = await authenticateVirtualKey(req.headers);
  if (!authResult.ok) {
    return NextResponse.json(
      { error: { message: authResult.message, type: "authentication_error" } },
      { status: authResult.status }
    );
  }

  const rpm = consumeVirtualKeyRpm(
    authResult.virtualKey.id,
    authResult.virtualKey.rateLimitRpm
  );
  const rateLimitHeaders = buildRateLimitHeaders(rpm);
  if (!rpm.allowed) {
    return NextResponse.json(
      {
        error: {
          message: `Virtual key rate limit exceeded (${rpm.limit} requests/min)`,
          type: "rate_limit_error",
        },
      },
      { status: 429, headers: rateLimitHeaders }
    );
  }

  const parsedBody = await readJsonWithLimit<OpenAIChatRequest>(req, MAX_PROXY_BODY_BYTES);
  if (!parsedBody.ok) {
    return NextResponse.json(
      { error: { message: parsedBody.error, type: "invalid_request_error" } },
      { status: parsedBody.status }
    );
  }
  const body = parsedBody.data;

  if (!body.model || !Array.isArray(body.messages)) {
    return NextResponse.json(
      { error: { message: "Fields 'model' and 'messages' are required", type: "invalid_request_error" } },
      { status: 400 }
    );
  }

  const { provider, model } = resolveProviderAndModel(body.model);
  if (!isModelAllowedForKey(authResult.virtualKey, model, provider)) {
    return NextResponse.json(
      {
        error: {
          message: `Model '${model}' is not allowed for this virtual key`,
          type: "permission_error",
        },
      },
      { status: 403, headers: rateLimitHeaders }
    );
  }
  const adapter = getProviderAdapter(provider);
  if (!adapter) {
    return NextResponse.json(
      { error: { message: `Unsupported provider: ${provider}`, type: "invalid_request_error" } },
      { status: 400 }
    );
  }

  const cacheTtl = authResult.virtualKey.cacheTtlSeconds ?? 0;
  const bypassCache = req.headers.get("x-llm-pulse-no-cache") === "true";
  const cacheEligible =
    !body.stream && cacheTtl > 0 && authResult.virtualKey.logPrompts && !bypassCache;
  const cacheKey = cacheEligible
    ? buildCacheKey({
        endpoint: "/v1/chat/completions",
        provider,
        providerKeyId: authResult.virtualKey.providerKeyId,
        model,
        body: body as unknown as Record<string, unknown>,
      })
    : null;

  if (cacheKey) {
    try {
      const cached = await getCachedResponse(authResult.virtualKey.projectId, cacheKey);
      if (cached) {
        recordProxyUsage({
          virtualKey: authResult.virtualKey,
          provider,
          model,
          endpoint: "/v1/chat/completions",
          isStreaming: false,
          promptJson: body.messages,
          responseText: cached.responseText ?? "",
          inputTokens: cached.inputTokens,
          outputTokens: cached.outputTokens,
          totalTokens: cached.inputTokens + cached.outputTokens,
          latencyMs: Date.now() - startedAt,
          cacheHit: true,
          statusCode: 200,
        }).catch((err) => {
          console.error("Failed to record cached proxy usage:", err);
        });

        return NextResponse.json(cached.responseJson, {
          status: 200,
          headers: {
            "X-LLM-Pulse-Provider": provider,
            "X-LLM-Pulse-Cache": "HIT",
            ...rateLimitHeaders,
          },
        });
      }
    } catch (err) {
      console.error("Response cache lookup failed:", err);
    }
  }

  const credential = await getActiveProviderCredential(
    provider,
    authResult.virtualKey.providerKeyId
  );
  if (!credential) {
    return NextResponse.json(
      {
        error: {
          message: `No active API key configured in vault for provider '${provider}'`,
          type: "configuration_error",
        },
      },
      { status: 503 }
    );
  }

  try {
    const result = await adapter.executeChatCompletion({
      apiKey: credential.apiKey,
      baseUrl: credential.baseUrl,
      model,
      body,
    });

    const isStreaming = Boolean(result.stream);

    // Record usage asynchronously once the response/stream completes
    result.usagePromise
      .then(async (usage) => {
        await recordProxyUsage({
          virtualKey: authResult.virtualKey,
          provider,
          model,
          endpoint: "/v1/chat/completions",
          isStreaming,
          promptJson: body.messages,
          responseText: usage.responseText,
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          totalTokens: usage.totalTokens,
          latencyMs: Date.now() - startedAt,
          ttftMs:
            usage.firstTokenAt !== undefined
              ? Math.max(0, usage.firstTokenAt - startedAt)
              : undefined,
          statusCode: result.statusCode,
          errorMessage: usage.errorMessage,
        });

        if (
          cacheKey &&
          cacheTtl > 0 &&
          !isStreaming &&
          result.statusCode >= 200 &&
          result.statusCode < 300 &&
          result.responseJson
        ) {
          await storeCachedResponse({
            projectId: authResult.virtualKey.projectId,
            cacheKey,
            provider,
            model,
            responseJson: result.responseJson,
            responseText: usage.responseText || null,
            inputTokens: usage.inputTokens,
            outputTokens: usage.outputTokens,
            ttlSeconds: cacheTtl,
          });
        }
      })
      .catch((err) => {
        console.error("Failed to record proxy usage:", err);
      });

    if (result.stream) {
      return new Response(result.stream, {
        status: result.statusCode,
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
          "X-LLM-Pulse-Provider": provider,
          ...rateLimitHeaders,
        },
      });
    }

    return NextResponse.json(result.responseJson, {
      status: result.statusCode,
      headers: {
        "X-LLM-Pulse-Provider": provider,
        ...(cacheKey ? { "X-LLM-Pulse-Cache": "MISS" } : {}),
        ...rateLimitHeaders,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Upstream proxy error";
    recordProxyUsage({
      virtualKey: authResult.virtualKey,
      provider,
      model,
      endpoint: "/v1/chat/completions",
      isStreaming: Boolean(body.stream),
      promptJson: body.messages,
      responseText: "",
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      latencyMs: Date.now() - startedAt,
      statusCode: 502,
      errorMessage: message,
    }).catch(() => {});

    return NextResponse.json(
      { error: { message, type: "proxy_error" } },
      { status: 502 }
    );
  }
}
