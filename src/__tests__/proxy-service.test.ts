import { describe, it, expect, vi, beforeEach } from "vitest";
import { encryptSecret } from "../lib/crypto";

const {
  mockSelect,
  mockFrom,
  mockWhere,
  mockLimit,
  mockInsert,
  mockValues,
  mockUpdate,
  mockSet,
  mockUpdateWhere,
  mockCalculateCostUsd,
} = vi.hoisted(() => ({
  mockSelect: vi.fn(),
  mockFrom: vi.fn(),
  mockWhere: vi.fn(),
  mockLimit: vi.fn(),
  mockInsert: vi.fn(),
  mockValues: vi.fn(),
  mockUpdate: vi.fn(),
  mockSet: vi.fn(),
  mockUpdateWhere: vi.fn(),
  mockCalculateCostUsd: vi.fn(),
}));

vi.mock("@/db", () => ({
  db: {
    select: mockSelect,
    insert: mockInsert,
    update: mockUpdate,
  },
}));

vi.mock("@/db/schema", () => ({
  virtualKeys: {
    id: "id",
    keyHash: "key_hash",
    spentUsd: "spent_usd",
  },
  providerKeys: {
    provider: "provider",
    isActive: "is_active",
  },
  requestLogs: {},
}));

vi.mock("../lib/pricing", () => ({
  calculateCostUsd: mockCalculateCostUsd,
}));

import {
  authenticateVirtualKey,
  extractBearerOrApiKey,
  getActiveProviderCredential,
  recordProxyUsage,
} from "../lib/proxy-service";

describe("extractBearerOrApiKey", () => {
  it("extracts bearer token case-insensitively or falls back to x-api-key", () => {
    expect(
      extractBearerOrApiKey(new Headers({ authorization: "bearer sk-obs-123" }))
    ).toBe("sk-obs-123");
    expect(
      extractBearerOrApiKey(new Headers({ "x-api-key": "  sk-obs-456  " }))
    ).toBe("sk-obs-456");
    expect(extractBearerOrApiKey(new Headers())).toBeNull();
  });
});

describe("authenticateVirtualKey", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelect.mockReturnValue({ from: mockFrom });
    mockFrom.mockReturnValue({ where: mockWhere });
    mockWhere.mockReturnValue({ limit: mockLimit });
  });

  it("returns 401 when key header is missing", async () => {
    const res = await authenticateVirtualKey(new Headers());
    expect(res).toEqual({
      ok: false,
      status: 401,
      message: "Missing Authorization Bearer virtual key",
    });
  });

  it("returns 401 when virtual key is not found", async () => {
    mockLimit.mockResolvedValueOnce([]);
    const res = await authenticateVirtualKey(
      new Headers({ authorization: "Bearer sk-obs-invalid" })
    );
    expect(res).toEqual({
      ok: false,
      status: 401,
      message: "Invalid virtual key",
    });
  });

  it("returns 403 when virtual key is disabled", async () => {
    mockLimit.mockResolvedValueOnce([
      { id: "vk-1", isActive: false, budgetLimitUsd: null, spentUsd: "0" },
    ]);
    const res = await authenticateVirtualKey(
      new Headers({ authorization: "Bearer sk-obs-disabled" })
    );
    expect(res).toEqual({
      ok: false,
      status: 403,
      message: "Virtual key is disabled",
    });
  });

  it("returns 429 when virtual key budget limit is reached or exceeded", async () => {
    mockLimit.mockResolvedValueOnce([
      { id: "vk-1", isActive: true, budgetLimitUsd: "10.000000", spentUsd: "10.000000" },
    ]);
    const res = await authenticateVirtualKey(
      new Headers({ authorization: "Bearer sk-obs-overbudget" })
    );
    expect(res).toEqual({
      ok: false,
      status: 429,
      message: "Virtual key budget limit exceeded",
    });
  });

  it("returns ok with virtualKey when active and within budget", async () => {
    const vk = {
      id: "vk-1",
      projectId: "proj-1",
      isActive: true,
      logPrompts: true,
      budgetLimitUsd: "10.000000",
      spentUsd: "2.500000",
    };
    mockLimit.mockResolvedValueOnce([vk]);
    const res = await authenticateVirtualKey(
      new Headers({ "x-api-key": "sk-obs-valid" })
    );
    expect(res).toEqual({ ok: true, virtualKey: vk });
  });
});

describe("getActiveProviderCredential", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelect.mockReturnValue({ from: mockFrom });
    mockFrom.mockReturnValue({ where: mockWhere });
    mockWhere.mockReturnValue({ limit: mockLimit });
  });

  it("returns null when no active provider key exists", async () => {
    mockLimit.mockResolvedValueOnce([]);
    const cred = await getActiveProviderCredential("openai");
    expect(cred).toBeNull();
  });

  it("decrypts and returns active provider credential", async () => {
    const encryptedKey = encryptSecret("sk-real-provider-secret");
    mockLimit.mockResolvedValueOnce([
      {
        encryptedKey,
        baseUrl: "https://custom.openai.local/v1",
      },
    ]);

    const cred = await getActiveProviderCredential("openai");
    expect(cred).toEqual({
      apiKey: "sk-real-provider-secret",
      baseUrl: "https://custom.openai.local/v1",
    });
  });
});

describe("recordProxyUsage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsert.mockReturnValue({ values: mockValues });
    mockValues.mockResolvedValueOnce(undefined);
    mockUpdate.mockReturnValue({ set: mockSet });
    mockSet.mockReturnValue({ where: mockUpdateWhere });
    mockUpdateWhere.mockResolvedValueOnce(undefined);
  });

  it("logs prompt/response and increments spentUsd when logPrompts is true and cost > 0", async () => {
    mockCalculateCostUsd.mockResolvedValueOnce(0.0125);

    await recordProxyUsage({
      virtualKey: {
        id: "vk-1",
        projectId: "proj-1",
        providerKeyId: null,
        name: "dev",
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
        alert80SentAt: null,
        alert100SentAt: null,
        cacheTtlSeconds: null,
        budgetPeriod: "lifetime",
        budgetResetAt: null,
        createdAt: new Date(),
      },
      provider: "openai",
      model: "gpt-4o-mini",
      endpoint: "/v1/chat/completions",
      isStreaming: false,
      promptJson: [{ role: "user", content: "hi" }],
      responseText: "hello",
      inputTokens: 10,
      outputTokens: 5,
      totalTokens: 15,
      latencyMs: 120,
      statusCode: 200,
    });

    expect(mockValues).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: "proj-1",
        virtualKeyId: "vk-1",
        promptJson: [{ role: "user", content: "hi" }],
        responseText: "hello",
        costUsd: "0.01250000",
        statusCode: 200,
      })
    );
    expect(mockUpdate).toHaveBeenCalledTimes(1);
  });

  it("omits prompt/response when logPrompts is false and skips spentUsd update when cost is 0", async () => {
    mockCalculateCostUsd.mockResolvedValueOnce(0);

    await recordProxyUsage({
      virtualKey: {
        id: "vk-2",
        projectId: "proj-1",
        providerKeyId: null,
        name: "private",
        keyHash: "hash",
        keyPrefix: "sk-obs-5678",
        encryptedKey: null,
        isActive: true,
        logPrompts: false,
        budgetLimitUsd: null,
        spentUsd: "0",
        rateLimitRpm: null,
        allowedModels: null,
        expiresAt: null,
        alert80SentAt: null,
        alert100SentAt: null,
        cacheTtlSeconds: null,
        budgetPeriod: "lifetime",
        budgetResetAt: null,
        createdAt: new Date(),
      },
      provider: "anthropic",
      model: "claude-3-5-sonnet",
      endpoint: "/v1/chat/completions",
      isStreaming: true,
      promptJson: [{ role: "user", content: "secret" }],
      responseText: "secret reply",
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      latencyMs: 50,
      statusCode: 502,
      errorMessage: "Bad gateway",
    });

    expect(mockValues).toHaveBeenCalledWith(
      expect.objectContaining({
        promptJson: null,
        responseText: null,
        errorMessage: "Bad gateway",
      })
    );
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("increments spentUsd with 8-decimal precision for sub-micro-dollar costs", async () => {
    mockCalculateCostUsd.mockResolvedValueOnce(0.00000012);

    await recordProxyUsage({
      virtualKey: {
        id: "vk-3",
        projectId: "proj-1",
        providerKeyId: null,
        name: "micro",
        keyHash: "hash",
        keyPrefix: "sk-obs-9999",
        encryptedKey: null,
        isActive: true,
        logPrompts: false,
        budgetLimitUsd: "1.000000",
        spentUsd: "0",
        rateLimitRpm: null,
        allowedModels: null,
        expiresAt: null,
        alert80SentAt: null,
        alert100SentAt: null,
        cacheTtlSeconds: null,
        budgetPeriod: "lifetime",
        budgetResetAt: null,
        createdAt: new Date(),
      },
      provider: "openai",
      model: "gpt-4o-mini",
      endpoint: "/v1/chat/completions",
      isStreaming: false,
      promptJson: [],
      responseText: "ok",
      inputTokens: 1,
      outputTokens: 1,
      totalTokens: 2,
      latencyMs: 10,
      statusCode: 200,
    });

    expect(mockUpdate).toHaveBeenCalledTimes(1);
    const setArg = mockSet.mock.calls[0][0];
    expect(JSON.stringify(setArg)).toContain("0.00000012");
  });
});
