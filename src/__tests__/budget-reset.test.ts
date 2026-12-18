import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockDbSelect, mockDbUpdate } = vi.hoisted(() => ({
  mockDbSelect: vi.fn(),
  mockDbUpdate: vi.fn(),
}));

vi.mock("@/db", () => ({
  db: {
    select: mockDbSelect,
    update: mockDbUpdate,
  },
}));

vi.mock("@/db/schema", () => ({
  virtualKeys: { id: "id", keyHash: "keyHash" },
  providerKeys: {},
  requestLogs: {},
}));

vi.mock("@/lib/crypto", () => ({
  hashVirtualKey: vi.fn(() => "hashed-key"),
  decryptSecret: vi.fn(),
}));

vi.mock("@/lib/pricing", () => ({
  calculateCostUsd: vi.fn(),
}));

vi.mock("@/lib/alerts", () => ({
  dispatchAlertEvent: vi.fn(),
}));

import { computeNextBudgetResetAt, normalizeBudgetPeriod } from "../lib/budget";
import { authenticateVirtualKey } from "../lib/proxy-service";

describe("Daily / Monthly Budget Auto-Reset", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("computes UTC calendar boundaries for daily, monthly, and lifetime", () => {
    const sample = new Date("2026-12-17T14:35:00.000Z");

    expect(normalizeBudgetPeriod("daily")).toBe("daily");
    expect(normalizeBudgetPeriod("monthly")).toBe("monthly");
    expect(normalizeBudgetPeriod("unknown")).toBe("lifetime");

    expect(computeNextBudgetResetAt("lifetime", sample)).toBeNull();
    expect(computeNextBudgetResetAt("daily", sample)?.toISOString()).toBe(
      "2026-12-18T00:00:00.000Z"
    );
    expect(computeNextBudgetResetAt("monthly", sample)?.toISOString()).toBe(
      "2027-01-01T00:00:00.000Z"
    );
  });

  it("resets spentUsd and alert timestamps when daily budgetResetAt has passed", async () => {
    const pastReset = new Date("2026-12-16T00:00:00.000Z");
    const limit = vi.fn().mockResolvedValue([
      {
        id: "vk-daily-1",
        projectId: "proj-1",
        providerKeyId: "pk-1",
        name: "Daily Cap Key",
        keyHash: "hashed-key",
        keyPrefix: "sk-obs-d",
        encryptedKey: null,
        isActive: true,
        logPrompts: true,
        budgetLimitUsd: "5.000000",
        spentUsd: "5.250000",
        budgetPeriod: "daily",
        budgetResetAt: pastReset,
        rateLimitRpm: null,
        allowedModels: null,
        expiresAt: null,
        alert80SentAt: pastReset,
        alert100SentAt: pastReset,
        cacheTtlSeconds: null,
        createdAt: new Date(),
      },
    ]);
    const whereSelect = vi.fn().mockReturnValue({ limit });
    const fromSelect = vi.fn().mockReturnValue({ where: whereSelect });
    mockDbSelect.mockReturnValue({ from: fromSelect });

    const whereUpdate = vi.fn().mockResolvedValue([]);
    const setUpdate = vi.fn().mockReturnValue({ where: whereUpdate });
    mockDbUpdate.mockReturnValue({ set: setUpdate });

    const headers = new Headers({ Authorization: "Bearer sk-obs-test" });
    const result = await authenticateVirtualKey(headers);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.virtualKey.spentUsd).toBe("0");
      expect(result.virtualKey.alert80SentAt).toBeNull();
      expect(result.virtualKey.alert100SentAt).toBeNull();
      expect(result.virtualKey.budgetResetAt).toBeInstanceOf(Date);
      expect(result.virtualKey.budgetResetAt!.getTime()).toBeGreaterThan(Date.now());
    }
    expect(setUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        spentUsd: "0",
        alert80SentAt: null,
        alert100SentAt: null,
      })
    );
  });

  it("blocks request when lifetime budget is exceeded", async () => {
    const limit = vi.fn().mockResolvedValue([
      {
        id: "vk-life-1",
        projectId: "proj-1",
        providerKeyId: "pk-1",
        name: "Lifetime Cap Key",
        keyHash: "hashed-key",
        keyPrefix: "sk-obs-l",
        encryptedKey: null,
        isActive: true,
        logPrompts: true,
        budgetLimitUsd: "5.000000",
        spentUsd: "5.100000",
        budgetPeriod: "lifetime",
        budgetResetAt: null,
        rateLimitRpm: null,
        allowedModels: null,
        expiresAt: null,
        alert80SentAt: null,
        alert100SentAt: null,
        cacheTtlSeconds: null,
        createdAt: new Date(),
      },
    ]);
    const whereSelect = vi.fn().mockReturnValue({ limit });
    const fromSelect = vi.fn().mockReturnValue({ where: whereSelect });
    mockDbSelect.mockReturnValue({ from: fromSelect });

    const headers = new Headers({ Authorization: "Bearer sk-obs-test" });
    const result = await authenticateVirtualKey(headers);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(429);
    }
    expect(mockDbUpdate).not.toHaveBeenCalled();
  });
});
