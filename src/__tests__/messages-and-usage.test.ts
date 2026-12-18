import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

const {
  mockAuthenticateVirtualKey,
  mockGetActiveProviderCredential,
  mockRecordProxyUsage,
  mockDbSelect,
} = vi.hoisted(() => ({
  mockAuthenticateVirtualKey: vi.fn(),
  mockGetActiveProviderCredential: vi.fn(),
  mockRecordProxyUsage: vi.fn(),
  mockDbSelect: vi.fn(),
}));

vi.mock("@/lib/proxy-service", () => ({
  authenticateVirtualKey: mockAuthenticateVirtualKey,
  getActiveProviderCredential: mockGetActiveProviderCredential,
  isModelAllowedForKey: () => true,
  recordProxyUsage: mockRecordProxyUsage,
}));

vi.mock("@/db", () => ({
  db: {
    select: mockDbSelect,
  },
}));

import * as anthropicModule from "../lib/providers/anthropic";
import { POST as postMessages } from "../app/api/v1/messages/route";
import { GET as getUsage } from "../app/api/v1/usage/route";

const mockVirtualKey = {
  id: "vk-1",
  projectId: "proj-1",
  providerKeyId: null,
  name: "Claude Code Key",
  keyHash: "hash",
  keyPrefix: "sk-obs-1234",
  encryptedKey: null,
  isActive: true,
  logPrompts: true,
  budgetLimitUsd: "5.000000",
  spentUsd: "1.250000",
  rateLimitRpm: null,
  allowedModels: null,
  expiresAt: null,
  createdAt: new Date(),
};

function makeMessagesReq(body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest("http://localhost:3000/api/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("executeNativeAnthropicMessages (unit)", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("forwards anthropic-version/beta headers and counts cache tokens in non-streaming mode", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          id: "msg_1",
          type: "message",
          role: "assistant",
          content: [{ type: "text", text: "Hello from Claude!" }],
          usage: {
            input_tokens: 10,
            cache_creation_input_tokens: 20,
            cache_read_input_tokens: 30,
            output_tokens: 15,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const res = await anthropicModule.executeNativeAnthropicMessages({
      apiKey: "sk-ant-real",
      body: {
        model: "claude-sonnet-4-20250514",
        max_tokens: 1024,
        messages: [{ role: "user", content: "Hi" }],
      },
      anthropicVersion: "2023-06-01",
      anthropicBeta: "prompt-caching-2024-07-31",
    });

    expect(res.statusCode).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>)["x-api-key"]).toBe("sk-ant-real");
    expect((init.headers as Record<string, string>)["anthropic-beta"]).toBe(
      "prompt-caching-2024-07-31"
    );

    const usage = await res.usagePromise;
    expect(usage.inputTokens).toBe(60); // 10 + 20 + 30
    expect(usage.outputTokens).toBe(15);
    expect(usage.totalTokens).toBe(75);
    expect(usage.responseText).toBe("Hello from Claude!");
  });

  it("passes native SSE stream verbatim and flushes final buffer on done", async () => {
    const encoder = new TextEncoder();
    const sseBody = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":12,"cache_read_input_tokens":8}}}\n\n'
          )
        );
        controller.enqueue(
          encoder.encode(
            'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hi there"}}\n\n'
          )
        );
        // No trailing newline to verify buffer flush on done
        controller.enqueue(
          encoder.encode('data: {"type":"message_delta","usage":{"output_tokens":9}}')
        );
        controller.close();
      },
    });

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(sseBody, { status: 200, headers: { "Content-Type": "text/event-stream" } })
    ) as unknown as typeof fetch;

    const res = await anthropicModule.executeNativeAnthropicMessages({
      apiKey: "sk-ant-real",
      body: {
        model: "claude-sonnet-4-20250514",
        stream: true,
        messages: [{ role: "user", content: "Hi" }],
      },
    });

    expect(res.stream).toBeDefined();
    const reader = res.stream!.getReader();
    let rawOutput = "";
    const decoder = new TextDecoder();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      rawOutput += decoder.decode(value, { stream: true });
    }
    expect(rawOutput).toContain("event: message_start");
    expect(rawOutput).toContain("Hi there");

    const usage = await res.usagePromise;
    expect(usage.inputTokens).toBe(20); // 12 + 8
    expect(usage.outputTokens).toBe(9);
    expect(usage.totalTokens).toBe(29);
    expect(usage.responseText).toBe("Hi there");
  });
});

describe("POST /api/v1/messages", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRecordProxyUsage.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns Anthropic-formatted 429 error when budget is exceeded", async () => {
    mockAuthenticateVirtualKey.mockResolvedValue({
      ok: false,
      status: 429,
      message: "Virtual key budget limit exceeded",
    });

    const res = await postMessages(
      makeMessagesReq({
        model: "claude-sonnet-4-20250514",
        messages: [{ role: "user", content: "hi" }],
      })
    );

    expect(res.status).toBe(429);
    const json = (await res.json()) as { type: string; error: { type: string; message: string } };
    expect(json.type).toBe("error");
    expect(json.error.type).toBe("rate_limit_error");
  });

  it("returns 503 when no Anthropic vault key is active", async () => {
    mockAuthenticateVirtualKey.mockResolvedValue({ ok: true, virtualKey: mockVirtualKey });
    mockGetActiveProviderCredential.mockResolvedValue(null);

    const res = await postMessages(
      makeMessagesReq({
        model: "claude-sonnet-4-20250514",
        messages: [{ role: "user", content: "hi" }],
      })
    );

    expect(res.status).toBe(503);
  });

  it("forwards native Anthropic request and records usage under /v1/messages", async () => {
    mockAuthenticateVirtualKey.mockResolvedValue({ ok: true, virtualKey: mockVirtualKey });
    mockGetActiveProviderCredential.mockResolvedValue({
      apiKey: "sk-ant-vault",
      baseUrl: null,
    });
    vi.spyOn(anthropicModule, "executeNativeAnthropicMessages").mockResolvedValue({
      statusCode: 200,
      responseJson: { id: "msg_1", content: [{ type: "text", text: "OK" }] },
      usagePromise: Promise.resolve({
        inputTokens: 10,
        outputTokens: 5,
        totalTokens: 15,
        responseText: "OK",
      }),
    });

    const res = await postMessages(
      makeMessagesReq(
        {
          model: "claude-sonnet-4-20250514",
          system: "Be concise.",
          messages: [{ role: "user", content: "hi" }],
        },
        { "anthropic-version": "2023-06-01" }
      )
    );

    expect(res.status).toBe(200);
    await new Promise((r) => setTimeout(r, 10));
    expect(mockRecordProxyUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "anthropic",
        model: "claude-sonnet-4-20250514",
        endpoint: "/v1/messages",
        inputTokens: 10,
        outputTokens: 5,
      })
    );
  });
});

describe("GET /api/v1/usage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when virtual key is invalid", async () => {
    mockAuthenticateVirtualKey.mockResolvedValue({
      ok: false,
      status: 401,
      message: "Invalid virtual key",
    });

    const req = new NextRequest("http://localhost:3000/api/v1/usage");
    const res = await getUsage(req);
    expect(res.status).toBe(401);
  });

  it("returns key metadata, remaining budget, and aggregated usage totals", async () => {
    mockAuthenticateVirtualKey.mockResolvedValue({ ok: true, virtualKey: mockVirtualKey });

    mockDbSelect
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([{ name: "Claude Code Project" }]),
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () =>
            Promise.resolve([
              {
                totalRequests: 14,
                totalInputTokens: 3200,
                totalOutputTokens: 1100,
                totalTokens: 4300,
              },
            ]),
        }),
      });

    const req = new NextRequest("http://localhost:3000/api/v1/usage?range=30d", {
      headers: { Authorization: "Bearer sk-obs-1234" },
    });
    const res = await getUsage(req);
    expect(res.status).toBe(200);

    const json = (await res.json()) as {
      key: { name: string; projectName: string };
      budget: { spentUsd: string; budgetLimitUsd: string; remainingUsd: string };
      usage: { range: string; totalRequests: number; totalTokens: number };
    };
    expect(json.key.name).toBe("Claude Code Key");
    expect(json.key.projectName).toBe("Claude Code Project");
    expect(json.budget.remainingUsd).toBe("3.750000");
    expect(json.usage.range).toBe("30d");
    expect(json.usage.totalRequests).toBe(14);
    expect(json.usage.totalTokens).toBe(4300);
  });
});
