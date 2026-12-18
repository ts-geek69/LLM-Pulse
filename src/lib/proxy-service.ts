import { db } from "@/db";
import { providerKeys, requestLogs, virtualKeys, VirtualKey } from "@/db/schema";
import { decryptSecret, hashVirtualKey } from "./crypto";
import { calculateCostUsd } from "./pricing";
import { dispatchAlertEvent } from "./alerts";
import { computeNextBudgetResetAt, normalizeBudgetPeriod } from "./budget";
import { and, eq, isNull, lte, or, sql } from "drizzle-orm";

export type VirtualKeyAuthResult =
  | { ok: true; virtualKey: VirtualKey }
  | { ok: false; status: number; message: string };

export function extractBearerOrApiKey(headers: Headers): string | null {
  const auth = headers.get("authorization");
  if (auth && auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  const xApiKey = headers.get("x-api-key");
  if (xApiKey) {
    return xApiKey.trim();
  }
  return null;
}

export async function authenticateVirtualKey(headers: Headers): Promise<VirtualKeyAuthResult> {
  const rawKey = extractBearerOrApiKey(headers);
  if (!rawKey) {
    return { ok: false, status: 401, message: "Missing Authorization Bearer virtual key" };
  }

  const keyHash = hashVirtualKey(rawKey);
  const rows = await db
    .select()
    .from(virtualKeys)
    .where(eq(virtualKeys.keyHash, keyHash))
    .limit(1);

  if (rows.length === 0) {
    return { ok: false, status: 401, message: "Invalid virtual key" };
  }

  let vk = rows[0];
  if (!vk.isActive) {
    return { ok: false, status: 403, message: "Virtual key is disabled" };
  }

  if (vk.expiresAt && new Date(vk.expiresAt).getTime() <= Date.now()) {
    return { ok: false, status: 403, message: "Virtual key has expired" };
  }

  const period = normalizeBudgetPeriod(vk.budgetPeriod);
  if (period !== "lifetime") {
    const now = new Date();
    const resetDue = !vk.budgetResetAt || new Date(vk.budgetResetAt).getTime() <= now.getTime();
    if (resetDue) {
      const nextReset = computeNextBudgetResetAt(period, now);
      await db
        .update(virtualKeys)
        .set({
          spentUsd: "0",
          alert80SentAt: null,
          alert100SentAt: null,
          budgetResetAt: nextReset,
        })
        .where(
          and(
            eq(virtualKeys.id, vk.id),
            or(isNull(virtualKeys.budgetResetAt), lte(virtualKeys.budgetResetAt, now))
          )
        );
      vk = {
        ...vk,
        spentUsd: "0",
        alert80SentAt: null,
        alert100SentAt: null,
        budgetResetAt: nextReset,
      };
    }
  }

  if (vk.budgetLimitUsd !== null && Number(vk.spentUsd) >= Number(vk.budgetLimitUsd)) {
    return { ok: false, status: 429, message: "Virtual key budget limit exceeded" };
  }

  return { ok: true, virtualKey: vk };
}

export function isModelAllowedForKey(
  vk: VirtualKey,
  model: string,
  provider?: string
): boolean {
  if (!vk.allowedModels || vk.allowedModels.length === 0) {
    return true;
  }
  const normalized = model.trim().toLowerCase();
  const withProvider = provider ? `${provider.toLowerCase()}/${normalized}` : null;
  return vk.allowedModels.some((allowed) => {
    const a = allowed.trim().toLowerCase();
    return a === normalized || (withProvider !== null && a === withProvider);
  });
}

export async function getActiveProviderCredential(
  provider: string,
  providerKeyId?: string | null
): Promise<{
  apiKey: string;
  baseUrl: string | null;
} | null> {
  const conditions = [eq(providerKeys.provider, provider), eq(providerKeys.isActive, true)];
  if (providerKeyId) {
    conditions.push(eq(providerKeys.id, providerKeyId));
  }

  const rows = await db
    .select()
    .from(providerKeys)
    .where(and(...conditions))
    .limit(1);

  if (rows.length === 0) {
    return null;
  }

  const row = rows[0];
  return {
    apiKey: decryptSecret(row.encryptedKey),
    baseUrl: row.baseUrl,
  };
}

export async function recordProxyUsage(params: {
  virtualKey: VirtualKey;
  provider: string;
  model: string;
  endpoint: string;
  isStreaming: boolean;
  promptJson: unknown;
  responseText: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  latencyMs: number;
  ttftMs?: number;
  cacheHit?: boolean;
  statusCode: number;
  errorMessage?: string;
}) {
  const costUsd = params.cacheHit
    ? 0
    : await calculateCostUsd(
        params.provider,
        params.model,
        params.inputTokens,
        params.outputTokens
      );

  await db.insert(requestLogs).values({
    projectId: params.virtualKey.projectId,
    virtualKeyId: params.virtualKey.id,
    provider: params.provider,
    model: params.model,
    endpoint: params.endpoint,
    isStreaming: params.isStreaming,
    promptJson: params.virtualKey.logPrompts ? params.promptJson : null,
    responseText: params.virtualKey.logPrompts ? params.responseText : null,
    inputTokens: params.inputTokens,
    outputTokens: params.outputTokens,
    totalTokens: params.totalTokens,
    costUsd: costUsd.toFixed(8),
    latencyMs: params.latencyMs,
    ttftMs: params.ttftMs ?? null,
    cacheHit: Boolean(params.cacheHit),
    statusCode: params.statusCode,
    errorMessage: params.errorMessage ?? null,
  });

  if (costUsd > 0) {
    await db
      .update(virtualKeys)
      .set({
        spentUsd: sql`${virtualKeys.spentUsd} + ${costUsd.toFixed(8)}::numeric`,
      })
      .where(eq(virtualKeys.id, params.virtualKey.id));

    const limitNum =
      params.virtualKey.budgetLimitUsd !== null
        ? Number(params.virtualKey.budgetLimitUsd)
        : null;
    if (limitNum && limitNum > 0) {
      const newSpent = Number(params.virtualKey.spentUsd) + costUsd;
      if (newSpent >= limitNum && !params.virtualKey.alert100SentAt) {
        await db
          .update(virtualKeys)
          .set({ alert100SentAt: new Date() })
          .where(and(eq(virtualKeys.id, params.virtualKey.id), isNull(virtualKeys.alert100SentAt)));
        dispatchAlertEvent(
          "budget_100",
          "Budget Cap Reached (100%)",
          `Virtual key "${params.virtualKey.name}" reached $${newSpent.toFixed(4)} / $${limitNum.toFixed(4)}.`,
          {
            virtualKeyId: params.virtualKey.id,
            virtualKeyName: params.virtualKey.name,
            spentUsd: newSpent,
            budgetLimitUsd: limitNum,
          }
        ).catch(() => {});
      } else if (newSpent >= limitNum * 0.8 && !params.virtualKey.alert80SentAt) {
        await db
          .update(virtualKeys)
          .set({ alert80SentAt: new Date() })
          .where(and(eq(virtualKeys.id, params.virtualKey.id), isNull(virtualKeys.alert80SentAt)));
        dispatchAlertEvent(
          "budget_80",
          "Budget Warning (80%+)",
          `Virtual key "${params.virtualKey.name}" reached $${newSpent.toFixed(4)} of $${limitNum.toFixed(4)}.`,
          {
            virtualKeyId: params.virtualKey.id,
            virtualKeyName: params.virtualKey.name,
            spentUsd: newSpent,
            budgetLimitUsd: limitNum,
          }
        ).catch(() => {});
      }
    }
  }

  if (params.statusCode >= 500) {
    dispatchAlertEvent(
      "upstream_error",
      `Upstream Error (${params.statusCode})`,
      `Request to ${params.provider}/${params.model} via "${params.virtualKey.name}" failed with HTTP ${params.statusCode}.`,
      {
        virtualKeyId: params.virtualKey.id,
        provider: params.provider,
        model: params.model,
        statusCode: params.statusCode,
        errorMessage: params.errorMessage ?? null,
      }
    ).catch(() => {});
  }
}
