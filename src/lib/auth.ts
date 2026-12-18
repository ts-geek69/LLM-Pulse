import crypto from "node:crypto";
import { cookies } from "next/headers";

export const SESSION_COOKIE_NAME = "llm_pulse_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const INSECURE_PLACEHOLDERS = new Set([
  "changeme-admin-password",
  "changeme-session-secret-at-least-32-chars",
]);

function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || INSECURE_PLACEHOLDERS.has(secret) || secret.length < 32) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "SESSION_SECRET must be set to a strong secret (at least 32 characters) in production"
      );
    }
    return secret || "dev-insecure-session-secret-change-me";
  }
  return secret;
}

function getAdminPassword(): string {
  const password = process.env.ADMIN_PASSWORD;
  if (!password || INSECURE_PLACEHOLDERS.has(password)) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("ADMIN_PASSWORD must be set to a strong password in production");
    }
    return password || "admin";
  }
  return password;
}

export function verifyAdminPassword(candidate: string): boolean {
  const expected = getAdminPassword();
  const a = Buffer.from(candidate);
  const b = Buffer.from(expected);
  if (a.length !== b.length) {
    crypto.timingSafeEqual(a, Buffer.alloc(a.length));
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

function getPasswordVersion(): string {
  return crypto
    .createHmac("sha256", getSessionSecret())
    .update(getAdminPassword())
    .digest("hex")
    .slice(0, 12);
}

export function createSessionToken(): string {
  const exp = Date.now() + SESSION_TTL_MS;
  const payload = `admin.${getPasswordVersion()}.${exp}`;
  const sig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(payload)
    .digest("hex");
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string | undefined): boolean {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 4) return false;
  const [role, pwVer, expStr, sig] = parts;
  if (role !== "admin") return false;
  if (pwVer !== getPasswordVersion()) return false;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Date.now()) return false;

  const payload = `${role}.${pwVer}.${expStr}`;
  const expectedSig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(payload)
    .digest("hex");

  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function isSameOriginMutation(headers: Headers): boolean {
  const secFetchSite = headers.get("sec-fetch-site");
  if (secFetchSite === "cross-site") {
    return false;
  }
  const origin = headers.get("origin");
  if (!origin) return true;
  const forwardedHost =
    process.env.TRUST_PROXY === "true" ? headers.get("x-forwarded-host") : null;
  const host = forwardedHost || headers.get("host");
  if (!host) return true;
  try {
    return new URL(origin).host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}

export async function isAdminAuthenticated(): Promise<boolean> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return verifySessionToken(token);
}
