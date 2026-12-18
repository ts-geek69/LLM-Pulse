import { db } from "@/db";
import { alertWebhooks } from "@/db/schema";
import { eq } from "drizzle-orm";
import { validateExternalUrlWithDns } from "./url-validation";

export type AlertEventType = "budget_80" | "budget_100" | "upstream_error";

export const VALID_ALERT_EVENTS: AlertEventType[] = [
  "budget_80",
  "budget_100",
  "upstream_error",
];

const WEBHOOK_TIMEOUT_MS = 5_000;

export interface AlertPayload {
  event: AlertEventType | "test";
  title: string;
  message: string;
  data?: Record<string, unknown>;
  timestamp: string;
}

export async function postWebhookPayload(url: string, payload: AlertPayload): Promise<boolean> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "LLM-Pulse-Alerts/1.0",
      },
      // Includes `text` and `content` so Slack, Discord, and custom endpoints all render cleanly
      body: JSON.stringify({
        text: `[LLM Pulse] ${payload.title}: ${payload.message}`,
        content: `[LLM Pulse] ${payload.title}: ${payload.message}`,
        ...payload,
      }),
      redirect: "error",
      signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function dispatchAlertEvent(
  event: AlertEventType,
  title: string,
  message: string,
  data?: Record<string, unknown>
): Promise<void> {
  const hooks = await db
    .select()
    .from(alertWebhooks)
    .where(eq(alertWebhooks.isActive, true));

  const matching = hooks.filter(
    (h) => Array.isArray(h.events) && h.events.includes(event)
  );
  if (matching.length === 0) return;

  const payload: AlertPayload = {
    event,
    title,
    message,
    data,
    timestamp: new Date().toISOString(),
  };

  await Promise.allSettled(
    matching.map(async (hook) => {
      const check = await validateExternalUrlWithDns(hook.url, "Webhook URL");
      if (!check.ok) return;
      const ok = await postWebhookPayload(check.url, payload);
      if (ok) {
        await db
          .update(alertWebhooks)
          .set({ lastTriggeredAt: new Date() })
          .where(eq(alertWebhooks.id, hook.id));
      }
    })
  );
}
