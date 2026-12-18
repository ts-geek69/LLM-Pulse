import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, gte, ilike, lt, or, sql, SQL } from "drizzle-orm";
import { db } from "@/db";
import { projects, requestLogs, virtualKeys } from "@/db/schema";
import { isAdminAuthenticated } from "@/lib/auth";
import { buildCsv } from "@/lib/csv";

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
  const format = sp.get("format") === "jsonl" ? "jsonl" : "csv";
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

  const rows = await db
    .select({
      id: requestLogs.id,
      createdAt: requestLogs.createdAt,
      projectName: projects.name,
      virtualKeyName: virtualKeys.name,
      provider: requestLogs.provider,
      model: requestLogs.model,
      endpoint: requestLogs.endpoint,
      statusCode: requestLogs.statusCode,
      cacheHit: requestLogs.cacheHit,
      isStreaming: requestLogs.isStreaming,
      inputTokens: requestLogs.inputTokens,
      outputTokens: requestLogs.outputTokens,
      totalTokens: requestLogs.totalTokens,
      costUsd: requestLogs.costUsd,
      latencyMs: requestLogs.latencyMs,
      ttftMs: requestLogs.ttftMs,
      promptJson: requestLogs.promptJson,
      responseText: requestLogs.responseText,
      errorMessage: requestLogs.errorMessage,
    })
    .from(requestLogs)
    .leftJoin(projects, eq(requestLogs.projectId, projects.id))
    .leftJoin(virtualKeys, eq(requestLogs.virtualKeyId, virtualKeys.id))
    .where(whereClause)
    .orderBy(desc(requestLogs.createdAt))
    .limit(10000);

  if (rows.length === 0) {
    return NextResponse.json({ error: "No matching logs to export" }, { status: 404 });
  }

  const dateTag = new Date().toISOString().slice(0, 10);

  if (format === "jsonl") {
    const jsonl = rows
      .map((r) =>
        JSON.stringify({
          id: r.id,
          createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : r.createdAt,
          project: r.projectName,
          virtualKey: r.virtualKeyName,
          provider: r.provider,
          model: r.model,
          endpoint: r.endpoint,
          statusCode: r.statusCode,
          cacheHit: r.cacheHit,
          isStreaming: r.isStreaming,
          inputTokens: r.inputTokens,
          outputTokens: r.outputTokens,
          totalTokens: r.totalTokens,
          costUsd: r.costUsd,
          latencyMs: r.latencyMs,
          ttftMs: r.ttftMs,
          prompt: r.promptJson,
          response: r.responseText,
          errorMessage: r.errorMessage,
        })
      )
      .join("\n");

    return new NextResponse(jsonl, {
      status: 200,
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Content-Disposition": `attachment; filename="llm-pulse-logs-${dateTag}.jsonl"`,
      },
    });
  }

  const csv = buildCsv(
    [
      "ID",
      "Timestamp",
      "Project",
      "Virtual Key",
      "Provider",
      "Model",
      "Endpoint",
      "Status",
      "Cache Hit",
      "Streaming",
      "Input Tokens",
      "Output Tokens",
      "Total Tokens",
      "Cost (USD)",
      "Latency (ms)",
      "TTFT (ms)",
      "Error",
    ],
    rows.map((r) => [
      r.id,
      r.createdAt instanceof Date ? r.createdAt.toISOString() : r.createdAt,
      r.projectName ?? "",
      r.virtualKeyName ?? "",
      r.provider,
      r.model,
      r.endpoint,
      r.statusCode,
      r.cacheHit ? "true" : "false",
      r.isStreaming ? "true" : "false",
      r.inputTokens,
      r.outputTokens,
      r.totalTokens,
      r.costUsd,
      r.latencyMs,
      r.ttftMs ?? "",
      r.errorMessage ?? "",
    ])
  );

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="llm-pulse-logs-${dateTag}.csv"`,
    },
  });
}
