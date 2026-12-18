import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { modelPricing } from "@/db/schema";
import { authenticateVirtualKey } from "@/lib/proxy-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const authResult = await authenticateVirtualKey(req.headers);
  if (!authResult.ok) {
    return NextResponse.json(
      { error: { message: authResult.message, type: "authentication_error" } },
      { status: authResult.status }
    );
  }

  const rows = await db.select().from(modelPricing);
  return NextResponse.json({
    object: "list",
    data: rows.map((r) => ({
      id: r.model,
      object: "model",
      owned_by: r.provider,
    })),
  });
}
