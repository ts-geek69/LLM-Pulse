import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const { mockIsAdminAuthenticated, mockDbSelect, mockDbInsert, mockDbUpdate, mockDbDelete } =
  vi.hoisted(() => ({
    mockIsAdminAuthenticated: vi.fn(),
    mockDbSelect: vi.fn(),
    mockDbInsert: vi.fn(),
    mockDbUpdate: vi.fn(),
    mockDbDelete: vi.fn(),
  }));

vi.mock("@/lib/auth", () => ({
  isAdminAuthenticated: mockIsAdminAuthenticated,
  isSameOriginMutation: () => true,
}));

vi.mock("@/lib/crypto", () => ({
  encryptSecret: vi.fn(),
  decryptSecret: vi.fn(),
  maskProviderKey: vi.fn(),
  generateVirtualKey: vi.fn(),
}));

vi.mock("@/lib/providers/registry", () => ({
  SUPPORTED_PROVIDERS: ["openai", "anthropic"],
}));

vi.mock("@/db", () => ({
  db: {
    select: mockDbSelect,
    insert: mockDbInsert,
    update: mockDbUpdate,
    delete: mockDbDelete,
  },
}));

vi.mock("@/db/schema", () => ({
  projects: {},
  requestLogs: {},
  modelPricing: {},
  providerKeys: {},
  virtualKeys: {},
}));

import { GET as analyticsGet } from "../app/api/admin/analytics/route";
import { GET as logsGet } from "../app/api/admin/logs/route";
import {
  GET as pricingGet,
  POST as pricingPost,
  DELETE as pricingDelete,
} from "../app/api/admin/pricing/route";
import {
  GET as projectsGet,
  POST as projectsPost,
  PATCH as projectsPatch,
  DELETE as projectsDelete,
} from "../app/api/admin/projects/route";
import { GET as projectByIdGet } from "../app/api/admin/projects/[id]/route";
import {
  GET as providerKeysGet,
  POST as providerKeysPost,
  PATCH as providerKeysPatch,
  DELETE as providerKeysDelete,
} from "../app/api/admin/provider-keys/route";
import {
  GET as virtualKeysGet,
  POST as virtualKeysPost,
  PATCH as virtualKeysPatch,
  DELETE as virtualKeysDelete,
} from "../app/api/admin/virtual-keys/route";

function req(path: string, method = "GET", body?: unknown) {
  return new NextRequest(`http://localhost:3000${path}`, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
}

describe("admin route auth guards", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsAdminAuthenticated.mockResolvedValue(false);
  });

  const cases: Array<{ name: string; invoke: () => Promise<Response> }> = [
    { name: "GET /api/admin/analytics", invoke: () => analyticsGet(req("/api/admin/analytics")) },
    { name: "GET /api/admin/logs", invoke: () => logsGet(req("/api/admin/logs")) },
    { name: "GET /api/admin/pricing", invoke: () => pricingGet() },
    {
      name: "POST /api/admin/pricing",
      invoke: () => pricingPost(req("/api/admin/pricing", "POST", { provider: "openai", model: "gpt-4o" })),
    },
    {
      name: "DELETE /api/admin/pricing",
      invoke: () => pricingDelete(req("/api/admin/pricing?id=1", "DELETE")),
    },
    { name: "GET /api/admin/projects", invoke: () => projectsGet() },
    {
      name: "POST /api/admin/projects",
      invoke: () => projectsPost(req("/api/admin/projects", "POST", { name: "Test" })),
    },
    {
      name: "PATCH /api/admin/projects",
      invoke: () => projectsPatch(req("/api/admin/projects", "PATCH", { id: "1", name: "Test" })),
    },
    {
      name: "DELETE /api/admin/projects",
      invoke: () => projectsDelete(req("/api/admin/projects?id=1", "DELETE")),
    },
    {
      name: "GET /api/admin/projects/[id]",
      invoke: () =>
        projectByIdGet(req("/api/admin/projects/proj-1"), {
          params: Promise.resolve({ id: "proj-1" }),
        }),
    },
    { name: "GET /api/admin/provider-keys", invoke: () => providerKeysGet() },
    {
      name: "POST /api/admin/provider-keys",
      invoke: () =>
        providerKeysPost(
          req("/api/admin/provider-keys", "POST", {
            provider: "openai",
            label: "main",
            apiKey: "sk-123",
          })
        ),
    },
    {
      name: "PATCH /api/admin/provider-keys",
      invoke: () =>
        providerKeysPatch(req("/api/admin/provider-keys", "PATCH", { id: "1", isActive: false })),
    },
    {
      name: "DELETE /api/admin/provider-keys",
      invoke: () => providerKeysDelete(req("/api/admin/provider-keys?id=1", "DELETE")),
    },
    {
      name: "GET /api/admin/virtual-keys",
      invoke: () => virtualKeysGet(req("/api/admin/virtual-keys")),
    },
    {
      name: "POST /api/admin/virtual-keys",
      invoke: () =>
        virtualKeysPost(
          req("/api/admin/virtual-keys", "POST", { projectId: "p1", name: "k1" })
        ),
    },
    {
      name: "PATCH /api/admin/virtual-keys",
      invoke: () =>
        virtualKeysPatch(req("/api/admin/virtual-keys", "PATCH", { id: "1", isActive: false })),
    },
    {
      name: "DELETE /api/admin/virtual-keys",
      invoke: () => virtualKeysDelete(req("/api/admin/virtual-keys?id=1", "DELETE")),
    },
  ];

  it.each(cases)("$name returns 401 Unauthorized without touching DB", async ({ invoke }) => {
    const res = await invoke();
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "Unauthorized" });
    expect(mockIsAdminAuthenticated).toHaveBeenCalledTimes(1);
    expect(mockDbSelect).not.toHaveBeenCalled();
    expect(mockDbInsert).not.toHaveBeenCalled();
    expect(mockDbUpdate).not.toHaveBeenCalled();
    expect(mockDbDelete).not.toHaveBeenCalled();
  });
});
