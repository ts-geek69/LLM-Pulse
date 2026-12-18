import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { projects, providerKeys, virtualKeys } from "@/db/schema";
import { isAdminAuthenticated, isSameOriginMutation } from "@/lib/auth";
import { decryptSecret, encryptSecret, generateVirtualKey } from "@/lib/crypto";
import { computeNextBudgetResetAt, normalizeBudgetPeriod } from "@/lib/budget";
import { desc, eq, sql } from "drizzle-orm";

export async function GET(req: NextRequest) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const revealId = req.nextUrl.searchParams.get("revealId");
  if (revealId) {
    const [row] = await db
      .select({ encryptedKey: virtualKeys.encryptedKey })
      .from(virtualKeys)
      .where(eq(virtualKeys.id, revealId))
      .limit(1);

    if (!row) {
      return NextResponse.json({ error: "Virtual key not found" }, { status: 404 });
    }
    if (!row.encryptedKey) {
      return NextResponse.json(
        { error: "This legacy key was created before encrypted storage was enabled" },
        { status: 400 }
      );
    }
    return NextResponse.json({ rawKey: decryptSecret(row.encryptedKey) });
  }

  const rows = await db
    .select({
      id: virtualKeys.id,
      projectId: virtualKeys.projectId,
      projectName: projects.name,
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
      budgetPeriod: virtualKeys.budgetPeriod,
      budgetResetAt: virtualKeys.budgetResetAt,
      rateLimitRpm: virtualKeys.rateLimitRpm,
      allowedModels: virtualKeys.allowedModels,
      expiresAt: virtualKeys.expiresAt,
      cacheTtlSeconds: virtualKeys.cacheTtlSeconds,
      createdAt: virtualKeys.createdAt,
    })
    .from(virtualKeys)
    .leftJoin(projects, eq(virtualKeys.projectId, projects.id))
    .leftJoin(providerKeys, eq(virtualKeys.providerKeyId, providerKeys.id))
    .orderBy(desc(virtualKeys.createdAt));

  return NextResponse.json({ virtualKeys: rows });
}

export async function POST(req: NextRequest) {
  if (!isSameOriginMutation(req.headers)) {
    return NextResponse.json({ error: "Cross-site request blocked" }, { status: 403 });
  }
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await req.json()) as {
    projectId?: string;
    providerKeyId?: string | null;
    name?: string;
    logPrompts?: boolean;
    budgetLimitUsd?: string | number | null;
    budgetPeriod?: string;
    rateLimitRpm?: string | number | null;
    allowedModels?: string[] | string | null;
    expiresAt?: string | null;
    cacheTtlSeconds?: string | number | null;
  };

  if (!body.projectId || !body.providerKeyId?.trim() || !body.name?.trim()) {
    return NextResponse.json(
      { error: "projectId, providerKeyId, and name are required" },
      { status: 400 }
    );
  }

  let parsedRpm: number | null = null;
  if (
    body.rateLimitRpm !== undefined &&
    body.rateLimitRpm !== null &&
    String(body.rateLimitRpm).trim() !== ""
  ) {
    const n = Number(body.rateLimitRpm);
    if (!Number.isInteger(n) || n <= 0) {
      return NextResponse.json(
        { error: "rateLimitRpm must be a positive integer" },
        { status: 400 }
      );
    }
    parsedRpm = n;
  }

  let parsedAllowedModels: string[] | null = null;
  if (Array.isArray(body.allowedModels)) {
    const cleaned = body.allowedModels.map((m) => String(m).trim()).filter(Boolean);
    parsedAllowedModels = cleaned.length > 0 ? cleaned : null;
  } else if (typeof body.allowedModels === "string" && body.allowedModels.trim()) {
    const cleaned = body.allowedModels
      .split(",")
      .map((m) => m.trim())
      .filter(Boolean);
    parsedAllowedModels = cleaned.length > 0 ? cleaned : null;
  }

  const [pkRow] = await db
    .select({ id: providerKeys.id })
    .from(providerKeys)
    .where(eq(providerKeys.id, body.providerKeyId.trim()))
    .limit(1);
  if (!pkRow) {
    return NextResponse.json({ error: "Selected provider vault key not found" }, { status: 400 });
  }
  const parsedProviderKeyId = pkRow.id;

  let parsedExpiresAt: Date | null = null;
  if (body.expiresAt && body.expiresAt.trim()) {
    const dt = new Date(body.expiresAt.trim());
    if (Number.isNaN(dt.getTime())) {
      return NextResponse.json({ error: "Invalid expiresAt date" }, { status: 400 });
    }
    parsedExpiresAt = dt;
  }

  let budget: string | null = null;
  if (
    body.budgetLimitUsd !== undefined &&
    body.budgetLimitUsd !== null &&
    String(body.budgetLimitUsd).trim() !== ""
  ) {
    const budgetNum = Number(body.budgetLimitUsd);
    if (!Number.isFinite(budgetNum) || budgetNum < 0) {
      return NextResponse.json(
        { error: "budgetLimitUsd must be a non-negative number" },
        { status: 400 }
      );
    }
    budget = budgetNum.toFixed(6);
  }
  const { rawKey, keyHash, keyPrefix } = generateVirtualKey();

  const parsedCacheTtl =
    body.cacheTtlSeconds !== undefined &&
    body.cacheTtlSeconds !== null &&
    String(body.cacheTtlSeconds).trim() !== "" &&
    Number(body.cacheTtlSeconds) > 0
      ? Math.floor(Number(body.cacheTtlSeconds))
      : null;
  const budgetPeriod = normalizeBudgetPeriod(body.budgetPeriod);
  const budgetResetAt = computeNextBudgetResetAt(budgetPeriod);

  const [created] = await db
    .insert(virtualKeys)
    .values({
      projectId: body.projectId,
      providerKeyId: parsedProviderKeyId,
      name: body.name.trim(),
      keyHash,
      keyPrefix,
      encryptedKey: encryptSecret(rawKey),
      logPrompts: body.logPrompts ?? true,
      budgetLimitUsd: budget,
      budgetPeriod,
      budgetResetAt,
      rateLimitRpm: parsedRpm,
      allowedModels: parsedAllowedModels,
      expiresAt: parsedExpiresAt,
      cacheTtlSeconds: parsedCacheTtl,
    })
    .returning();

  return NextResponse.json(
    {
      virtualKey: created,
      // Returned once at creation time so the user can copy it
      rawKey,
    },
    { status: 201 }
  );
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
    action?: "rotate" | "resetSpend";
    name?: string;
    providerKeyId?: string | null;
    isActive?: boolean;
    logPrompts?: boolean;
    budgetLimitUsd?: string | number | null;
    budgetPeriod?: string;
    rateLimitRpm?: string | number | null;
    allowedModels?: string[] | string | null;
    expiresAt?: string | null;
    cacheTtlSeconds?: string | number | null;
  };

  if (!body.id) {
    return NextResponse.json({ error: "id is required" }, { status: 400 });
  }

  if (body.action === "rotate") {
    const { rawKey, keyHash, keyPrefix } = generateVirtualKey();
    const [updated] = await db
      .update(virtualKeys)
      .set({
        keyHash,
        keyPrefix,
        encryptedKey: encryptSecret(rawKey),
      })
      .where(eq(virtualKeys.id, body.id))
      .returning({ id: virtualKeys.id });

    if (!updated) {
      return NextResponse.json({ error: "Virtual key not found" }, { status: 404 });
    }

    return NextResponse.json({ ok: true, rawKey, keyPrefix });
  }

  if (body.action === "resetSpend") {
    const [updated] = await db
      .update(virtualKeys)
      .set({
        spentUsd: "0",
        alert80SentAt: null,
        alert100SentAt: null,
      })
      .where(eq(virtualKeys.id, body.id))
      .returning({ id: virtualKeys.id });

    if (!updated) {
      return NextResponse.json({ error: "Virtual key not found" }, { status: 404 });
    }

    return NextResponse.json({ ok: true });
  }

  const updates: Partial<typeof virtualKeys.$inferInsert> = {};
  if (body.name !== undefined) {
    if (!body.name.trim()) {
      return NextResponse.json({ error: "name cannot be empty" }, { status: 400 });
    }
    updates.name = body.name.trim();
  }
  if (body.providerKeyId !== undefined) {
    if (!body.providerKeyId || body.providerKeyId.trim() === "") {
      return NextResponse.json({ error: "providerKeyId cannot be empty" }, { status: 400 });
    }
    const [pkRow] = await db
      .select({ id: providerKeys.id })
      .from(providerKeys)
      .where(eq(providerKeys.id, body.providerKeyId.trim()))
      .limit(1);
    if (!pkRow) {
      return NextResponse.json(
        { error: "Selected provider vault key not found" },
        { status: 400 }
      );
    }
    updates.providerKeyId = pkRow.id;
  }
  if (typeof body.isActive === "boolean") updates.isActive = body.isActive;
  if (typeof body.logPrompts === "boolean") updates.logPrompts = body.logPrompts;
  if (body.budgetLimitUsd !== undefined) {
    if (body.budgetLimitUsd === null || String(body.budgetLimitUsd).trim() === "") {
      updates.budgetLimitUsd = null;
    } else {
      const budgetNum = Number(body.budgetLimitUsd);
      if (!Number.isFinite(budgetNum) || budgetNum < 0) {
        return NextResponse.json(
          { error: "budgetLimitUsd must be a non-negative number" },
          { status: 400 }
        );
      }
      updates.budgetLimitUsd = budgetNum.toFixed(6);
    }
  }
  if (body.budgetPeriod !== undefined) {
    const period = normalizeBudgetPeriod(body.budgetPeriod);
    updates.budgetPeriod = period;
    updates.budgetResetAt = computeNextBudgetResetAt(period);
  }
  if (body.rateLimitRpm !== undefined) {
    if (body.rateLimitRpm === null || String(body.rateLimitRpm).trim() === "") {
      updates.rateLimitRpm = null;
    } else {
      const n = Number(body.rateLimitRpm);
      if (!Number.isInteger(n) || n <= 0) {
        return NextResponse.json(
          { error: "rateLimitRpm must be a positive integer" },
          { status: 400 }
        );
      }
      updates.rateLimitRpm = n;
    }
  }
  if (body.allowedModels !== undefined) {
    if (body.allowedModels === null) {
      updates.allowedModels = null;
    } else if (Array.isArray(body.allowedModels)) {
      const cleaned = body.allowedModels.map((m) => String(m).trim()).filter(Boolean);
      updates.allowedModels = cleaned.length > 0 ? cleaned : null;
    } else if (typeof body.allowedModels === "string") {
      const cleaned = body.allowedModels
        .split(",")
        .map((m) => m.trim())
        .filter(Boolean);
      updates.allowedModels = cleaned.length > 0 ? cleaned : null;
    }
  }
  if (body.expiresAt !== undefined) {
    if (body.expiresAt === null || body.expiresAt.trim() === "") {
      updates.expiresAt = null;
    } else {
      const dt = new Date(body.expiresAt.trim());
      if (Number.isNaN(dt.getTime())) {
        return NextResponse.json({ error: "Invalid expiresAt date" }, { status: 400 });
      }
      updates.expiresAt = dt;
    }
  }

  if (body.cacheTtlSeconds !== undefined) {
    if (
      body.cacheTtlSeconds === null ||
      String(body.cacheTtlSeconds).trim() === "" ||
      Number(body.cacheTtlSeconds) <= 0
    ) {
      updates.cacheTtlSeconds = null;
    } else {
      const ttl = Number(body.cacheTtlSeconds);
      if (!Number.isInteger(ttl) || ttl <= 0) {
        return NextResponse.json(
          { error: "cacheTtlSeconds must be a positive integer" },
          { status: 400 }
        );
      }
      updates.cacheTtlSeconds = ttl;
    }
  }

  await db.update(virtualKeys).set(updates).where(eq(virtualKeys.id, body.id));
  return NextResponse.json({ ok: true });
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
  await db.delete(virtualKeys).where(eq(virtualKeys.id, id));
  return NextResponse.json({ ok: true });
}
