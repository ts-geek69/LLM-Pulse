import { db } from "@/db";
import { modelPricing } from "@/db/schema";
import { and, eq } from "drizzle-orm";

export async function calculateCostUsd(
  provider: string,
  model: string,
  inputTokens: number,
  outputTokens: number
): Promise<number> {
  const rows = await db
    .select()
    .from(modelPricing)
    .where(and(eq(modelPricing.provider, provider), eq(modelPricing.model, model)))
    .limit(1);

  let inputCostPer1m = 0;
  let outputCostPer1m = 0;

  if (rows.length > 0) {
    inputCostPer1m = Number(rows[0].inputCostPer1m);
    outputCostPer1m = Number(rows[0].outputCostPer1m);
  } else {
    // Try prefix match in DB for dated model snapshots (e.g. gpt-4o-2024-11-20)
    const allProviderRows = await db
      .select()
      .from(modelPricing)
      .where(eq(modelPricing.provider, provider));

    const matched = allProviderRows
      .filter((r) => model.startsWith(r.model))
      .sort((a, b) => b.model.length - a.model.length)[0];

    if (matched) {
      inputCostPer1m = Number(matched.inputCostPer1m);
      outputCostPer1m = Number(matched.outputCostPer1m);
    }
  }

  const cost =
    (inputTokens / 1_000_000) * inputCostPer1m +
    (outputTokens / 1_000_000) * outputCostPer1m;

  return Number(cost.toFixed(8));
}
