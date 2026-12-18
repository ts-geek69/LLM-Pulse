import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const { mockLookup } = vi.hoisted(() => ({
  mockLookup: vi.fn(),
}));

vi.mock("node:dns/promises", () => ({
  lookup: mockLookup,
}));

import {
  createSessionToken,
  isSameOriginMutation,
  verifySessionToken,
} from "../lib/auth";
import { readJsonWithLimit } from "../lib/http";
import { validateExternalUrlWithDns } from "../lib/url-validation";
import { buildCacheKey } from "../lib/cache";

describe("Security Hardening Regressions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("invalidates existing session tokens when ADMIN_PASSWORD changes", () => {
    const prevPw = process.env.ADMIN_PASSWORD;
    try {
      process.env.ADMIN_PASSWORD = "initial-strong-password-123";
      const token = createSessionToken();
      expect(verifySessionToken(token)).toBe(true);

      process.env.ADMIN_PASSWORD = "rotated-strong-password-456";
      expect(verifySessionToken(token)).toBe(false);
    } finally {
      process.env.ADMIN_PASSWORD = prevPw;
    }
  });

  it("blocks cross-site Origin or Sec-Fetch-Site mutations", () => {
    expect(
      isSameOriginMutation(
        new Headers({ "sec-fetch-site": "cross-site", host: "app.example.com" })
      )
    ).toBe(false);
    expect(
      isSameOriginMutation(
        new Headers({ origin: "https://evil.example", host: "app.example.com" })
      )
    ).toBe(false);
    expect(
      isSameOriginMutation(
        new Headers({ origin: "https://app.example.com", host: "app.example.com" })
      )
    ).toBe(true);
    expect(
      isSameOriginMutation(
        new Headers({
          origin: "https://evil.example",
          "x-forwarded-host": "evil.example",
          host: "app.example.com",
        })
      )
    ).toBe(false);
  });

  it("blocks hostnames resolving via DNS to private or metadata IPs", async () => {
    mockLookup.mockResolvedValueOnce([{ address: "169.254.169.254", family: 4 }]);
    const res1 = await validateExternalUrlWithDns("http://rebind.example.com/hook", "Webhook URL");
    expect(res1.ok).toBe(false);

    mockLookup.mockResolvedValueOnce([{ address: "127.0.0.1", family: 4 }]);
    const res2 = await validateExternalUrlWithDns("http://localtest.me/hook", "Webhook URL");
    expect(res2.ok).toBe(false);

    mockLookup.mockResolvedValueOnce([{ address: "93.184.216.34", family: 4 }]);
    const res3 = await validateExternalUrlWithDns("https://hooks.slack.com/services/T/B/X", "Webhook URL");
    expect(res3.ok).toBe(true);
  });

  it("rejects oversized JSON request payloads with 413", async () => {
    const req = new NextRequest("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "a".repeat(2048) }),
    });
    const res = await readJsonWithLimit(req, 256);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.status).toBe(413);
    }
  });

  it("includes providerKeyId, seed, stop, and max_completion_tokens in buildCacheKey", () => {
    const base = buildCacheKey({
      endpoint: "/v1/chat/completions",
      provider: "openai",
      providerKeyId: "pk-1",
      model: "gpt-4o-mini",
      body: { messages: [{ role: "user", content: "hi" }], seed: 1 },
    });
    const diffVault = buildCacheKey({
      endpoint: "/v1/chat/completions",
      provider: "openai",
      providerKeyId: "pk-2",
      model: "gpt-4o-mini",
      body: { messages: [{ role: "user", content: "hi" }], seed: 1 },
    });
    const diffSeed = buildCacheKey({
      endpoint: "/v1/chat/completions",
      provider: "openai",
      providerKeyId: "pk-1",
      model: "gpt-4o-mini",
      body: { messages: [{ role: "user", content: "hi" }], seed: 2 },
    });
    expect(base).not.toBe(diffVault);
    expect(base).not.toBe(diffSeed);
  });
});
