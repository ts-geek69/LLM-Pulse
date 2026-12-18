import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

const {
  mockIsAdminAuthenticated,
  mockDbInsert,
  mockDbValues,
  mockDbReturning,
} = vi.hoisted(() => ({
  mockIsAdminAuthenticated: vi.fn(),
  mockDbInsert: vi.fn(),
  mockDbValues: vi.fn(),
  mockDbReturning: vi.fn(),
}));

vi.mock("node:dns/promises", () => ({
  lookup: vi.fn().mockResolvedValue([{ address: "93.184.216.34", family: 4 }]),
}));

vi.mock("@/lib/auth", () => ({
  isAdminAuthenticated: mockIsAdminAuthenticated,
  isSameOriginMutation: () => true,
}));

vi.mock("@/db", () => ({
  db: {
    insert: mockDbInsert,
  },
}));

vi.mock("@/db/schema", () => ({
  providerKeys: {
    id: "id",
    provider: "provider",
    label: "label",
    keyHint: "key_hint",
    baseUrl: "base_url",
    isActive: "is_active",
    createdAt: "created_at",
  },
}));

vi.mock("@/lib/crypto", () => ({
  encryptSecret: vi.fn(() => "enc:iv:tag"),
  maskProviderKey: vi.fn(() => "sk-12...cdef"),
}));

vi.mock("@/lib/providers/registry", () => ({
  SUPPORTED_PROVIDERS: ["openai", "anthropic"],
}));

import { POST as providerKeysPost } from "../app/api/admin/provider-keys/route";
import {
  checkLoginRateLimit,
  clearLoginFailures,
  recordFailedLogin,
} from "../lib/rate-limit";

function makeProviderKeyReq(baseUrl: string) {
  return new NextRequest("http://localhost:3000/api/admin/provider-keys", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      provider: "openai",
      label: "test-key",
      apiKey: "sk-test-1234567890",
      baseUrl,
    }),
  });
}

describe("provider-keys SSRF baseUrl validation", () => {
  const originalNodeEnv = process.env.NODE_ENV;

  beforeEach(() => {
    vi.clearAllMocks();
    mockIsAdminAuthenticated.mockResolvedValue(true);
    mockDbInsert.mockReturnValue({ values: mockDbValues });
    mockDbValues.mockReturnValue({ returning: mockDbReturning });
    mockDbReturning.mockResolvedValue([{ id: "pk-1", provider: "openai" }]);
  });

  afterEach(() => {
    vi.stubEnv("NODE_ENV", originalNodeEnv ?? "test");
  });

  it.each([
    "http://127.0.0.1:8080",
    "http://localhost:11434",
    "http://[::1]:8080",
    "http://10.0.0.1",
    "http://172.16.0.5",
    "http://192.168.1.10",
    "http://169.254.169.254/latest/meta-data",
    "http://metadata.google.internal",
    "http://postgres:5432",
  ])("rejects disallowed baseUrl %s with 400", async (baseUrl) => {
    const res = await providerKeysPost(makeProviderKeyReq(baseUrl));
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "Disallowed baseUrl host" });
    expect(mockDbInsert).not.toHaveBeenCalled();
  });

  it("rejects http:// baseUrl in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const res = await providerKeysPost(makeProviderKeyReq("http://api.example.com"));
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({
      error: "baseUrl must use https in production",
    });
    expect(mockDbInsert).not.toHaveBeenCalled();
  });

  it("allows valid https:// public baseUrl", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const res = await providerKeysPost(makeProviderKeyReq("https://api.openai.com/v1/"));
    expect(res.status).toBe(201);
    expect(mockDbInsert).toHaveBeenCalledTimes(1);
  });
});

describe("rate-limit max-entries and expired cleanup", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("prunes expired entries when reaching MAX_ENTRIES and evicts oldest active entry when full", () => {
    // Seed 10,000 entries that will expire
    for (let i = 0; i < 10_000; i++) {
      recordFailedLogin(`expired-ip-${i}`);
    }

    // Advance past 15-minute window so all 10,000 entries are expired
    vi.advanceTimersByTime(16 * 60 * 1000);

    // Recording a new entry triggers pruneExpiredAttempts; then fill 10,000 active entries
    recordFailedLogin("active-ip-0");
    // Lock active-ip-0 with 4 more failures (total 5)
    for (let j = 0; j < 4; j++) {
      recordFailedLogin("active-ip-0");
    }
    expect(checkLoginRateLimit("active-ip-0").allowed).toBe(false);

    for (let i = 1; i < 10_000; i++) {
      recordFailedLogin(`active-ip-${i}`);
    }

    // Adding one more active entry should evict the oldest active entry ("active-ip-0")
    recordFailedLogin("active-ip-overflow");
    expect(checkLoginRateLimit("active-ip-0").allowed).toBe(true);

    // Clean up
    clearLoginFailures("active-ip-overflow");
    for (let i = 1; i < 10_000; i++) {
      clearLoginFailures(`active-ip-${i}`);
    }
  });
});
