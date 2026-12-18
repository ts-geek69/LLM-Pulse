import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { projects, providerKeys, requestLogs, virtualKeys } from "@/db/schema";
import { isAdminAuthenticated } from "@/lib/auth";
import { desc, eq, sql } from "drizzle-orm";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const [project] = await db
    .select()
    .from(projects)
    .where(eq(projects.id, id))
    .limit(1);

  if (!project) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  const [keys, recentLogs, [totals]] = await Promise.all([
    db
      .select({
        id: virtualKeys.id,
        projectId: virtualKeys.projectId,
        providerKeyId: virtualKeys.providerKeyId,
        providerKeyLabel: providerKeys.label,
        providerKeyProvider: providerKeys.provider,
        name: virtualKeys.name,
        keyPrefix: virtualKeys.keyPrefix,
        hasEncryptedKey: sql<boolean>`${virtualKeys.encryptedKey} is not null`,
        isActive: virtualKeys.isActive,
        logPrompts: virtualKeys.logPrompts,
        budgetLimitUsd: virtualKeys.budgetLimitUsd,
        spentUsd: virtualKeys.spentUsd,
        rateLimitRpm: virtualKeys.rateLimitRpm,
        allowedModels: virtualKeys.allowedModels,
        expiresAt: virtualKeys.expiresAt,
        createdAt: virtualKeys.createdAt,
      })
      .from(virtualKeys)
      .leftJoin(providerKeys, eq(virtualKeys.providerKeyId, providerKeys.id))
      .where(eq(virtualKeys.projectId, id))
      .orderBy(desc(virtualKeys.createdAt)),
    db
      .select({
        id: requestLogs.id,
        provider: requestLogs.provider,
        model: requestLogs.model,
        inputTokens: requestLogs.inputTokens,
        outputTokens: requestLogs.outputTokens,
        totalTokens: requestLogs.totalTokens,
        costUsd: requestLogs.costUsd,
        latencyMs: requestLogs.latencyMs,
        statusCode: requestLogs.statusCode,
        createdAt: requestLogs.createdAt,
        virtualKeyName: virtualKeys.name,
      })
      .from(requestLogs)
      .leftJoin(virtualKeys, eq(requestLogs.virtualKeyId, virtualKeys.id))
      .where(eq(requestLogs.projectId, id))
      .orderBy(desc(requestLogs.createdAt))
      .limit(20),
    db
      .select({
        requestCount: sql<number>`count(*)::int`,
        totalTokens: sql<number>`coalesce(sum(${requestLogs.totalTokens}), 0)::int`,
        totalCostUsd: sql<string>`coalesce(sum(${requestLogs.costUsd}), 0)::text`,
      })
      .from(requestLogs)
      .where(eq(requestLogs.projectId, id)),
  ]);

  return NextResponse.json({
    project: {
      ...project,
      requestCount: totals?.requestCount ?? 0,
      totalTokens: totals?.totalTokens ?? 0,
      totalCostUsd: totals?.totalCostUsd ?? "0",
    },
    virtualKeys: keys,
    recentLogs,
  });
}
