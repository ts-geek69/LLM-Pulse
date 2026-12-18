import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const {
  mockAuthenticateVirtualKey,
  mockGetActiveProviderCredential,
  mockRecordProxyUsage,
  mockGetProviderAdapter,
  mockResolveProviderAndModel,
} = vi.hoisted(() => ({
  mockAuthenticateVirtualKey: vi.fn(),
  mockGetActiveProviderCredential: vi.fn(),
  mockRecordProxyUsage: vi.fn(),
  mockGetProviderAdapter: vi.fn(),
  mockResolveProviderAndModel: vi.fn(),
}));

vi.mock("@/lib/proxy-service", () => ({
  authenticateVirtualKey: mockAuthenticateVirtualKey,
  getActiveProviderCredential: mockGetActiveProviderCredential,
  isModelAllowedForKey: () => true,
  recordProxyUsage: mockRecordProxyUsage,
}));

vi.mock("@/lib/providers/registry", () => ({
  getProviderAdapter: mockGetProviderAdapter,
  resolveProviderAndModel: mockResolveProviderAndModel,
}));

import { POST } from "../app/api/v1/chat/completions/route";

function makeRequest(body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest("http://localhost:3000/api/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const mockVirtualKey = {
  id: "vk-1",
  projectId: "proj-1",
  providerKeyId: null,
  name: "default",
  keyHash: "hash",
  keyPrefix: "sk-obs-1234",
  encryptedKey: null,
  isActive: true,
  logPrompts: true,
  budgetLimitUsd: null,
  spentUsd: "0",
  rateLimitRpm: null,
  allowedModels: null,
  expiresAt: null,
  createdAt: new Date(),
};

describe("POST /api/v1/chat/completions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRecordProxyUsage.mockResolvedValue(undefined);
    mockResolveProviderAndModel.mockReturnValue({
      provider: "openai",
      model: "gpt-4o-mini",
    });
  });

  it("returns authentication error status when virtual key auth fails", async () => {
    mockAuthenticateVirtualKey.mockResolvedValueOnce({
      ok: false,
      status: 429,
      message: "Virtual key budget limit exceeded",
    });

    const res = await POST(
      makeRequest({ model: "gpt-4o-mini", messages: [{ role: "user", content: "hi" }] })
    );
    expect(res.status).toBe(429);
    await expect(res.json()).resolves.toEqual({
      error: {
        message: "Virtual key budget limit exceeded",
        type: "authentication_error",
      },
    });
  });

  it("returns 400 on invalid JSON body", async () => {
    mockAuthenticateVirtualKey.mockResolvedValueOnce({
      ok: true,
      virtualKey: mockVirtualKey,
    });

    const res = await POST(makeRequest("{not-valid-json"));
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({
      error: { message: "Invalid JSON request body", type: "invalid_request_error" },
    });
  });

  it("returns 400 when model or messages are missing", async () => {
    mockAuthenticateVirtualKey.mockResolvedValueOnce({
      ok: true,
      virtualKey: mockVirtualKey,
    });

    const res = await POST(makeRequest({ model: "gpt-4o-mini" }));
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({
      error: {
        message: "Fields 'model' and 'messages' are required",
        type: "invalid_request_error",
      },
    });
  });

  it("returns 400 when provider adapter is unsupported", async () => {
    mockAuthenticateVirtualKey.mockResolvedValueOnce({
      ok: true,
      virtualKey: mockVirtualKey,
    });
    mockResolveProviderAndModel.mockReturnValueOnce({
      provider: "cohere",
      model: "command-r",
    });
    mockGetProviderAdapter.mockReturnValueOnce(undefined);

    const res = await POST(
      makeRequest({ model: "cohere/command-r", messages: [{ role: "user", content: "hi" }] })
    );
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({
      error: { message: "Unsupported provider: cohere", type: "invalid_request_error" },
    });
  });

  it("returns 503 when no active provider key is configured", async () => {
    mockAuthenticateVirtualKey.mockResolvedValueOnce({
      ok: true,
      virtualKey: mockVirtualKey,
    });
    mockGetProviderAdapter.mockReturnValueOnce({
      name: "openai",
      executeChatCompletion: vi.fn(),
    });
    mockGetActiveProviderCredential.mockResolvedValueOnce(null);

    const res = await POST(
      makeRequest({ model: "gpt-4o-mini", messages: [{ role: "user", content: "hi" }] })
    );
    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toEqual({
      error: {
        message: "No active API key configured in vault for provider 'openai'",
        type: "configuration_error",
      },
    });
  });

  it("proxies non-streaming completion and records usage", async () => {
    mockAuthenticateVirtualKey.mockResolvedValueOnce({
      ok: true,
      virtualKey: mockVirtualKey,
    });
    mockGetActiveProviderCredential.mockResolvedValueOnce({
      apiKey: "sk-upstream",
      baseUrl: null,
    });
    const executeChatCompletion = vi.fn().mockResolvedValueOnce({
      statusCode: 200,
      responseJson: { id: "chatcmpl-1", choices: [{ message: { content: "ok" } }] },
      usagePromise: Promise.resolve({
        inputTokens: 10,
        outputTokens: 5,
        totalTokens: 15,
        responseText: "ok",
      }),
    });
    mockGetProviderAdapter.mockReturnValueOnce({
      name: "openai",
      executeChatCompletion,
    });

    const res = await POST(
      makeRequest({ model: "gpt-4o-mini", messages: [{ role: "user", content: "hi" }] })
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("X-LLM-Pulse-Provider")).toBe("openai");
    await expect(res.json()).resolves.toEqual({
      id: "chatcmpl-1",
      choices: [{ message: { content: "ok" } }],
    });

    // Wait a microtask for async usagePromise.then -> recordProxyUsage
    await new Promise((r) => setTimeout(r, 0));
    expect(mockRecordProxyUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "openai",
        model: "gpt-4o-mini",
        isStreaming: false,
        inputTokens: 10,
        outputTokens: 5,
        totalTokens: 15,
        statusCode: 200,
      })
    );
  });

  it("proxies streaming completion with SSE headers", async () => {
    mockAuthenticateVirtualKey.mockResolvedValueOnce({
      ok: true,
      virtualKey: mockVirtualKey,
    });
    mockGetActiveProviderCredential.mockResolvedValueOnce({
      apiKey: "sk-upstream",
      baseUrl: null,
    });

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("data: [DONE]\n\n"));
        controller.close();
      },
    });

    mockGetProviderAdapter.mockReturnValueOnce({
      name: "openai",
      executeChatCompletion: vi.fn().mockResolvedValueOnce({
        statusCode: 200,
        stream,
        usagePromise: Promise.resolve({
          inputTokens: 4,
          outputTokens: 2,
          totalTokens: 6,
          responseText: "hi",
        }),
      }),
    });

    const res = await POST(
      makeRequest({
        model: "gpt-4o-mini",
        messages: [{ role: "user", content: "hi" }],
        stream: true,
      })
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/event-stream");
    expect(res.headers.get("X-LLM-Pulse-Provider")).toBe("openai");
  });

  it("returns 502 and records error usage when adapter throws", async () => {
    mockAuthenticateVirtualKey.mockResolvedValueOnce({
      ok: true,
      virtualKey: mockVirtualKey,
    });
    mockGetActiveProviderCredential.mockResolvedValueOnce({
      apiKey: "sk-upstream",
      baseUrl: null,
    });
    mockGetProviderAdapter.mockReturnValueOnce({
      name: "openai",
      executeChatCompletion: vi.fn().mockRejectedValueOnce(new Error("ECONNREFUSED")),
    });

    const res = await POST(
      makeRequest({ model: "gpt-4o-mini", messages: [{ role: "user", content: "hi" }] })
    );

    expect(res.status).toBe(502);
    await expect(res.json()).resolves.toEqual({
      error: { message: "ECONNREFUSED", type: "proxy_error" },
    });
    expect(mockRecordProxyUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 502,
        errorMessage: "ECONNREFUSED",
      })
    );
  });
});
