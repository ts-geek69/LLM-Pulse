export type BudgetPeriod = "lifetime" | "daily" | "monthly";

export function normalizeBudgetPeriod(raw: unknown): BudgetPeriod {
  if (raw === "daily" || raw === "monthly") return raw;
  return "lifetime";
}

/**
 * Computes the next UTC calendar reset boundary after `from`.
 * - daily: next 00:00:00.000 UTC
 * - monthly: 1st day of next month at 00:00:00.000 UTC
 * - lifetime: null
 */
export function computeNextBudgetResetAt(
  period: BudgetPeriod,
  from: Date = new Date()
): Date | null {
  if (period === "lifetime") return null;

  if (period === "daily") {
    return new Date(
      Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate() + 1, 0, 0, 0, 0)
    );
  }

  return new Date(
    Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1, 0, 0, 0, 0)
  );
}
