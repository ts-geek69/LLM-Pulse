import { NextRequest, NextResponse } from "next/server";
import {
  authenticateVirtualKey,
  getActiveProviderCredential,
  isModelAllowedForKey,
  recordProxyUsage,
} from "@/lib/proxy-service";
import { executeNativeAnthropicMessages } from "@/lib/providers/anthropic";
import { buildRateLimitHeaders, consumeVirtualKeyRpm } from "@/lib/key-rate-limit";
import { buildCacheKey, getCachedResponse, storeCachedResponse } from "@/lib/cache";
import { readJsonWithLimit } from "@/lib/http";

const MAX_PROXY_BODY_BYTES = 2 * 1024 * 1024; // 2 MB

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function anthropicError(status: number, type: string, message: string) {
  return NextResponse.json(
    {
      type: "error",
      error: { type, message },
    },
    { status }
  );
}

export async function POST(req: NextRequest) {
  const startedAt = Date.now();

  const authResult = await authenticateVirtualKey(req.headers);
  if (!authResult.ok) {
    const errType =
      authResult.status === 429
        ? "rate_limit_error"
        : authResult.status === 403
        ? "permission_error"
        : "authentication_error";
    return anthropicError(authResult.status, errType, authResult.message);
  }

  const rpm = consumeVirtualKeyRpm(
    authResult.virtualKey.id,
    authResult.virtualKey.rateLimitRpm
  );
  const rateLimitHeaders = buildRateLimitHeaders(rpm);
  if (!rpm.allowed) {
    return NextResponse.json(
      {
        type: "error",
        error: {
          type: "rate_limit_error",
          message: `Virtual key rate limit exceeded (${rpm.limit} requests/min)`,
        },
      },
      { status: 429, headers: rateLimitHeaders }
    );
  }

  const parsedBody = await readJsonWithLimit<Record<string, unknown>>(req, MAX_PROXY_BODY_BYTES);
  if (!parsedBody.ok) {
    return anthropicError(parsedBody.status, "invalid_request_error", parsedBody.error);
  }
  const body = parsedBody.data;

  const model = typeof body.model === "string" ? body.model.trim() : "";
  if (!model || !Array.isArray(body.messages)) {
    return anthropicError(
      400,
      "invalid_request_error",
      "Fields 'model' and 'messages' are required"
    );
  }

  if (!isModelAllowedForKey(authResult.virtualKey, model, "anthropic")) {
    return NextResponse.json(
      {
        type: "error",
        error: {
          type: "permission_error",
          message: `Model '${model}' is not allowed for this virtual key`,
        },
      },
      { status: 403, headers: rateLimitHeaders }
    );
  }

  const cacheTtl = authResult.virtualKey.cacheTtlSeconds ?? 0;
  const bypassCache = req.headers.get("x-llm-pulse-no-cache") === "true";
  const cacheEligible =
    !body.stream && cacheTtl > 0 && authResult.virtualKey.logPrompts && !bypassCache;
  const cacheKey = cacheEligible
    ? buildCacheKey({
        endpoint: "/v1/messages",
        provider: "anthropic",
        providerKeyId: authResult.virtualKey.providerKeyId,
        model,
        body: body as unknown as Record<string, unknown>,
      })
    : null;

  const promptPayloadForCache =
    body.system !== undefined
      ? { system: body.system, messages: body.messages }
      : body.messages;

  if (cacheKey) {
    try {
      const cached = await getCachedResponse(authResult.virtualKey.projectId, cacheKey);
      if (cached) {
        recordProxyUsage({
          virtualKey: authResult.virtualKey,
          provider: "anthropic",
          model,
          endpoint: "/v1/messages",
          isStreaming: false,
          promptJson: promptPayloadForCache,
          responseText: cached.responseText ?? "",
          inputTokens: cached.inputTokens,
          outputTokens: cached.outputTokens,
          totalTokens: cached.inputTokens + cached.outputTokens,
          latencyMs: Date.now() - startedAt,
          cacheHit: true,
          statusCode: 200,
        }).catch((err) => {
          console.error("Failed to record cached Anthropic usage:", err);
        });

        return NextResponse.json(cached.responseJson, {
          status: 200,
          headers: {
            "X-LLM-Pulse-Provider": "anthropic",
            "X-LLM-Pulse-Cache": "HIT",
            ...rateLimitHeaders,
          },
        });
      }
    } catch (err) {
      console.error("Anthropic response cache lookup failed:", err);
    }
  }

  const credential = await getActiveProviderCredential(
    "anthropic",
    authResult.virtualKey.providerKeyId
  );
  if (!credential) {
    return anthropicError(
      503,
      "api_error",
      "No active API key configured in vault for provider 'anthropic'"
    );
  }

  try {
    const result = await executeNativeAnthropicMessages({
      apiKey: credential.apiKey,
      baseUrl: credential.baseUrl,
      body,
      anthropicVersion: req.headers.get("anthropic-version"),
      anthropicBeta: req.headers.get("anthropic-beta"),
    });

    const isStreaming = Boolean(result.stream);
    const promptPayload =
      body.system !== undefined
        ? { system: body.system, messages: body.messages }
        : body.messages;

    result.usagePromise
      .then(async (usage) => {
        await recordProxyUsage({
          virtualKey: authResult.virtualKey,
          provider: "anthropic",
          model,
          endpoint: "/v1/messages",
          isStreaming,
          promptJson: promptPayload,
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
            provider: "anthropic",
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
        console.error("Failed to record native Anthropic usage:", err);
      });

    if (result.stream) {
      return new Response(result.stream, {
        status: result.statusCode,
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
          "X-LLM-Pulse-Provider": "anthropic",
          ...rateLimitHeaders,
        },
      });
    }

    return NextResponse.json(result.responseJson, {
      status: result.statusCode,
      headers: {
        "X-LLM-Pulse-Provider": "anthropic",
        ...(cacheKey ? { "X-LLM-Pulse-Cache": "MISS" } : {}),
        ...rateLimitHeaders,
      },
    });
  } catch (err) {
    console.error("Upstream Anthropic proxy error:", err);
    recordProxyUsage({
      virtualKey: authResult.virtualKey,
      provider: "anthropic",
      model,
      endpoint: "/v1/messages",
      isStreaming: Boolean(body.stream),
      promptJson: body.messages,
      responseText: "",
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      latencyMs: Date.now() - startedAt,
      statusCode: 502,
      errorMessage: "Upstream provider request failed",
    }).catch(() => {});

    return anthropicError(502, "api_error", "Upstream provider request failed");
  }
}
