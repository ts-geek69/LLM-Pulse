import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { openAIAdapter } from "../lib/providers/openai";
import { anthropicAdapter } from "../lib/providers/anthropic";
import {
  getProviderAdapter,
  resolveProviderAndModel,
  SUPPORTED_PROVIDERS,
} from "../lib/providers/registry";

function makeSseStream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
}

async function readAllStreamText(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let out = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    out += decoder.decode(value, { stream: true });
  }
  out += decoder.decode();
  return out;
}

describe("provider registry", () => {
  it("lists supported providers and returns adapters case-insensitively", () => {
    expect(SUPPORTED_PROVIDERS).toEqual(["openai", "anthropic"]);
    expect(getProviderAdapter("openai")).toBe(openAIAdapter);
    expect(getProviderAdapter("ANTHROPIC")).toBe(anthropicAdapter);
    expect(getProviderAdapter("unknown")).toBeUndefined();
  });

  it("resolves explicit prefixes, claude auto-detection, and openai fallback", () => {
    expect(resolveProviderAndModel("  anthropic/claude-3-5-sonnet-20241022  ")).toEqual({
      provider: "anthropic",
      model: "claude-3-5-sonnet-20241022",
    });
    expect(resolveProviderAndModel("claude-3-7-sonnet")).toEqual({
      provider: "anthropic",
      model: "claude-3-7-sonnet",
    });
    expect(resolveProviderAndModel("custom-org/my-model")).toEqual({
      provider: "openai",
      model: "custom-org/my-model",
    });
  });
});

describe("openAIAdapter", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("handles non-streaming chat completion and custom baseUrl", async () => {
    const payload = {
      id: "chatcmpl-123",
      object: "chat.completion",
      choices: [{ index: 0, message: { role: "assistant", content: "Hello world!" } }],
      usage: { prompt_tokens: 12, completion_tokens: 5, total_tokens: 17 },
    };

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify(payload), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    const result = await openAIAdapter.executeChatCompletion({
      apiKey: "sk-test-openai",
      baseUrl: "https://proxy.example.com/v1/",
      model: "gpt-4o-mini",
      body: {
        model: "openai/gpt-4o-mini",
        messages: [{ role: "user", content: "Hi" }],
      },
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://proxy.example.com/v1/chat/completions");
    expect(init?.method).toBe("POST");
    expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer sk-test-openai");
    expect(JSON.parse(init?.body as string)).toEqual({
      model: "gpt-4o-mini",
      messages: [{ role: "user", content: "Hi" }],
    });

    expect(result.statusCode).toBe(200);
    expect(result.stream).toBeUndefined();
    expect(result.responseJson).toEqual(payload);
    await expect(result.usagePromise).resolves.toEqual({
      inputTokens: 12,
      outputTokens: 5,
      totalTokens: 17,
      responseText: "Hello world!",
      errorMessage: undefined,
    });
  });

  it("handles non-JSON upstream error responses", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response("Bad Gateway", { status: 502 })
    );

    const result = await openAIAdapter.executeChatCompletion({
      apiKey: "sk-test",
      model: "gpt-4o",
      body: { model: "gpt-4o", messages: [{ role: "user", content: "Hi" }] },
    });

    expect(fetchMock.mock.calls[0][0]).toBe("https://api.openai.com/v1/chat/completions");
    expect(result.statusCode).toBe(502);
    expect(result.responseJson).toEqual({ error: { message: "Bad Gateway" } });
    await expect(result.usagePromise).resolves.toEqual({
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      responseText: "",
      errorMessage: "Bad Gateway",
    });
  });

  it("streams SSE pass-through and extracts delta text and usage", async () => {
    const sse = makeSseStream([
      'data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":" there"}}]}\n\n',
      'data: {"choices":[],"usage":{"prompt_tokens":10,"completion_tokens":4,"total_tokens":14}}\n\n',
      "data: [DONE]\n\n",
    ]);

    fetchMock.mockResolvedValueOnce(
      new Response(sse, {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      })
    );

    const result = await openAIAdapter.executeChatCompletion({
      apiKey: "sk-test",
      model: "gpt-4o-mini",
      body: {
        model: "gpt-4o-mini",
        messages: [{ role: "user", content: "Hi" }],
        stream: true,
      },
    });

    const sentBody = JSON.parse(fetchMock.mock.calls[0][1]?.body as string);
    expect(sentBody.stream_options).toEqual({ include_usage: true });

    expect(result.statusCode).toBe(200);
    expect(result.stream).toBeDefined();

    const streamedText = await readAllStreamText(result.stream!);
    expect(streamedText).toContain('data: {"choices":[{"delta":{"content":"Hello"}}]}');
    expect(streamedText).toContain("data: [DONE]");

    await expect(result.usagePromise).resolves.toEqual({
      inputTokens: 10,
      outputTokens: 4,
      totalTokens: 14,
      responseText: "Hello there",
      firstTokenAt: expect.any(Number),
    });
  });

  it("resolves usagePromise with errorMessage when stream reading fails", async () => {
    const failingStream = new ReadableStream<Uint8Array>({
      pull() {
        throw new Error("Upstream connection reset");
      },
    });

    fetchMock.mockResolvedValueOnce(
      new Response(failingStream, { status: 200 })
    );

    const result = await openAIAdapter.executeChatCompletion({
      apiKey: "sk-test",
      model: "gpt-4o-mini",
      body: {
        model: "gpt-4o-mini",
        messages: [{ role: "user", content: "Hi" }],
        stream: true,
      },
    });

    await expect(readAllStreamText(result.stream!)).rejects.toThrow("Upstream connection reset");
    await expect(result.usagePromise).resolves.toMatchObject({
      errorMessage: "Upstream connection reset",
    });
  });

  it("whitelists allowed fields and forces stream_options.include_usage when streaming", async () => {
    const sse = makeSseStream(["data: [DONE]\n\n"]);
    fetchMock.mockResolvedValueOnce(
      new Response(sse, { status: 200, headers: { "Content-Type": "text/event-stream" } })
    );

    await openAIAdapter.executeChatCompletion({
      apiKey: "sk-test",
      model: "gpt-4o-mini",
      body: {
        model: "gpt-4o-mini",
        messages: [{ role: "user", content: "Hi" }],
        stream: true,
        stream_options: { include_usage: false },
        extra_untrusted_field: "should-be-stripped",
      } as never,
    });

    const sentBody = JSON.parse(fetchMock.mock.calls[0][1]?.body as string);
    expect(sentBody.stream_options).toEqual({ include_usage: true });
    expect(sentBody.extra_untrusted_field).toBeUndefined();
  });
});

describe("anthropicAdapter", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("translates OpenAI request to Anthropic Messages API and normalizes non-streaming response", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: "msg_123",
          content: [
            { type: "text", text: "Part 1. " },
            { type: "text", text: "Part 2." },
          ],
          stop_reason: "max_tokens",
          usage: { input_tokens: 20, output_tokens: 8 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const result = await anthropicAdapter.executeChatCompletion({
      apiKey: "sk-ant-test",
      baseUrl: "https://anthropic-proxy.local",
      model: "claude-3-5-sonnet-20241022",
      body: {
        model: "anthropic/claude-3-5-sonnet-20241022",
        messages: [
          { role: "system", content: "Be concise." },
          { role: "user", content: [{ type: "text", text: "Hello" }] },
        ],
        max_completion_tokens: 512,
        temperature: 0.2,
        top_p: 0.9,
        stop: "END",
      },
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://anthropic-proxy.local/v1/messages");
    const headers = init?.headers as Record<string, string>;
    expect(headers["x-api-key"]).toBe("sk-ant-test");
    expect(headers["anthropic-version"]).toBe("2023-06-01");

    expect(JSON.parse(init?.body as string)).toEqual({
      model: "claude-3-5-sonnet-20241022",
      messages: [{ role: "user", content: "Hello" }],
      max_tokens: 512,
      stream: false,
      system: "Be concise.",
      temperature: 0.2,
      top_p: 0.9,
      stop_sequences: ["END"],
    });

    expect(result.statusCode).toBe(200);
    expect(result.responseJson).toMatchObject({
      id: "msg_123",
      object: "chat.completion",
      model: "claude-3-5-sonnet-20241022",
      choices: [
        {
          index: 0,
          message: { role: "assistant", content: "Part 1. Part 2." },
          finish_reason: "length",
        },
      ],
      usage: {
        prompt_tokens: 20,
        completion_tokens: 8,
        total_tokens: 28,
      },
    });

    await expect(result.usagePromise).resolves.toEqual({
      inputTokens: 20,
      outputTokens: 8,
      totalTokens: 28,
      responseText: "Part 1. Part 2.",
    });
  });

  it("handles Anthropic upstream error responses", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ error: { type: "authentication_error", message: "Invalid x-api-key" } }),
        { status: 401 }
      )
    );

    const result = await anthropicAdapter.executeChatCompletion({
      apiKey: "bad-key",
      model: "claude-3-5-sonnet-20241022",
      body: {
        model: "claude-3-5-sonnet-20241022",
        messages: [{ role: "user", content: "Hi" }],
      },
    });

    expect(result.statusCode).toBe(401);
    await expect(result.usagePromise).resolves.toEqual({
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      responseText: "",
      errorMessage: "Invalid x-api-key",
    });
  });

  it("translates Anthropic SSE events into OpenAI chat.completion.chunk stream", async () => {
    const anthropicSse = makeSseStream([
      'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":15}}}\n\n',
      'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hi "}}\n\n',
      'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Claude!"}}\n\n',
      'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":6}}\n\n',
    ]);

    fetchMock.mockResolvedValueOnce(
      new Response(anthropicSse, {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      })
    );

    const result = await anthropicAdapter.executeChatCompletion({
      apiKey: "sk-ant-test",
      model: "claude-sonnet-4-20250514",
      body: {
        model: "claude-sonnet-4-20250514",
        messages: [{ role: "user", content: "Hello" }],
        stream: true,
      },
    });

    expect(result.statusCode).toBe(200);
    expect(result.stream).toBeDefined();

    const output = await readAllStreamText(result.stream!);
    const dataLines = output
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.startsWith("data: "));

    expect(dataLines[dataLines.length - 1]).toBe("data: [DONE]");

    const chunks = dataLines
      .slice(0, -1)
      .map((l) => JSON.parse(l.slice(6)));

    expect(chunks[0].choices[0].delta).toEqual({ role: "assistant" });
    expect(chunks[1].choices[0].delta).toEqual({ content: "Hi " });
    expect(chunks[2].choices[0].delta).toEqual({ content: "Claude!" });
    expect(chunks[3].choices[0].finish_reason).toBe("stop");
    expect(chunks[3].usage).toEqual({
      prompt_tokens: 15,
      completion_tokens: 6,
      total_tokens: 21,
    });

    await expect(result.usagePromise).resolves.toEqual({
      inputTokens: 15,
      outputTokens: 6,
      totalTokens: 21,
      responseText: "Hi Claude!",
      firstTokenAt: expect.any(Number),
    });
  });

  it("resolves usagePromise with errorMessage when Anthropic stream fails", async () => {
    const failingStream = new ReadableStream<Uint8Array>({
      pull() {
        throw new Error("Anthropic stream aborted");
      },
    });

    fetchMock.mockResolvedValueOnce(new Response(failingStream, { status: 200 }));

    const result = await anthropicAdapter.executeChatCompletion({
      apiKey: "sk-ant-test",
      model: "claude-sonnet-4-20250514",
      body: {
        model: "claude-sonnet-4-20250514",
        messages: [{ role: "user", content: "Hello" }],
        stream: true,
      },
    });

    await expect(readAllStreamText(result.stream!)).rejects.toThrow("Anthropic stream aborted");
    await expect(result.usagePromise).resolves.toMatchObject({
      errorMessage: "Anthropic stream aborted",
    });
  });
});
