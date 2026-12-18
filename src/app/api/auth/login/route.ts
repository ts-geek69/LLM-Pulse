import { NextRequest, NextResponse } from "next/server";
import {
  createSessionToken,
  isSameOriginMutation,
  SESSION_COOKIE_NAME,
  verifyAdminPassword,
} from "@/lib/auth";
import { readJsonWithLimit } from "@/lib/http";
import {
  checkLoginRateLimit,
  clearLoginFailures,
  recordFailedLogin,
} from "@/lib/rate-limit";

function getClientKey(req: NextRequest): string {
  if (process.env.TRUST_PROXY === "true") {
    const forwarded = req.headers.get("x-forwarded-for");
    if (forwarded) {
      const firstIp = forwarded.split(",")[0]?.trim();
      if (firstIp) {
        return firstIp;
      }
    }
    const realIp = req.headers.get("x-real-ip")?.trim();
    if (realIp) {
      return realIp;
    }
  }
  return "local";
}

export async function POST(req: NextRequest) {
  if (!isSameOriginMutation(req.headers)) {
    return NextResponse.json({ error: "Cross-site request blocked" }, { status: 403 });
  }

  const clientKey = getClientKey(req);
  const limit = checkLoginRateLimit(clientKey);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many failed login attempts. Try again later." },
      {
        status: 429,
        headers: { "Retry-After": String(limit.retryAfterSec) },
      }
    );
  }

  const parsed = await readJsonWithLimit<{ password?: string }>(req, 16 * 1024);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  }

  try {
    const { password } = parsed.data;
    if (!password || !verifyAdminPassword(password)) {
      recordFailedLogin(clientKey);
      return NextResponse.json({ error: "Invalid password" }, { status: 401 });
    }

    clearLoginFailures(clientKey);
    const token = createSessionToken();
    const res = NextResponse.json({ ok: true });
    res.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 7 * 24 * 60 * 60,
    });
    return res;
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
}
