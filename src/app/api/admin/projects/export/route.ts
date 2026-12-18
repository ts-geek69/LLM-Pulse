import { NextResponse } from "next/server";
import { desc, sql } from "drizzle-orm";
import { db } from "@/db";
import { projects, requestLogs, virtualKeys } from "@/db/schema";
import { isAdminAuthenticated } from "@/lib/auth";
import { buildCsv } from "@/lib/csv";

export async function GET() {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [projectRows, keyCounts, logStats] = await Promise.all([
    db.select().from(projects).orderBy(desc(projects.createdAt)),
    db
      .select({
        projectId: virtualKeys.projectId,
        count: sql<number>`count(*)::int`,
      })
      .from(virtualKeys)
      .groupBy(virtualKeys.projectId),
    db
      .select({
        projectId: requestLogs.projectId,
        requestCount: sql<number>`count(*)::int`,
        cacheHits: sql<number>`coalesce(sum(case when ${requestLogs.cacheHit} then 1 else 0 end), 0)::int`,
        inputTokens: sql<number>`coalesce(sum(${requestLogs.inputTokens}), 0)::int`,
        outputTokens: sql<number>`coalesce(sum(${requestLogs.outputTokens}), 0)::int`,
        totalTokens: sql<number>`coalesce(sum(${requestLogs.totalTokens}), 0)::int`,
        totalCostUsd: sql<string>`coalesce(sum(${requestLogs.costUsd}), 0)::text`,
      })
      .from(requestLogs)
      .groupBy(requestLogs.projectId),
  ]);

  const keyCountMap = new Map(keyCounts.map((k) => [k.projectId, k.count]));
  const logStatsMap = new Map(logStats.map((l) => [l.projectId, l]));

  if (projectRows.length === 0) {
    return NextResponse.json({ error: "No projects to export" }, { status: 404 });
  }

  const csv = buildCsv(
    [
      "Project ID",
      "Project Name",
      "Description",
      "Virtual Keys",
      "Total Requests",
      "Cache Hits",
      "Input Tokens",
      "Output Tokens",
      "Total Tokens",
      "Total Spend (USD)",
      "Created At",
    ],
    projectRows.map((p) => {
      const stats = logStatsMap.get(p.id);
      return [
        p.id,
        p.name,
        p.description ?? "",
        keyCountMap.get(p.id) ?? 0,
        stats?.requestCount ?? 0,
        stats?.cacheHits ?? 0,
        stats?.inputTokens ?? 0,
        stats?.outputTokens ?? 0,
        stats?.totalTokens ?? 0,
        stats?.totalCostUsd ?? "0",
        p.createdAt instanceof Date ? p.createdAt.toISOString() : p.createdAt,
      ];
    })
  );

  const dateTag = new Date().toISOString().slice(0, 10);
  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="llm-pulse-projects-billing-${dateTag}.csv"`,
    },
  });
}
