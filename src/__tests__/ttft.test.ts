import { describe, it, expect, vi, afterEach } from "vitest";
import { openAIAdapter } from "../lib/providers/openai";
import { anthropicAdapter } from "../lib/providers/anthropic";

describe("Streaming firstTokenAt (TTFT) tracking", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("records firstTokenAt on OpenAI streaming delta", async () => {
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode('data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n')
        );
        controller.enqueue(
          encoder.encode('data: {"usage":{"prompt_tokens":5,"completion_tokens":1}}\n\n')
        );
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
      },
    });

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } })
    ) as unknown as typeof fetch;

    const before = Date.now();
    const res = await openAIAdapter.executeChatCompletion({
      apiKey: "sk-test",
      model: "gpt-4o-mini",
      body: {
        model: "gpt-4o-mini",
        stream: true,
        messages: [{ role: "user", content: "hi" }],
      },
    });

    const reader = res.stream!.getReader();
    while (!(await reader.read()).done) {}

    const usage = await res.usagePromise;
    expect(usage.firstTokenAt).toBeDefined();
    expect(usage.firstTokenAt!).toBeGreaterThanOrEqual(before);
    expect(usage.responseText).toBe("Hello");
  });

  it("records firstTokenAt on Anthropic streaming delta", async () => {
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode('data: {"type":"message_start","message":{"usage":{"input_tokens":7}}}\n\n')
        );
        controller.enqueue(
          encoder.encode(
            'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hi"}}\n\n'
          )
        );
        controller.enqueue(
          encoder.encode('data: {"type":"message_delta","usage":{"output_tokens":2}}\n\n')
        );
        controller.close();
      },
    });

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } })
    ) as unknown as typeof fetch;

    const before = Date.now();
    const res = await anthropicAdapter.executeChatCompletion({
      apiKey: "sk-ant-test",
      model: "claude-sonnet-4-20250514",
      body: {
        model: "claude-sonnet-4-20250514",
        stream: true,
        messages: [{ role: "user", content: "hi" }],
      },
    });

    const reader = res.stream!.getReader();
    while (!(await reader.read()).done) {}

    const usage = await res.usagePromise;
    expect(usage.firstTokenAt).toBeDefined();
    expect(usage.firstTokenAt!).toBeGreaterThanOrEqual(before);
    expect(usage.responseText).toBe("Hi");
  });
});
