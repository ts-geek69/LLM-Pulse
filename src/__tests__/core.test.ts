import { describe, it, expect } from "vitest";
import {
  encryptSecret,
  decryptSecret,
  generateVirtualKey,
  hashVirtualKey,
  maskProviderKey,
} from "../lib/crypto";
import {
  createSessionToken,
  verifyAdminPassword,
  verifySessionToken,
} from "../lib/auth";
import {
  checkLoginRateLimit,
  clearLoginFailures,
  recordFailedLogin,
} from "../lib/rate-limit";
import { resolveProviderAndModel } from "../lib/providers/registry";

describe("crypto utilities", () => {
  it("encrypts and decrypts secrets round-trip", () => {
    const secret = "sk-proj-super-secret-123456";
    const encrypted = encryptSecret(secret);
    expect(encrypted).not.toContain(secret);
    expect(encrypted.split(":")).toHaveLength(3);
    expect(decryptSecret(encrypted)).toBe(secret);
  });

  it("generates virtual keys with matching SHA-256 hash", () => {
    const { rawKey, keyHash, keyPrefix } = generateVirtualKey();
    expect(rawKey.startsWith("sk-obs-")).toBe(true);
    expect(hashVirtualKey(rawKey)).toBe(keyHash);
    expect(keyPrefix).toContain("sk-obs-");
  });

  it("masks provider keys safely", () => {
    expect(maskProviderKey("sk-1234567890abcdef")).toBe("sk-12...cdef");
    expect(maskProviderKey("short")).toBe("****");
  });
});

describe("auth utilities", () => {
  it("creates and verifies admin session tokens", () => {
    const token = createSessionToken();
    expect(verifySessionToken(token)).toBe(true);
    expect(verifySessionToken(token + "tampered")).toBe(false);
    expect(verifySessionToken(undefined)).toBe(false);
  });

  it("verifies admin password against env default", () => {
    expect(verifyAdminPassword("admin")).toBe(true);
    expect(verifyAdminPassword("wrong-password")).toBe(false);
  });

  it("rate-limits repeated failed logins and resets on success", () => {
    const ip = "192.0.2.10";
    clearLoginFailures(ip);
    for (let i = 0; i < 5; i++) {
      expect(checkLoginRateLimit(ip).allowed).toBe(true);
      recordFailedLogin(ip);
    }
    const blocked = checkLoginRateLimit(ip);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThan(0);

    clearLoginFailures(ip);
    expect(checkLoginRateLimit(ip).allowed).toBe(true);
  });
});

describe("provider registry", () => {
  it("resolves explicit provider prefixes and auto-detects models", () => {
    expect(resolveProviderAndModel("gpt-4o-mini")).toEqual({
      provider: "openai",
      model: "gpt-4o-mini",
    });
    expect(resolveProviderAndModel("claude-3-5-sonnet-20241022")).toEqual({
      provider: "anthropic",
      model: "claude-3-5-sonnet-20241022",
    });
    expect(resolveProviderAndModel("anthropic/claude-sonnet-4-20250514")).toEqual({
      provider: "anthropic",
      model: "claude-sonnet-4-20250514",
    });
    expect(resolveProviderAndModel("openai/gpt-4.1")).toEqual({
      provider: "openai",
      model: "gpt-4.1",
    });
  });
});
