import crypto from "crypto";
import { and, eq, gt, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { responseCache } from "@/db/schema";

export function buildCacheKey(params: {
  endpoint: string;
  provider: string;
  providerKeyId?: string | null;
  model: string;
  body: Record<string, unknown>;
}): string {
  const canonical = {
    endpoint: params.endpoint,
    provider: params.provider,
    providerKeyId: params.providerKeyId ?? null,
    model: params.model,
    messages: params.body.messages ?? null,
    system: params.body.system ?? null,
    temperature: params.body.temperature ?? null,
    max_tokens: params.body.max_tokens ?? null,
    max_completion_tokens: params.body.max_completion_tokens ?? null,
    top_p: params.body.top_p ?? null,
    stop: params.body.stop ?? null,
    seed: params.body.seed ?? null,
    frequency_penalty: params.body.frequency_penalty ?? null,
    presence_penalty: params.body.presence_penalty ?? null,
    tools: params.body.tools ?? null,
    tool_choice: params.body.tool_choice ?? null,
    response_format: params.body.response_format ?? null,
  };
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(canonical))
    .digest("hex");
}

export async function getCachedResponse(projectId: string, cacheKey: string) {
  const [entry] = await db
    .select()
    .from(responseCache)
    .where(
      and(
        eq(responseCache.projectId, projectId),
        eq(responseCache.cacheKey, cacheKey),
        gt(responseCache.expiresAt, new Date())
      )
    )
    .limit(1);

  if (!entry) return null;

  await db
    .update(responseCache)
    .set({ hitCount: sql`${responseCache.hitCount} + 1` })
    .where(eq(responseCache.id, entry.id));

  return entry;
}

export async function storeCachedResponse(params: {
  projectId: string;
  cacheKey: string;
  provider: string;
  model: string;
  responseJson: unknown;
  responseText: string | null;
  inputTokens: number;
  outputTokens: number;
  ttlSeconds: number;
}) {
  const expiresAt = new Date(Date.now() + params.ttlSeconds * 1000);
  await db
    .insert(responseCache)
    .values({
      projectId: params.projectId,
      cacheKey: params.cacheKey,
      provider: params.provider,
      model: params.model,
      responseJson: params.responseJson,
      responseText: params.responseText,
      inputTokens: params.inputTokens,
      outputTokens: params.outputTokens,
      hitCount: 0,
      expiresAt,
    })
    .onConflictDoUpdate({
      target: [responseCache.projectId, responseCache.cacheKey],
      set: {
        responseJson: params.responseJson,
        responseText: params.responseText,
        inputTokens: params.inputTokens,
        outputTokens: params.outputTokens,
        hitCount: 0,
        expiresAt,
      },
    });

  // Opportunistically prune expired cache entries
  db.delete(responseCache)
    .where(lt(responseCache.expiresAt, new Date()))
    .catch(() => {});
}
