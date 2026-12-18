import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockExecute, mockSelectDistinct, mockSelect } = vi.hoisted(() => ({
  mockExecute: vi.fn(),
  mockSelectDistinct: vi.fn(),
  mockSelect: vi.fn(),
}));

vi.mock("@/db", () => ({
  db: {
    execute: mockExecute,
    selectDistinct: mockSelectDistinct,
    select: mockSelect,
  },
}));

import { GET as getStatus } from "../app/api/status/route";

describe("GET /api/status", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns operational status with provider availability and 24h metrics", async () => {
    mockExecute.mockResolvedValueOnce([]);
    mockSelectDistinct.mockReturnValueOnce({
      from: () => ({
        where: () => Promise.resolve([{ provider: "openai" }]),
      }),
    });
    mockSelect.mockReturnValueOnce({
      from: () => ({
        where: () =>
          Promise.resolve([{ totalRequests: 100, errorCount: 2, avgLatencyMs: 320 }]),
      }),
    });

    const res = await getStatus();
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      status: string;
      database: string;
      providers: Record<string, boolean>;
      last24h: {
        totalRequests: number;
        errorCount: number;
        successRatePct: number;
        avgLatencyMs: number;
      };
    };

    expect(json.status).toBe("operational");
    expect(json.database).toBe("connected");
    expect(json.providers).toEqual({ openai: true, anthropic: false });
    expect(json.last24h).toEqual({
      totalRequests: 100,
      errorCount: 2,
      successRatePct: 98,
      avgLatencyMs: 320,
    });
  });

  it("returns degraded status when 24h error rate is >= 25%", async () => {
    mockExecute.mockResolvedValueOnce([]);
    mockSelectDistinct.mockReturnValueOnce({
      from: () => ({
        where: () => Promise.resolve([]),
      }),
    });
    mockSelect.mockReturnValueOnce({
      from: () => ({
        where: () =>
          Promise.resolve([{ totalRequests: 20, errorCount: 6, avgLatencyMs: 500 }]),
      }),
    });

    const res = await getStatus();
    expect(res.status).toBe(200);
    const json = (await res.json()) as { status: string };
    expect(json.status).toBe("degraded");
  });

  it("returns 500 down status without leaking raw DB errors when DB fails", async () => {
    mockExecute.mockRejectedValueOnce(new Error("password authentication failed for postgres"));

    const res = await getStatus();
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).not.toContain("password authentication failed");
    const json = JSON.parse(text) as { status: string; database: string };
    expect(json.status).toBe("down");
    expect(json.database).toBe("disconnected");
  });
});
