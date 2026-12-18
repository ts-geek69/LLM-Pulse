import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { projects, requestLogs } from "@/db/schema";
import { authenticateVirtualKey } from "@/lib/proxy-service";
import { and, eq, gte, sql, SQL } from "drizzle-orm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
  const authResult = await authenticateVirtualKey(req.headers);
  if (!authResult.ok) {
    return NextResponse.json(
      { error: { message: authResult.message, type: "authentication_error" } },
      { status: authResult.status }
    );
  }

  const vk = authResult.virtualKey;
  const range = req.nextUrl.searchParams.get("range") ?? "all";
  const rangeStart = getRangeStart(range);

  const conditions: SQL[] = [eq(requestLogs.virtualKeyId, vk.id)];
  if (rangeStart) {
    conditions.push(gte(requestLogs.createdAt, rangeStart));
  }

  const [[projectRow], [stats]] = await Promise.all([
    db
      .select({ name: projects.name })
      .from(projects)
      .where(eq(projects.id, vk.projectId))
      .limit(1),
    db
      .select({
        totalRequests: sql<number>`count(*)::int`,
        totalInputTokens: sql<number>`coalesce(sum(${requestLogs.inputTokens}), 0)::int`,
        totalOutputTokens: sql<number>`coalesce(sum(${requestLogs.outputTokens}), 0)::int`,
        totalTokens: sql<number>`coalesce(sum(${requestLogs.totalTokens}), 0)::int`,
      })
      .from(requestLogs)
      .where(and(...conditions)),
  ]);

  const spentNum = Number(vk.spentUsd);
  const limitNum = vk.budgetLimitUsd !== null ? Number(vk.budgetLimitUsd) : null;
  const remainingUsd =
    limitNum !== null ? Math.max(0, limitNum - spentNum).toFixed(6) : null;

  return NextResponse.json({
    key: {
      name: vk.name,
      prefix: vk.keyPrefix,
      projectName: projectRow?.name ?? null,
      isActive: vk.isActive,
      rateLimitRpm: vk.rateLimitRpm ?? null,
      allowedModels: vk.allowedModels ?? null,
      expiresAt: vk.expiresAt ?? null,
    },
    budget: {
      spentUsd: vk.spentUsd,
      budgetLimitUsd: vk.budgetLimitUsd,
      remainingUsd,
    },
    usage: {
      range,
      totalRequests: stats?.totalRequests ?? 0,
      totalInputTokens: stats?.totalInputTokens ?? 0,
      totalOutputTokens: stats?.totalOutputTokens ?? 0,
      totalTokens: stats?.totalTokens ?? 0,
    },
  });
}
