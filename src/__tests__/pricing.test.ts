import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockSelect, mockFrom, mockWhere, mockLimit } = vi.hoisted(() => {
  const mockLimit = vi.fn();
  const mockWhere = vi.fn();
  const mockFrom = vi.fn();
  const mockSelect = vi.fn();
  return { mockSelect, mockFrom, mockWhere, mockLimit };
});

vi.mock("@/db", () => ({
  db: {
    select: mockSelect,
  },
}));

vi.mock("@/db/schema", () => ({
  modelPricing: {
    provider: "provider",
    model: "model",
  },
}));

import { calculateCostUsd } from "../lib/pricing";

describe("calculateCostUsd", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelect.mockReturnValue({ from: mockFrom });
    mockFrom.mockReturnValue({ where: mockWhere });
  });

  it("calculates cost from exact model pricing match", async () => {
    mockWhere.mockReturnValueOnce({ limit: mockLimit });
    mockLimit.mockResolvedValueOnce([
      {
        provider: "openai",
        model: "gpt-4o-mini",
        inputCostPer1m: "0.150000",
        outputCostPer1m: "0.600000",
      },
    ]);

    const cost = await calculateCostUsd("openai", "gpt-4o-mini", 1_000_000, 500_000);
    // 1M * 0.15 + 0.5M * 0.60 = 0.15 + 0.30 = 0.45
    expect(cost).toBe(0.45);
    expect(mockLimit).toHaveBeenCalledWith(1);
  });

  it("falls back to longest prefix match for dated model snapshots", async () => {
    // First query (exact match) returns empty
    mockWhere.mockReturnValueOnce({ limit: mockLimit });
    mockLimit.mockResolvedValueOnce([]);

    // Second query (all provider rows) returns multiple prefix candidates
    mockWhere.mockResolvedValueOnce([
      {
        provider: "openai",
        model: "gpt-4",
        inputCostPer1m: "30.000000",
        outputCostPer1m: "60.000000",
      },
      {
        provider: "openai",
        model: "gpt-4o",
        inputCostPer1m: "2.500000",
        outputCostPer1m: "10.000000",
      },
      {
        provider: "openai",
        model: "gpt-4o-mini",
        inputCostPer1m: "0.150000",
        outputCostPer1m: "0.600000",
      },
    ]);

    const cost = await calculateCostUsd("openai", "gpt-4o-2024-11-20", 2_000, 1_000);
    // Should match "gpt-4o" (length 6) over "gpt-4" (length 5)
    // (2000/1e6)*2.5 + (1000/1e6)*10 = 0.005 + 0.01 = 0.015
    expect(cost).toBe(0.015);
  });

  it("returns 0 when no exact or prefix pricing exists", async () => {
    mockWhere.mockReturnValueOnce({ limit: mockLimit });
    mockLimit.mockResolvedValueOnce([]);
    mockWhere.mockResolvedValueOnce([
      {
        provider: "openai",
        model: "gpt-4o",
        inputCostPer1m: "2.500000",
        outputCostPer1m: "10.000000",
      },
    ]);

    const cost = await calculateCostUsd("openai", "unknown-model", 10_000, 5_000);
    expect(cost).toBe(0);
  });

  it("rounds cost to 8 decimal places", async () => {
    mockWhere.mockReturnValueOnce({ limit: mockLimit });
    mockLimit.mockResolvedValueOnce([
      {
        provider: "anthropic",
        model: "claude-3-5-haiku",
        inputCostPer1m: "0.800000",
        outputCostPer1m: "4.000000",
      },
    ]);

    const cost = await calculateCostUsd("anthropic", "claude-3-5-haiku", 3, 7);
    // (3/1e6)*0.8 + (7/1e6)*4.0 = 0.0000024 + 0.000028 = 0.0000304
    expect(cost).toBe(0.0000304);
  });
});
