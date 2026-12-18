import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { projects, requestLogs, virtualKeys } from "@/db/schema";
import { isAdminAuthenticated } from "@/lib/auth";
import { and, desc, eq, gte, ilike, lt, or, sql, SQL } from "drizzle-orm";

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

export async function GET(req: NextRequest) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const sp = req.nextUrl.searchParams;
  const limit = Math.min(Math.max(Number(sp.get("limit") ?? 25), 1), 100);
  const page = Math.max(Number(sp.get("page") ?? 1), 1);
  const offset = (page - 1) * limit;

  const provider = sp.get("provider");
  const model = sp.get("model");
  const projectId = sp.get("projectId");
  const virtualKeyId = sp.get("virtualKeyId");
  const status = sp.get("status");
  const range = sp.get("range");
  const search = sp.get("search")?.trim();

  const conditions: SQL[] = [];
  if (provider) conditions.push(eq(requestLogs.provider, provider));
  if (model) conditions.push(ilike(requestLogs.model, `%${model}%`));
  if (projectId) conditions.push(eq(requestLogs.projectId, projectId));
  if (virtualKeyId) conditions.push(eq(requestLogs.virtualKeyId, virtualKeyId));

  if (status === "success") {
    conditions.push(lt(requestLogs.statusCode, 400));
  } else if (status === "error") {
    conditions.push(gte(requestLogs.statusCode, 400));
  }

  const rangeStart = getRangeStart(range);
  if (rangeStart) {
    conditions.push(gte(requestLogs.createdAt, rangeStart));
  }

  if (search) {
    const pattern = `%${search}%`;
    const searchCond = or(
      ilike(requestLogs.model, pattern),
      ilike(requestLogs.responseText, pattern),
      ilike(requestLogs.errorMessage, pattern),
      sql`${requestLogs.promptJson}::text ilike ${pattern}`
    );
    if (searchCond) conditions.push(searchCond);
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [countRow] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(requestLogs)
    .where(whereClause);

  const total = countRow?.total ?? 0;
  const totalPages = Math.max(Math.ceil(total / limit), 1);

  const rows = await db
    .select({
      id: requestLogs.id,
      projectId: requestLogs.projectId,
      projectName: projects.name,
      virtualKeyId: requestLogs.virtualKeyId,
      virtualKeyName: virtualKeys.name,
      provider: requestLogs.provider,
      model: requestLogs.model,
      endpoint: requestLogs.endpoint,
      isStreaming: requestLogs.isStreaming,
      promptJson: requestLogs.promptJson,
      responseText: requestLogs.responseText,
      inputTokens: requestLogs.inputTokens,
      outputTokens: requestLogs.outputTokens,
      totalTokens: requestLogs.totalTokens,
      costUsd: requestLogs.costUsd,
      latencyMs: requestLogs.latencyMs,
      ttftMs: requestLogs.ttftMs,
      cacheHit: requestLogs.cacheHit,
      statusCode: requestLogs.statusCode,
      errorMessage: requestLogs.errorMessage,
      createdAt: requestLogs.createdAt,
    })
    .from(requestLogs)
    .leftJoin(projects, eq(requestLogs.projectId, projects.id))
    .leftJoin(virtualKeys, eq(requestLogs.virtualKeyId, virtualKeys.id))
    .where(whereClause)
    .orderBy(desc(requestLogs.createdAt))
    .limit(limit)
    .offset(offset);

  return NextResponse.json({
    logs: rows,
    total,
    page,
    totalPages,
  });
}
