import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import {
  buildRateLimitHeaders,
  clearVirtualKeyRpm,
  consumeVirtualKeyRpm,
} from "../lib/key-rate-limit";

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

import { POST as postChat } from "../app/api/v1/chat/completions/route";
import { POST as postMessages } from "../app/api/v1/messages/route";

describe("consumeVirtualKeyRpm (unit)", () => {
  beforeEach(() => {
    clearVirtualKeyRpm();
  });

  it("allows unlimited requests when limitRpm is null", () => {
    for (let i = 0; i < 20; i++) {
      const res = consumeVirtualKeyRpm("vk-unlim", null, 1000 + i);
      expect(res.allowed).toBe(true);
      expect(res.limit).toBeNull();
      expect(buildRateLimitHeaders(res)).toEqual({});
    }
  });

  it("enforces sliding 60s window and resets after 60 seconds", () => {
    const t0 = 1_000_000;
    const r1 = consumeVirtualKeyRpm("vk-2rpm", 2, t0);
    expect(r1).toEqual({ allowed: true, limit: 2, remaining: 1, retryAfterSec: 0 });

    const r2 = consumeVirtualKeyRpm("vk-2rpm", 2, t0 + 10_000);
    expect(r2).toEqual({ allowed: true, limit: 2, remaining: 0, retryAfterSec: 0 });

    const r3 = consumeVirtualKeyRpm("vk-2rpm", 2, t0 + 20_000);
    expect(r3.allowed).toBe(false);
    expect(r3.remaining).toBe(0);
    expect(r3.retryAfterSec).toBe(40);
    expect(buildRateLimitHeaders(r3)).toEqual({
      "X-RateLimit-Limit": "2",
      "X-RateLimit-Remaining": "0",
      "Retry-After": "40",
    });

    // At t0 + 60_001, the first request at t0 has expired from the 60s window
    const r4 = consumeVirtualKeyRpm("vk-2rpm", 2, t0 + 60_001);
    expect(r4.allowed).toBe(true);
    expect(r4.remaining).toBe(0);
  });
});

describe("Per-key RPM enforcement on proxy routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearVirtualKeyRpm();
    mockRecordProxyUsage.mockResolvedValue(undefined);
  });

  it("returns 429 with X-RateLimit-* and Retry-After on /api/v1/chat/completions", async () => {
    mockAuthenticateVirtualKey.mockResolvedValue({
      ok: true,
      virtualKey: {
        id: "vk-chat-limit",
        projectId: "proj-1",
        providerKeyId: null,
        name: "limited",
        keyHash: "h",
        keyPrefix: "sk-obs-1",
        encryptedKey: null,
        isActive: true,
        logPrompts: true,
        budgetLimitUsd: null,
        spentUsd: "0",
        rateLimitRpm: 1,
        allowedModels: null,
        expiresAt: null,
        createdAt: new Date(),
      },
    });
    mockResolveProviderAndModel.mockReturnValue({ provider: "openai", model: "gpt-4o-mini" });
    mockGetProviderAdapter.mockReturnValue({
      name: "openai",
      executeChatCompletion: vi.fn().mockResolvedValue({
        statusCode: 200,
        responseJson: { id: "cmpl-1", choices: [] },
        usagePromise: Promise.resolve({
          inputTokens: 5,
          outputTokens: 5,
          totalTokens: 10,
          responseText: "hi",
        }),
      }),
    });
    mockGetActiveProviderCredential.mockResolvedValue({ apiKey: "sk-real", baseUrl: null });

    const makeReq = () =>
      new NextRequest("http://localhost:3000/api/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: "gpt-4o-mini", messages: [{ role: "user", content: "hi" }] }),
      });

    const res1 = await postChat(makeReq());
    expect(res1.status).toBe(200);
    expect(res1.headers.get("X-RateLimit-Limit")).toBe("1");
    expect(res1.headers.get("X-RateLimit-Remaining")).toBe("0");

    const res2 = await postChat(makeReq());
    expect(res2.status).toBe(429);
    expect(res2.headers.get("X-RateLimit-Limit")).toBe("1");
    expect(res2.headers.get("X-RateLimit-Remaining")).toBe("0");
    expect(Number(res2.headers.get("Retry-After"))).toBeGreaterThan(0);
  });

  it("returns Anthropic-formatted 429 on /api/v1/messages when RPM exceeded", async () => {
    mockAuthenticateVirtualKey.mockResolvedValue({
      ok: true,
      virtualKey: {
        id: "vk-msg-limit",
        projectId: "proj-1",
        providerKeyId: null,
        name: "limited",
        keyHash: "h",
        keyPrefix: "sk-obs-1",
        encryptedKey: null,
        isActive: true,
        logPrompts: true,
        budgetLimitUsd: null,
        spentUsd: "0",
        rateLimitRpm: 1,
        allowedModels: null,
        expiresAt: null,
        createdAt: new Date(),
      },
    });
    mockGetActiveProviderCredential.mockResolvedValue(null);

    const makeReq = () =>
      new NextRequest("http://localhost:3000/api/v1/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "claude-sonnet-4-20250514",
          messages: [{ role: "user", content: "hi" }],
        }),
      });

    // 1st call consumes the 1 RPM slot (returns 503 because vault key is mocked null)
    const res1 = await postMessages(makeReq());
    expect(res1.status).toBe(503);

    // 2nd call is blocked at 429 before hitting vault/upstream
    const res2 = await postMessages(makeReq());
    expect(res2.status).toBe(429);
    const json = (await res2.json()) as { type: string; error: { type: string } };
    expect(json.type).toBe("error");
    expect(json.error.type).toBe("rate_limit_error");
    expect(res2.headers.get("X-RateLimit-Limit")).toBe("1");
  });
});
