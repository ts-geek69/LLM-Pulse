import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const {
  mockIsAdminAuthenticated,
  mockDbSelect,
  mockAuthenticateVirtualKey,
  mockConsumeVirtualKeyRpm,
  mockGetCachedResponse,
  mockRecordProxyUsage,
} = vi.hoisted(() => ({
  mockIsAdminAuthenticated: vi.fn(),
  mockDbSelect: vi.fn(),
  mockAuthenticateVirtualKey: vi.fn(),
  mockConsumeVirtualKeyRpm: vi.fn(),
  mockGetCachedResponse: vi.fn(),
  mockRecordProxyUsage: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  isAdminAuthenticated: mockIsAdminAuthenticated,
}));

vi.mock("@/db", () => ({
  db: {
    select: mockDbSelect,
  },
}));

vi.mock("@/db/schema", () => ({
  projects: { id: "id", name: "name", description: "description", createdAt: "createdAt" },
  virtualKeys: { id: "id", projectId: "projectId", name: "name" },
  requestLogs: {
    id: "id",
    projectId: "projectId",
    virtualKeyId: "virtualKeyId",
    provider: "provider",
    model: "model",
    endpoint: "endpoint",
    statusCode: "statusCode",
    cacheHit: "cacheHit",
    isStreaming: "isStreaming",
    inputTokens: "inputTokens",
    outputTokens: "outputTokens",
    totalTokens: "totalTokens",
    costUsd: "costUsd",
    latencyMs: "latencyMs",
    ttftMs: "ttftMs",
    promptJson: "promptJson",
    responseText: "responseText",
    errorMessage: "errorMessage",
    createdAt: "createdAt",
  },
}));

vi.mock("@/lib/proxy-service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/proxy-service")>();
  return {
    ...actual,
    authenticateVirtualKey: mockAuthenticateVirtualKey,
    recordProxyUsage: mockRecordProxyUsage,
  };
});

vi.mock("@/lib/key-rate-limit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/key-rate-limit")>();
  return {
    ...actual,
    consumeVirtualKeyRpm: mockConsumeVirtualKeyRpm,
  };
});

vi.mock("@/lib/cache", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/cache")>();
  return {
    ...actual,
    getCachedResponse: mockGetCachedResponse,
  };
});

import { buildCsv, escapeCsvCell } from "../lib/csv";
import { buildCacheKey } from "../lib/cache";
import { GET as exportLogsGet } from "../app/api/admin/logs/export/route";
import { GET as exportProjectsGet } from "../app/api/admin/projects/export/route";
import { POST as postChat } from "../app/api/v1/chat/completions/route";

describe("CSV export & Response Cache", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsAdminAuthenticated.mockResolvedValue(true);
    mockConsumeVirtualKeyRpm.mockReturnValue({ allowed: true, limit: null, remaining: null, resetAt: 0 });
    mockRecordProxyUsage.mockResolvedValue(undefined);
  });

  it("escapes CSV cells and neutralizes formula injection prefixes", () => {
    expect(escapeCsvCell("=cmd|'/C calc'!A0")).toBe("'=cmd|'/C calc'!A0");
    expect(escapeCsvCell("+SUM(A1:A2)")).toBe("'+SUM(A1:A2)");
    expect(escapeCsvCell('hello, "world"')).toBe('"hello, ""world"""');

    const csv = buildCsv(["Col1", "Col2"], [["ok", "=1+1"]]);
    expect(csv).toBe("Col1,Col2\r\nok,'=1+1");
  });

  it("buildCacheKey is deterministic for identical payloads and changes on model/message diff", () => {
    const k1 = buildCacheKey({
      endpoint: "/v1/chat/completions",
      provider: "openai",
      model: "gpt-4o-mini",
      body: { messages: [{ role: "user", content: "hi" }], temperature: 0 },
    });
    const k2 = buildCacheKey({
      endpoint: "/v1/chat/completions",
      provider: "openai",
      model: "gpt-4o-mini",
      body: { messages: [{ role: "user", content: "hi" }], temperature: 0 },
    });
    const k3 = buildCacheKey({
      endpoint: "/v1/chat/completions",
      provider: "openai",
      model: "gpt-4o",
      body: { messages: [{ role: "user", content: "hi" }], temperature: 0 },
    });
    expect(k1).toBe(k2);
    expect(k1).not.toBe(k3);
  });

  it("returns cached response with X-LLM-Pulse-Cache: HIT when virtual key has cacheTtlSeconds", async () => {
    mockAuthenticateVirtualKey.mockResolvedValue({
      ok: true,
      virtualKey: {
        id: "vk-cache-1",
        projectId: "proj-1",
        providerKeyId: "pk-1",
        name: "Cached Key",
        keyHash: "h",
        keyPrefix: "sk-obs-c",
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
        cacheTtlSeconds: 3600,
        budgetPeriod: "lifetime",
        budgetResetAt: null,
        createdAt: new Date(),
      },
    });
    mockGetCachedResponse.mockResolvedValue({
      id: "cache-1",
      responseJson: { id: "chatcmpl-cached", choices: [{ message: { content: "Cached!" } }] },
      responseText: "Cached!",
      inputTokens: 10,
      outputTokens: 5,
    });

    const req = new NextRequest("http://localhost:3000/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer sk-obs-test",
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        messages: [{ role: "user", content: "hello" }],
      }),
    });

    const res = await postChat(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("X-LLM-Pulse-Cache")).toBe("HIT");
    const body = await res.json();
    expect(body.id).toBe("chatcmpl-cached");
    expect(mockRecordProxyUsage).toHaveBeenCalledWith(
      expect.objectContaining({ cacheHit: true, statusCode: 200 })
    );
  });

  it("guards /api/admin/logs/export and /api/admin/projects/export with 401", async () => {
    mockIsAdminAuthenticated.mockResolvedValue(false);
    const logsRes = await exportLogsGet(new NextRequest("http://localhost:3000/api/admin/logs/export"));
    const projRes = await exportProjectsGet();
    expect(logsRes.status).toBe(401);
    expect(projRes.status).toBe(401);
  });

  it("exports logs as CSV and JSONL", async () => {
    const sampleRows = [
      {
        id: "log-1",
        createdAt: new Date("2026-12-17T00:00:00Z"),
        projectName: "Support",
        virtualKeyName: "Bot Key",
        provider: "openai",
        model: "gpt-4o-mini",
        endpoint: "/v1/chat/completions",
        statusCode: 200,
        cacheHit: true,
        isStreaming: false,
        inputTokens: 12,
        outputTokens: 8,
        totalTokens: 20,
        costUsd: "0.00000000",
        latencyMs: 14,
        ttftMs: null,
        promptJson: [{ role: "user", content: "hi" }],
        responseText: "hello",
        errorMessage: null,
      },
    ];
    const limit = vi.fn().mockResolvedValue(sampleRows);
    const orderBy = vi.fn().mockReturnValue({ limit });
    const where = vi.fn().mockReturnValue({ orderBy });
    const leftJoin2 = vi.fn().mockReturnValue({ where });
    const leftJoin1 = vi.fn().mockReturnValue({ leftJoin: leftJoin2 });
    const from = vi.fn().mockReturnValue({ leftJoin: leftJoin1 });
    mockDbSelect.mockReturnValue({ from });

    const csvRes = await exportLogsGet(
      new NextRequest("http://localhost:3000/api/admin/logs/export?format=csv")
    );
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get("Content-Type")).toContain("text/csv");
    const csvText = await csvRes.text();
    expect(csvText).toContain("gpt-4o-mini");
    expect(csvText).toContain("true");

    const jsonlRes = await exportLogsGet(
      new NextRequest("http://localhost:3000/api/admin/logs/export?format=jsonl")
    );
    expect(jsonlRes.status).toBe(200);
    expect(jsonlRes.headers.get("Content-Type")).toContain("application/x-ndjson");
    const parsedLine = JSON.parse(await jsonlRes.text());
    expect(parsedLine.model).toBe("gpt-4o-mini");
    expect(parsedLine.cacheHit).toBe(true);
  });

  it("exports project billing summary CSV", async () => {
    const orderBy = vi.fn().mockResolvedValue([
      {
        id: "proj-1",
        name: "Support Bot",
        description: "Customer support",
        createdAt: new Date("2026-12-17T00:00:00Z"),
      },
    ]);
    const groupByKeys = vi.fn().mockResolvedValue([{ projectId: "proj-1", count: 2 }]);
    const groupByLogs = vi.fn().mockResolvedValue([
      {
        projectId: "proj-1",
        requestCount: 10,
        cacheHits: 4,
        inputTokens: 100,
        outputTokens: 50,
        totalTokens: 150,
        totalCostUsd: "0.01234000",
      },
    ]);

    let callIdx = 0;
    mockDbSelect.mockImplementation(() => {
      callIdx += 1;
      if (callIdx === 1) return { from: vi.fn().mockReturnValue({ orderBy }) };
      if (callIdx === 2) return { from: vi.fn().mockReturnValue({ groupBy: groupByKeys }) };
      return { from: vi.fn().mockReturnValue({ groupBy: groupByLogs }) };
    });

    const res = await exportProjectsGet();
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/csv");
    const text = await res.text();
    expect(text).toContain("Support Bot");
    expect(text).toContain("0.01234000");
  });
});
