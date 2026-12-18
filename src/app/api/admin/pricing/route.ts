import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { modelPricing } from "@/db/schema";
import { isAdminAuthenticated, isSameOriginMutation } from "@/lib/auth";
import { asc, eq } from "drizzle-orm";

export async function GET() {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const rows = await db
    .select()
    .from(modelPricing)
    .orderBy(asc(modelPricing.provider), asc(modelPricing.model));
  return NextResponse.json({ pricing: rows });
}

export async function POST(req: NextRequest) {
  if (!isSameOriginMutation(req.headers)) {
    return NextResponse.json({ error: "Cross-site request blocked" }, { status: 403 });
  }
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = (await req.json()) as {
    provider?: string;
    model?: string;
    inputCostPer1m?: string | number;
    outputCostPer1m?: string | number;
  };

  if (!body.provider?.trim() || !body.model?.trim()) {
    return NextResponse.json({ error: "provider and model are required" }, { status: 400 });
  }

  const inputNum = Number(body.inputCostPer1m ?? 0);
  const outputNum = Number(body.outputCostPer1m ?? 0);
  if (!Number.isFinite(inputNum) || inputNum < 0 || !Number.isFinite(outputNum) || outputNum < 0) {
    return NextResponse.json(
      { error: "inputCostPer1m and outputCostPer1m must be non-negative numbers" },
      { status: 400 }
    );
  }

  const inputCost = inputNum.toFixed(6);
  const outputCost = outputNum.toFixed(6);

  const [row] = await db
    .insert(modelPricing)
    .values({
      provider: body.provider.trim().toLowerCase(),
      model: body.model.trim(),
      inputCostPer1m: inputCost,
      outputCostPer1m: outputCost,
    })
    .onConflictDoUpdate({
      target: [modelPricing.provider, modelPricing.model],
      set: {
        inputCostPer1m: inputCost,
        outputCostPer1m: outputCost,
        updatedAt: new Date(),
      },
    })
    .returning();

  return NextResponse.json({ pricing: row });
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
  await db.delete(modelPricing).where(eq(modelPricing.id, id));
  return NextResponse.json({ ok: true });
}
