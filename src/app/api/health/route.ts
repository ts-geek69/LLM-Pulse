import { NextResponse } from "next/server";
import { db } from "@/db";
import { sql } from "drizzle-orm";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await db.execute(sql`SELECT 1`);
    return NextResponse.json({ status: "ok", database: "connected" });
  } catch (err) {
    return NextResponse.json(
      {
        status: "error",
        database: "disconnected",
        ...(process.env.NODE_ENV !== "production"
          ? { message: err instanceof Error ? err.message : "Database error" }
          : {}),
      },
      { status: 500 }
    );
  }
}
