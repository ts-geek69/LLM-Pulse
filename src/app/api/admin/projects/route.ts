import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { projects, requestLogs, virtualKeys } from "@/db/schema";
import { isAdminAuthenticated, isSameOriginMutation } from "@/lib/auth";
import { desc, eq, sql } from "drizzle-orm";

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
        totalTokens: sql<number>`coalesce(sum(${requestLogs.totalTokens}), 0)::int`,
        totalCostUsd: sql<string>`coalesce(sum(${requestLogs.costUsd}), 0)::text`,
      })
      .from(requestLogs)
      .groupBy(requestLogs.projectId),
  ]);

  const keyCountMap = new Map(keyCounts.map((k) => [k.projectId, k.count]));
  const logStatsMap = new Map(logStats.map((l) => [l.projectId, l]));

  const enriched = projectRows.map((p) => {
    const stats = logStatsMap.get(p.id);
    return {
      ...p,
      virtualKeyCount: keyCountMap.get(p.id) ?? 0,
      requestCount: stats?.requestCount ?? 0,
      totalTokens: stats?.totalTokens ?? 0,
      totalCostUsd: stats?.totalCostUsd ?? "0",
    };
  });

  return NextResponse.json({ projects: enriched });
}

export async function POST(req: NextRequest) {
  if (!isSameOriginMutation(req.headers)) {
    return NextResponse.json({ error: "Cross-site request blocked" }, { status: 403 });
  }
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = (await req.json()) as { name?: string; description?: string };
  if (!body.name?.trim()) {
    return NextResponse.json({ error: "Project name is required" }, { status: 400 });
  }
  const [created] = await db
    .insert(projects)
    .values({
      name: body.name.trim(),
      description: body.description?.trim() || null,
    })
    .returning();

  return NextResponse.json({ project: created }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  if (!isSameOriginMutation(req.headers)) {
    return NextResponse.json({ error: "Cross-site request blocked" }, { status: 403 });
  }
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = (await req.json()) as {
    id?: string;
    name?: string;
    description?: string | null;
  };
  if (!body.id || !body.name?.trim()) {
    return NextResponse.json({ error: "id and name are required" }, { status: 400 });
  }

  const [updated] = await db
    .update(projects)
    .set({
      name: body.name.trim(),
      description: body.description?.trim() || null,
    })
    .where(eq(projects.id, body.id))
    .returning();

  if (!updated) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  return NextResponse.json({ project: updated });
}

export async function DELETE(req: NextRequest) {
  if (!isSameOriginMutation(req.headers)) {
    return NextResponse.json({ error: "Cross-site request blocked" }, { status: 403 });
  }
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const id = req.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Missing id" }, { status: 400 });
  }
  await db.delete(projects).where(eq(projects.id, id));
  return NextResponse.json({ ok: true });
}
