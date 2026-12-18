import { NextResponse } from "next/server";
import { db } from "@/db";
import { providerKeys, requestLogs } from "@/db/schema";
import { SUPPORTED_PROVIDERS } from "@/lib/providers/registry";
import { eq, gte, sql } from "drizzle-orm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await db.execute(sql`SELECT 1`);

    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const [activeProviders, [metrics]] = await Promise.all([
      db
        .selectDistinct({ provider: providerKeys.provider })
        .from(providerKeys)
        .where(eq(providerKeys.isActive, true)),
      db
        .select({
          totalRequests: sql<number>`count(*)::int`,
          errorCount: sql<number>`count(*) filter (where ${requestLogs.statusCode} >= 400)::int`,
          avgLatencyMs: sql<number>`coalesce(avg(${requestLogs.latencyMs}), 0)::int`,
        })
        .from(requestLogs)
        .where(gte(requestLogs.createdAt, since)),
    ]);

    const configuredSet = new Set(activeProviders.map((p) => p.provider.toLowerCase()));
    const providers = Object.fromEntries(
      SUPPORTED_PROVIDERS.map((p) => [p, configuredSet.has(p)])
    );

    const totalRequests = metrics?.totalRequests ?? 0;
    const errorCount = metrics?.errorCount ?? 0;
    const avgLatencyMs = metrics?.avgLatencyMs ?? 0;
    const successRatePct =
      totalRequests > 0
        ? Number((((totalRequests - errorCount) / totalRequests) * 100).toFixed(2))
        : 100;

    const status =
      totalRequests > 0 && errorCount / totalRequests >= 0.25 ? "degraded" : "operational";

    return NextResponse.json({
      status,
      checkedAt: new Date().toISOString(),
      database: "connected",
      providers,
      last24h: {
        totalRequests,
        errorCount,
        successRatePct,
        avgLatencyMs,
      },
    });
  } catch {
    return NextResponse.json(
      {
        status: "down",
        checkedAt: new Date().toISOString(),
        database: "disconnected",
        providers: Object.fromEntries(SUPPORTED_PROVIDERS.map((p) => [p, false])),
        last24h: {
          totalRequests: 0,
          errorCount: 0,
          successRatePct: 0,
          avgLatencyMs: 0,
        },
      },
      { status: 500 }
    );
  }
}
