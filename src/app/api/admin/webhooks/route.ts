import { NextRequest, NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { alertWebhooks } from "@/db/schema";
import { isAdminAuthenticated, isSameOriginMutation } from "@/lib/auth";
import { validateExternalUrlWithDns } from "@/lib/url-validation";
import {
  postWebhookPayload,
  VALID_ALERT_EVENTS,
  type AlertEventType,
} from "@/lib/alerts";

function parseEvents(raw: unknown): AlertEventType[] | null {
  if (!Array.isArray(raw)) return null;
  const filtered = raw.filter(
    (e): e is AlertEventType =>
      typeof e === "string" && (VALID_ALERT_EVENTS as readonly string[]).includes(e)
  );
  return filtered.length > 0 ? Array.from(new Set(filtered)) : null;
}

export async function GET() {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rows = await db
    .select()
    .from(alertWebhooks)
    .orderBy(desc(alertWebhooks.createdAt));

  return NextResponse.json({ webhooks: rows });
}

export async function POST(req: NextRequest) {
  if (!isSameOriginMutation(req.headers)) {
    return NextResponse.json({ error: "Cross-site request blocked" }, { status: 403 });
  }
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await req.json()) as {
    action?: string;
    id?: string;
    name?: string;
    url?: string;
    events?: unknown;
  };

  if (body.action === "test") {
    if (!body.id) {
      return NextResponse.json({ error: "id is required for test" }, { status: 400 });
    }

    const [webhook] = await db
      .select()
      .from(alertWebhooks)
      .where(eq(alertWebhooks.id, body.id))
      .limit(1);

    if (!webhook) {
      return NextResponse.json({ error: "Webhook not found" }, { status: 404 });
    }

    const urlCheck = await validateExternalUrlWithDns(webhook.url, "Webhook URL");
    if (!urlCheck.ok) {
      return NextResponse.json({ error: urlCheck.error }, { status: 400 });
    }

    const delivered = await postWebhookPayload(urlCheck.url, {
      event: "budget_80",
      title: "LLM Pulse Test Alert",
      message: `Test webhook notification for "${webhook.name}" succeeded.`,
      timestamp: new Date().toISOString(),
      data: { test: true, webhookId: webhook.id },
    });

    if (!delivered) {
      return NextResponse.json(
        { error: "Webhook endpoint returned a non-2xx response or timed out" },
        { status: 502 }
      );
    }

    await db
      .update(alertWebhooks)
      .set({ lastTriggeredAt: new Date() })
      .where(eq(alertWebhooks.id, webhook.id));

    return NextResponse.json({ ok: true });
  }

  if (!body.name || !body.name.trim()) {
    return NextResponse.json({ error: "name is required" }, { status: 400 });
  }
  if (!body.url || !body.url.trim()) {
    return NextResponse.json({ error: "url is required" }, { status: 400 });
  }

  const urlCheck = await validateExternalUrlWithDns(body.url, "Webhook URL");
  if (!urlCheck.ok) {
    return NextResponse.json({ error: urlCheck.error }, { status: 400 });
  }

  const events = parseEvents(body.events) ?? ["budget_80", "budget_100", "upstream_error"];

  const [created] = await db
    .insert(alertWebhooks)
    .values({
      name: body.name.trim(),
      url: urlCheck.url,
      events,
    })
    .returning();

  return NextResponse.json({ webhook: created }, { status: 201 });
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
    url?: string;
    events?: unknown;
    isActive?: boolean;
  };

  if (!body.id) {
    return NextResponse.json({ error: "id is required" }, { status: 400 });
  }

  const updates: Partial<typeof alertWebhooks.$inferInsert> = {};

  if (body.name !== undefined) {
    if (!body.name.trim()) {
      return NextResponse.json({ error: "name cannot be empty" }, { status: 400 });
    }
    updates.name = body.name.trim();
  }

  if (body.url !== undefined) {
    const urlCheck = await validateExternalUrlWithDns(body.url, "Webhook URL");
    if (!urlCheck.ok) {
      return NextResponse.json({ error: urlCheck.error }, { status: 400 });
    }
    updates.url = urlCheck.url;
  }

  if (body.events !== undefined) {
    const parsed = parseEvents(body.events);
    if (!parsed) {
      return NextResponse.json({ error: "At least one valid event is required" }, { status: 400 });
    }
    updates.events = parsed;
  }

  if (typeof body.isActive === "boolean") {
    updates.isActive = body.isActive;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "No valid fields to update" }, { status: 400 });
  }

  const [updated] = await db
    .update(alertWebhooks)
    .set(updates)
    .where(eq(alertWebhooks.id, body.id))
    .returning();

  if (!updated) {
    return NextResponse.json({ error: "Webhook not found" }, { status: 404 });
  }

  return NextResponse.json({ webhook: updated });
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
    return NextResponse.json({ error: "id query param is required" }, { status: 400 });
  }

  await db.delete(alertWebhooks).where(eq(alertWebhooks.id, id));
  return NextResponse.json({ ok: true });
}
