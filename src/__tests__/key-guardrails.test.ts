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

vi.mock("@/lib/proxy-service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/proxy-service")>();
  return {
    ...actual,
    authenticateVirtualKey: mockAuthenticateVirtualKey,
    getActiveProviderCredential: mockGetActiveProviderCredential,
    recordProxyUsage: mockRecordProxyUsage,
  };
});

vi.mock("@/lib/providers/registry", () => ({
  getProviderAdapter: mockGetProviderAdapter,
  resolveProviderAndModel: mockResolveProviderAndModel,
}));

import { isModelAllowedForKey } from "../lib/proxy-service";
import { POST as postChat } from "../app/api/v1/chat/completions/route";
import { POST as postMessages } from "../app/api/v1/messages/route";

const baseKey = {
  id: "vk-guard-1",
  projectId: "proj-1",
  providerKeyId: null,
  name: "restricted",
  keyHash: "h",
  keyPrefix: "sk-obs-1",
  encryptedKey: null,
  isActive: true,
  logPrompts: true,
  budgetLimitUsd: null,
  spentUsd: "0",
  budgetPeriod: "lifetime",
  budgetResetAt: null,
  rateLimitRpm: null,
  allowedModels: ["gpt-4o-mini", "anthropic/claude-3-5-haiku-20241022"],
  expiresAt: null,
  alert80SentAt: null,
  alert100SentAt: null,
  cacheTtlSeconds: null,
  createdAt: new Date(),
};

describe("isModelAllowedForKey (unit)", () => {
  it("allows all models when allowedModels is null or empty", () => {
    expect(isModelAllowedForKey({ ...baseKey, allowedModels: null }, "gpt-4o", "openai")).toBe(
      true
    );
    expect(isModelAllowedForKey({ ...baseKey, allowedModels: [] }, "gpt-4o", "openai")).toBe(true);
  });

  it("matches exact model name or provider/model prefix case-insensitively", () => {
    expect(isModelAllowedForKey(baseKey, "gpt-4o-mini", "openai")).toBe(true);
    expect(isModelAllowedForKey(baseKey, "GPT-4O-MINI", "openai")).toBe(true);
    expect(isModelAllowedForKey(baseKey, "claude-3-5-haiku-20241022", "anthropic")).toBe(true);
    expect(isModelAllowedForKey(baseKey, "gpt-4o", "openai")).toBe(false);
    expect(isModelAllowedForKey(baseKey, "claude-sonnet-4-20250514", "anthropic")).toBe(false);
  });
});

describe("Allowed models enforcement on proxy routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRecordProxyUsage.mockResolvedValue(undefined);
  });

  it("returns 403 on /api/v1/chat/completions when model is not allowed", async () => {
    mockAuthenticateVirtualKey.mockResolvedValue({ ok: true, virtualKey: baseKey });
    mockResolveProviderAndModel.mockReturnValue({ provider: "openai", model: "gpt-4o" });

    const req = new NextRequest("http://localhost:3000/api/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "gpt-4o", messages: [{ role: "user", content: "hi" }] }),
    });

    const res = await postChat(req);
    expect(res.status).toBe(403);
    const json = (await res.json()) as { error: { type: string; message: string } };
    expect(json.error.type).toBe("permission_error");
    expect(json.error.message).toContain("gpt-4o");
  });

  it("returns Anthropic-formatted 403 on /api/v1/messages when model is not allowed", async () => {
    mockAuthenticateVirtualKey.mockResolvedValue({ ok: true, virtualKey: baseKey });

    const req = new NextRequest("http://localhost:3000/api/v1/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "claude-sonnet-4-20250514",
        messages: [{ role: "user", content: "hi" }],
      }),
    });

    const res = await postMessages(req);
    expect(res.status).toBe(403);
    const json = (await res.json()) as { type: string; error: { type: string; message: string } };
    expect(json.type).toBe("error");
    expect(json.error.type).toBe("permission_error");
    expect(json.error.message).toContain("claude-sonnet-4-20250514");
  });

  it("passes pinned providerKeyId to getActiveProviderCredential", async () => {
    const pinnedKey = { ...baseKey, allowedModels: null, providerKeyId: "pk-specific-99" };
    mockAuthenticateVirtualKey.mockResolvedValue({ ok: true, virtualKey: pinnedKey });
    mockResolveProviderAndModel.mockReturnValue({ provider: "openai", model: "gpt-4o-mini" });
    mockGetProviderAdapter.mockReturnValue({
      name: "openai",
      executeChatCompletion: vi.fn().mockResolvedValue({
        statusCode: 200,
        responseJson: { id: "cmpl-1", choices: [] },
        usagePromise: Promise.resolve({
          inputTokens: 1,
          outputTokens: 1,
          totalTokens: 2,
          responseText: "ok",
        }),
      }),
    });
    mockGetActiveProviderCredential.mockResolvedValue({ apiKey: "sk-pinned", baseUrl: null });

    const req = new NextRequest("http://localhost:3000/api/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "gpt-4o-mini", messages: [{ role: "user", content: "hi" }] }),
    });

    const res = await postChat(req);
    expect(res.status).toBe(200);
    expect(mockGetActiveProviderCredential).toHaveBeenCalledWith("openai", "pk-specific-99");
  });
});
