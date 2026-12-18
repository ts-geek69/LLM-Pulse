import { ChatMessage, OpenAIChatRequest, ProviderAdapter, ProxyExecutionResult } from "./types";

const DEFAULT_ANTHROPIC_BASE = "https://api.anthropic.com";
const ANTHROPIC_VERSION = "2023-06-01";
const UPSTREAM_TIMEOUT_MS = 60_000;

function extractTextContent(content: ChatMessage["content"]): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .filter((part) => part.type === "text" && typeof part.text === "string")
      .map((part) => part.text)
      .join("\n");
  }
  return "";
}

function toAnthropicPayload(model: string, body: OpenAIChatRequest) {
  const systemParts: string[] = [];
  const messages: Array<{ role: "user" | "assistant"; content: string }> = [];

  for (const msg of body.messages ?? []) {
    if (msg.role === "system") {
      const text = extractTextContent(msg.content);
      if (text) systemParts.push(text);
    } else if (msg.role === "user" || msg.role === "assistant") {
      messages.push({
        role: msg.role,
        content: extractTextContent(msg.content),
      });
    }
  }

  const payload: Record<string, unknown> = {
    model,
    messages,
    max_tokens: body.max_completion_tokens ?? body.max_tokens ?? 4096,
    stream: Boolean(body.stream),
  };

  if (systemParts.length > 0) {
    payload.system = systemParts.join("\n\n");
  }
  if (body.temperature !== undefined) {
    payload.temperature = body.temperature;
  }
  if (body.top_p !== undefined) {
    payload.top_p = body.top_p;
  }
  if (body.stop !== undefined) {
    payload.stop_sequences = Array.isArray(body.stop) ? body.stop : [body.stop];
  }

  return payload;
}

export const anthropicAdapter: ProviderAdapter = {
  name: "anthropic",

  async executeChatCompletion({ apiKey, baseUrl, model, body }): Promise<ProxyExecutionResult> {
    const base = (baseUrl || DEFAULT_ANTHROPIC_BASE).replace(/\/+$/, "");
    const url = base.endsWith("/v1") ? `${base}/messages` : `${base}/v1/messages`;
    const isStreaming = Boolean(body.stream);
    const payload = toAnthropicPayload(model, body);

    const upstreamRes = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": ANTHROPIC_VERSION,
      },
      body: JSON.stringify(payload),
      redirect: "error",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });

    if (!upstreamRes.ok || !isStreaming || !upstreamRes.body) {
      const text = await upstreamRes.text();
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(text) as Record<string, unknown>;
      } catch {
        parsed = { error: { message: text || "Upstream error" } };
      }

      if (!upstreamRes.ok) {
        const errObj = parsed.error as { message?: string } | undefined;
        return {
          statusCode: upstreamRes.status,
          responseJson: parsed,
          usagePromise: Promise.resolve({
            inputTokens: 0,
            outputTokens: 0,
            totalTokens: 0,
            responseText: "",
            errorMessage: errObj?.message ?? `HTTP ${upstreamRes.status}`,
          }),
        };
      }

      const contentBlocks = (parsed.content as Array<{ type?: string; text?: string }>) ?? [];
      const responseText = contentBlocks
        .filter((b) => b.type === "text" && typeof b.text === "string")
        .map((b) => b.text)
        .join("");

      const usage = (parsed.usage as { input_tokens?: number; output_tokens?: number }) ?? {};
      const inputTokens = usage.input_tokens ?? 0;
      const outputTokens = usage.output_tokens ?? 0;
      const totalTokens = inputTokens + outputTokens;

      const openAIResponse = {
        id: (parsed.id as string) ?? `chatcmpl-${Date.now()}`,
        object: "chat.completion",
        created: Math.floor(Date.now() / 1000),
        model,
        choices: [
          {
            index: 0,
            message: {
              role: "assistant",
              content: responseText,
            },
            finish_reason: parsed.stop_reason === "max_tokens" ? "length" : "stop",
          },
        ],
        usage: {
          prompt_tokens: inputTokens,
          completion_tokens: outputTokens,
          total_tokens: totalTokens,
        },
      };

      return {
        statusCode: upstreamRes.status,
        responseJson: openAIResponse,
        usagePromise: Promise.resolve({
          inputTokens,
          outputTokens,
          totalTokens,
          responseText,
        }),
      };
    }

    // Translate Anthropic SSE stream -> OpenAI chat.completion.chunk SSE stream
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
    const encoder = new TextEncoder();
    let buffer = "";
    let responseText = "";
    let firstTokenAt: number | undefined;
    let inputTokens = 0;
    let outputTokens = 0;
    const streamId = `chatcmpl-${Date.now()}`;
    const created = Math.floor(Date.now() / 1000);

    const processLines = (
      lines: string[],
      controller: ReadableStreamDefaultController<Uint8Array>
    ) => {
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const dataStr = trimmed.slice(5).trim();
        if (!dataStr) continue;
        let event: {
          type?: string;
          message?: { usage?: { input_tokens?: number } };
          delta?: { type?: string; text?: string; stop_reason?: string };
          usage?: { output_tokens?: number };
          error?: { type?: string; message?: string };
        };
        try {
          event = JSON.parse(dataStr);
        } catch {
          // Ignore partial JSON lines
          continue;
        }

        if (event.type === "error") {
          const errMsg = event.error?.message ?? "Anthropic stream error";
          throw new Error(errMsg);
        } else if (event.type === "message_start" && event.message?.usage) {
          inputTokens = event.message.usage.input_tokens ?? inputTokens;
          const chunk = {
            id: streamId,
            object: "chat.completion.chunk",
            created,
            model,
            choices: [{ index: 0, delta: { role: "assistant" }, finish_reason: null }],
          };
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`));
        } else if (
          event.type === "content_block_delta" &&
          event.delta?.type === "text_delta" &&
          typeof event.delta.text === "string"
        ) {
          if (firstTokenAt === undefined && event.delta.text.length > 0) {
            firstTokenAt = Date.now();
          }
          responseText += event.delta.text;
          const chunk = {
            id: streamId,
            object: "chat.completion.chunk",
            created,
            model,
            choices: [
              { index: 0, delta: { content: event.delta.text }, finish_reason: null },
            ],
          };
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`));
        } else if (event.type === "message_delta") {
          if (event.usage?.output_tokens !== undefined) {
            outputTokens = event.usage.output_tokens;
          }
          const chunk = {
            id: streamId,
            object: "chat.completion.chunk",
            created,
            model,
            choices: [
              {
                index: 0,
                delta: {},
                finish_reason: event.delta?.stop_reason === "max_tokens" ? "length" : "stop",
              },
            ],
            usage: {
              prompt_tokens: inputTokens,
              completion_tokens: outputTokens,
              total_tokens: inputTokens + outputTokens,
            },
          };
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`));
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
              processLines(buffer.split("\n"), controller);
              buffer = "";
            }
            controller.enqueue(encoder.encode("data: [DONE]\n\n"));
            resolveUsage({
              inputTokens,
              outputTokens,
              totalTokens: inputTokens + outputTokens,
              responseText,
              firstTokenAt,
            });
            controller.close();
            return;
          }

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          processLines(lines, controller);
        } catch (err) {
          reader.cancel().catch(() => {});
          const msg = err instanceof Error ? err.message : "Stream read error";
          resolveUsage({
            inputTokens,
            outputTokens,
            totalTokens: inputTokens + outputTokens,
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
          totalTokens: inputTokens + outputTokens,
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

export async function executeNativeAnthropicMessages(params: {
  apiKey: string;
  baseUrl?: string | null;
  body: Record<string, unknown>;
  anthropicVersion?: string | null;
  anthropicBeta?: string | null;
}): Promise<ProxyExecutionResult> {
  const base = (params.baseUrl || DEFAULT_ANTHROPIC_BASE).replace(/\/+$/, "");
  const url = base.endsWith("/v1") ? `${base}/messages` : `${base}/v1/messages`;
  const isStreaming = Boolean(params.body.stream);

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "x-api-key": params.apiKey,
    "anthropic-version": params.anthropicVersion?.trim() || ANTHROPIC_VERSION,
  };
  if (params.anthropicBeta?.trim()) {
    headers["anthropic-beta"] = params.anthropicBeta.trim();
  }

  const upstreamRes = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(params.body),
    redirect: "error",
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });

  if (!upstreamRes.ok || !isStreaming || !upstreamRes.body) {
    const text = await upstreamRes.text();
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = { type: "error", error: { type: "api_error", message: text || "Upstream error" } };
    }

    if (!upstreamRes.ok) {
      const errObj = parsed.error as { message?: string } | undefined;
      return {
        statusCode: upstreamRes.status,
        responseJson: parsed,
        usagePromise: Promise.resolve({
          inputTokens: 0,
          outputTokens: 0,
          totalTokens: 0,
          responseText: "",
          errorMessage: errObj?.message ?? `HTTP ${upstreamRes.status}`,
        }),
      };
    }

    const contentBlocks = (parsed.content as Array<{ type?: string; text?: string }>) ?? [];
    const responseText = contentBlocks
      .filter((b) => b.type === "text" && typeof b.text === "string")
      .map((b) => b.text)
      .join("");

    const usage =
      (parsed.usage as {
        input_tokens?: number;
        output_tokens?: number;
        cache_creation_input_tokens?: number;
        cache_read_input_tokens?: number;
      }) ?? {};
    const inputTokens =
      (usage.input_tokens ?? 0) +
      (usage.cache_creation_input_tokens ?? 0) +
      (usage.cache_read_input_tokens ?? 0);
    const outputTokens = usage.output_tokens ?? 0;

    return {
      statusCode: upstreamRes.status,
      responseJson: parsed,
      usagePromise: Promise.resolve({
        inputTokens,
        outputTokens,
        totalTokens: inputTokens + outputTokens,
        responseText,
      }),
    };
  }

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
  let nativeFirstTokenAt: number | undefined;
  let inputTokens = 0;
  let outputTokens = 0;
  let streamError: string | undefined;

  const parseLines = (lines: string[]) => {
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const dataStr = trimmed.slice(5).trim();
      if (!dataStr || dataStr === "[DONE]") continue;
      try {
        const event = JSON.parse(dataStr) as {
          type?: string;
          message?: {
            usage?: {
              input_tokens?: number;
              cache_creation_input_tokens?: number;
              cache_read_input_tokens?: number;
            };
          };
          delta?: { type?: string; text?: string };
          usage?: { output_tokens?: number };
          error?: { message?: string };
        };

        if (event.type === "message_start" && event.message?.usage) {
          const u = event.message.usage;
          inputTokens =
            (u.input_tokens ?? 0) +
            (u.cache_creation_input_tokens ?? 0) +
            (u.cache_read_input_tokens ?? 0);
        } else if (
          event.type === "content_block_delta" &&
          event.delta?.type === "text_delta" &&
          typeof event.delta.text === "string"
        ) {
          if (nativeFirstTokenAt === undefined && event.delta.text.length > 0) {
            nativeFirstTokenAt = Date.now();
          }
          responseText += event.delta.text;
        } else if (event.type === "message_delta" && event.usage?.output_tokens !== undefined) {
          outputTokens = event.usage.output_tokens;
        } else if (event.type === "error") {
          streamError = event.error?.message ?? "Anthropic stream error";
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
          if (buffer.trim()) {
            parseLines(buffer.split("\n"));
            buffer = "";
          }
          resolveUsage({
            inputTokens,
            outputTokens,
            totalTokens: inputTokens + outputTokens,
            responseText,
            firstTokenAt: nativeFirstTokenAt,
            ...(streamError ? { errorMessage: streamError } : {}),
          });
          controller.close();
          return;
        }

        controller.enqueue(value);
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        parseLines(lines);
      } catch (err) {
        reader.cancel().catch(() => {});
        const msg = err instanceof Error ? err.message : "Stream read error";
        resolveUsage({
          inputTokens,
          outputTokens,
          totalTokens: inputTokens + outputTokens,
          responseText,
          firstTokenAt: nativeFirstTokenAt,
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
        totalTokens: inputTokens + outputTokens,
        responseText,
        firstTokenAt: nativeFirstTokenAt,
        ...(streamError ? { errorMessage: streamError } : {}),
      });
    },
  });

  return {
    statusCode: upstreamRes.status,
    stream,
    usagePromise,
  };
}
