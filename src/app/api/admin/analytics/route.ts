import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { projects, requestLogs, virtualKeys } from "@/db/schema";
import { isAdminAuthenticated } from "@/lib/auth";
import { and, desc, eq, gte, sql, SQL } from "drizzle-orm";

function getRangeStart(range: string | null): Date | null {
  const now = Date.now();
  switch (range) {
    case "24h":
      return new Date(now - 24 * 60 * 60 * 1000);
    case "7d":
      return new Date(now - 7 * 24 * 60 * 60 * 1000);
    case "30d":
      return new Date(now - 30 * 24 * 60 * 60 * 1000);
    default:
      return null;
  }
}

function zeroFillSeries(
  range: string,
  rawRows: Array<{ key: string; label: string; requests: number; tokens: number; costUsd: string }>
) {
  const map = new Map(rawRows.map((r) => [r.key, r]));

  if (range === "all") {
    return rawRows.map(({ label, requests, tokens, costUsd }) => ({
      bucket: label,
      requests,
      tokens,
      costUsd,
    }));
  }

  const now = new Date();
  if (range === "24h") {
    const out = [];
    for (let i = 23; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 60 * 60 * 1000);
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(
        d.getUTCDate()
      ).padStart(2, "0")} ${String(d.getUTCHours()).padStart(2, "0")}`;
      const label = `${String(d.getUTCHours()).padStart(2, "0")}:00`;
      const hit = map.get(key);
      out.push({
        bucket: label,
        requests: hit?.requests ?? 0,
        tokens: hit?.tokens ?? 0,
        costUsd: hit?.costUsd ?? "0",
      });
    }
    return out;
  }

  const days = range === "7d" ? 7 : 30;
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(
      d.getUTCDate()
    ).padStart(2, "0")}`;
    const label = `${String(d.getUTCMonth() + 1).padStart(2, "0")}/${String(
      d.getUTCDate()
    ).padStart(2, "0")}`;
    const hit = map.get(key);
    out.push({
      bucket: label,
      requests: hit?.requests ?? 0,
      tokens: hit?.tokens ?? 0,
      costUsd: hit?.costUsd ?? "0",
    });
  }
  return out;
}

export async function GET(req: NextRequest) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const sp = req.nextUrl.searchParams;
  const range = sp.get("range") ?? "30d";
  const projectId = sp.get("projectId");

  const conditions: SQL[] = [];
  const rangeStart = getRangeStart(range);
  if (rangeStart) {
    conditions.push(gte(requestLogs.createdAt, rangeStart));
  }
  if (projectId) {
    conditions.push(eq(requestLogs.projectId, projectId));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [totals] = await db
    .select({
      totalRequests: sql<number>`count(*)::int`,
      totalInputTokens: sql<number>`coalesce(sum(${requestLogs.inputTokens}), 0)::int`,
      totalOutputTokens: sql<number>`coalesce(sum(${requestLogs.outputTokens}), 0)::int`,
      totalTokens: sql<number>`coalesce(sum(${requestLogs.totalTokens}), 0)::int`,
      totalCostUsd: sql<string>`coalesce(sum(${requestLogs.costUsd}), 0)::text`,
      avgLatencyMs: sql<number>`coalesce(avg(${requestLogs.latencyMs}), 0)::int`,
      avgTtftMs: sql<number>`coalesce(avg(${requestLogs.ttftMs}), 0)::int`,
      errorCount: sql<number>`count(*) filter (where ${requestLogs.statusCode} >= 400)::int`,
    })
    .from(requestLogs)
    .where(whereClause);

  const byModel = await db
    .select({
      provider: requestLogs.provider,
      model: requestLogs.model,
      requests: sql<number>`count(*)::int`,
      tokens: sql<number>`coalesce(sum(${requestLogs.totalTokens}), 0)::int`,
      costUsd: sql<string>`coalesce(sum(${requestLogs.costUsd}), 0)::text`,
    })
    .from(requestLogs)
    .where(whereClause)
    .groupBy(requestLogs.provider, requestLogs.model)
    .orderBy(desc(sql`sum(${requestLogs.costUsd})`));

  const byProject = await db
    .select({
      projectId: requestLogs.projectId,
      projectName: projects.name,
      requests: sql<number>`count(*)::int`,
      tokens: sql<number>`coalesce(sum(${requestLogs.totalTokens}), 0)::int`,
      costUsd: sql<string>`coalesce(sum(${requestLogs.costUsd}), 0)::text`,
    })
    .from(requestLogs)
    .leftJoin(projects, eq(requestLogs.projectId, projects.id))
    .where(whereClause)
    .groupBy(requestLogs.projectId, projects.name)
    .orderBy(desc(sql`sum(${requestLogs.costUsd})`));

  const byVirtualKey = await db
    .select({
      virtualKeyId: requestLogs.virtualKeyId,
      virtualKeyName: virtualKeys.name,
      requests: sql<number>`count(*)::int`,
      tokens: sql<number>`coalesce(sum(${requestLogs.totalTokens}), 0)::int`,
      costUsd: sql<string>`coalesce(sum(${requestLogs.costUsd}), 0)::text`,
    })
    .from(requestLogs)
    .leftJoin(virtualKeys, eq(requestLogs.virtualKeyId, virtualKeys.id))
    .where(whereClause)
    .groupBy(requestLogs.virtualKeyId, virtualKeys.name)
    .orderBy(desc(sql`count(*)`));

  const isHourly = range === "24h";
  const bucketExpr = isHourly
    ? sql`date_trunc('hour', ${requestLogs.createdAt} AT TIME ZONE 'UTC')`
    : sql`date_trunc('day', ${requestLogs.createdAt} AT TIME ZONE 'UTC')`;

  const rawTimeSeries = await db
    .select({
      key: sql<string>`to_char(${bucketExpr}, ${
        isHourly ? sql`'YYYY-MM-DD HH24'` : sql`'YYYY-MM-DD'`
      })`,
      label: sql<string>`to_char(${bucketExpr}, ${
        isHourly ? sql`'HH24:00'` : sql`'MM/DD'`
      })`,
      requests: sql<number>`count(*)::int`,
      tokens: sql<number>`coalesce(sum(${requestLogs.totalTokens}), 0)::int`,
      costUsd: sql<string>`coalesce(sum(${requestLogs.costUsd}), 0)::text`,
    })
    .from(requestLogs)
    .where(whereClause)
    .groupBy(bucketExpr)
    .orderBy(bucketExpr);

  const timeSeries = zeroFillSeries(range, rawTimeSeries);

  return NextResponse.json({
    totals: totals ?? {
      totalRequests: 0,
      totalInputTokens: 0,
      totalOutputTokens: 0,
      totalTokens: 0,
      totalCostUsd: "0",
      avgLatencyMs: 0,
      avgTtftMs: 0,
      errorCount: 0,
    },
    byModel,
    byProject,
    byVirtualKey,
    timeSeries,
  });
}
