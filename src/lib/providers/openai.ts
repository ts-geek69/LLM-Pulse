import { OpenAIChatRequest, ProviderAdapter, ProxyExecutionResult } from "./types";

const DEFAULT_OPENAI_BASE = "https://api.openai.com";
const UPSTREAM_TIMEOUT_MS = 60_000;

const ALLOWED_OPENAI_FIELDS = [
  "messages",
  "temperature",
  "max_tokens",
  "max_completion_tokens",
  "top_p",
  "frequency_penalty",
  "presence_penalty",
  "stop",
  "response_format",
  "tools",
  "tool_choice",
  "seed",
  "user",
  "stream",
] as const;

export const openAIAdapter: ProviderAdapter = {
  name: "openai",

  async executeChatCompletion({ apiKey, baseUrl, model, body }): Promise<ProxyExecutionResult> {
    const base = (baseUrl || DEFAULT_OPENAI_BASE).replace(/\/+$/, "");
    const url = base.endsWith("/v1") ? `${base}/chat/completions` : `${base}/v1/chat/completions`;

    const isStreaming = Boolean(body.stream);
    const upstreamBody: Record<string, unknown> = {
      model,
    };

    for (const field of ALLOWED_OPENAI_FIELDS) {
      if (body[field] !== undefined) {
        upstreamBody[field] = body[field];
      }
    }

    if (isStreaming) {
      upstreamBody.stream_options = { include_usage: true };
    }

    const upstreamRes = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(upstreamBody),
      redirect: "error",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });

    if (!upstreamRes.ok || !isStreaming || !upstreamRes.body) {
      const text = await upstreamRes.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = { error: { message: text || "Upstream error" } };
      }

      const jsonObj = parsed as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
        error?: { message?: string };
      };

      const inputTokens = jsonObj.usage?.prompt_tokens ?? 0;
      const outputTokens = jsonObj.usage?.completion_tokens ?? 0;
      const totalTokens = jsonObj.usage?.total_tokens ?? inputTokens + outputTokens;
      const responseText = jsonObj.choices?.[0]?.message?.content ?? "";
      const errorMessage = !upstreamRes.ok
        ? jsonObj.error?.message ?? `HTTP ${upstreamRes.status}`
        : undefined;

      return {
        statusCode: upstreamRes.status,
        responseJson: parsed,
        usagePromise: Promise.resolve({
          inputTokens,
          outputTokens,
          totalTokens,
          responseText,
          errorMessage,
        }),
      };
    }

    // Streaming SSE pass-through with usage & text extraction
    let resolveUsage!: (val: {
      inputTokens: number;
      outputTokens: number;
      totalTokens: number;
      responseText: string;
      firstTokenAt?: number;
      errorMessage?: string;
    }) => void;

    const usagePromise = new Promise<{
      inputTokens: number;
      outputTokens: number;
      totalTokens: number;
      responseText: string;
      firstTokenAt?: number;
      errorMessage?: string;
    }>((resolve) => {
      resolveUsage = resolve;
    });

    const reader = upstreamRes.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let responseText = "";
    let firstTokenAt: number | undefined;
    let inputTokens = 0;
    let outputTokens = 0;
    let totalTokens = 0;

    const processLines = (lines: string[]) => {
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const dataStr = trimmed.slice(5).trim();
        if (dataStr === "[DONE]") continue;
        try {
          const chunk = JSON.parse(dataStr) as {
            choices?: Array<{ delta?: { content?: string } }>;
            usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
          };
          const deltaContent = chunk.choices?.[0]?.delta?.content;
          if (typeof deltaContent === "string") {
            if (firstTokenAt === undefined && deltaContent.length > 0) {
              firstTokenAt = Date.now();
            }
            responseText += deltaContent;
          }
          if (chunk.usage) {
            inputTokens = chunk.usage.prompt_tokens ?? inputTokens;
            outputTokens = chunk.usage.completion_tokens ?? outputTokens;
            totalTokens = chunk.usage.total_tokens ?? inputTokens + outputTokens;
          }
        } catch {
          // Ignore partial JSON lines
        }
      }
    };

    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const { done, value } = await reader.read();
          if (done) {
            buffer += decoder.decode();
            if (buffer.length > 0) {
              processLines(buffer.split("\n"));
              buffer = "";
            }
            resolveUsage({
              inputTokens,
              outputTokens,
              totalTokens: totalTokens || inputTokens + outputTokens,
              responseText,
              firstTokenAt,
            });
            controller.close();
            return;
          }

          controller.enqueue(value);

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          processLines(lines);
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Stream read error";
          resolveUsage({
            inputTokens,
            outputTokens,
            totalTokens: totalTokens || inputTokens + outputTokens,
            responseText,
            firstTokenAt,
            errorMessage: msg,
          });
          controller.error(err);
        }
      },
      cancel() {
        reader.cancel();
        resolveUsage({
          inputTokens,
          outputTokens,
          totalTokens: totalTokens || inputTokens + outputTokens,
          responseText,
          firstTokenAt,
        });
      },
    });

    return {
      statusCode: upstreamRes.status,
      stream,
      usagePromise,
    };
  },
};
