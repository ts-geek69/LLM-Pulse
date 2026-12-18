import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const {
  mockIsAdminAuthenticated,
  mockGenerateVirtualKey,
  mockEncryptSecret,
  mockDbSelect,
  mockDbInsert,
  mockDbUpdate,
  mockDbDelete,
  mockFetch,
} = vi.hoisted(() => ({
  mockIsAdminAuthenticated: vi.fn(),
  mockGenerateVirtualKey: vi.fn(),
  mockEncryptSecret: vi.fn(),
  mockDbSelect: vi.fn(),
  mockDbInsert: vi.fn(),
  mockDbUpdate: vi.fn(),
  mockDbDelete: vi.fn(),
  mockFetch: vi.fn(),
}));

vi.mock("node:dns/promises", () => ({
  lookup: vi.fn().mockResolvedValue([{ address: "93.184.216.34", family: 4 }]),
}));

vi.mock("@/lib/auth", () => ({
  isAdminAuthenticated: mockIsAdminAuthenticated,
  isSameOriginMutation: () => true,
}));

vi.mock("@/lib/crypto", () => ({
  generateVirtualKey: mockGenerateVirtualKey,
  encryptSecret: mockEncryptSecret,
  decryptSecret: vi.fn(),
  maskProviderKey: vi.fn(),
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
  alertWebhooks: {
    id: "id",
    name: "name",
    url: "url",
    events: "events",
    isActive: "isActive",
    lastTriggeredAt: "lastTriggeredAt",
    createdAt: "createdAt",
  },
  virtualKeys: {
    id: "id",
    projectId: "projectId",
    providerKeyId: "providerKeyId",
    name: "name",
    keyHash: "keyHash",
    keyPrefix: "keyPrefix",
    encryptedKey: "encryptedKey",
    isActive: "isActive",
    logPrompts: "logPrompts",
    budgetLimitUsd: "budgetLimitUsd",
    spentUsd: "spentUsd",
    rateLimitRpm: "rateLimitRpm",
    allowedModels: "allowedModels",
    expiresAt: "expiresAt",
    alert80SentAt: "alert80SentAt",
    alert100SentAt: "alert100SentAt",
    createdAt: "createdAt",
  },
  providerKeys: { id: "id", label: "label", provider: "provider" },
  projects: { id: "id", name: "name" },
}));

vi.stubGlobal("fetch", mockFetch);

import { GET as webhooksGet, POST as webhooksPost } from "../app/api/admin/webhooks/route";
import { PATCH as virtualKeysPatch } from "../app/api/admin/virtual-keys/route";
import { dispatchAlertEvent } from "../lib/alerts";

function chainSelect(rows: unknown[]) {
  const limit = vi.fn().mockResolvedValue(rows);
  const orderBy = vi.fn().mockResolvedValue(rows);
  const where = vi.fn().mockReturnValue({ limit, orderBy });
  const from = vi.fn().mockReturnValue({ where, orderBy, limit });
  mockDbSelect.mockReturnValue({ from });
}

describe("Webhooks API & Virtual Key Edit/Rotate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsAdminAuthenticated.mockResolvedValue(true);
    mockFetch.mockResolvedValue(new Response("ok", { status: 200 }));
  });

  it("returns 401 on GET /api/admin/webhooks when unauthenticated", async () => {
    mockIsAdminAuthenticated.mockResolvedValue(false);
    const res = await webhooksGet();
    expect(res.status).toBe(401);
  });

  it("rejects private/loopback webhook URLs to prevent SSRF", async () => {
    const req = new NextRequest("http://localhost:3000/api/admin/webhooks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Local Hook",
        url: "http://127.0.0.1:8080/hook",
        events: ["budget_80"],
      }),
    });
    const res = await webhooksPost(req);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toMatch(/disallowed/i);
  });

  it("rejects cloud metadata IP webhook URLs", async () => {
    const req = new NextRequest("http://localhost:3000/api/admin/webhooks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Metadata Hook",
        url: "http://169.254.169.254/latest/meta-data",
        events: ["upstream_error"],
      }),
    });
    const res = await webhooksPost(req);
    expect(res.status).toBe(400);
  });

  it("creates a valid HTTPS webhook", async () => {
    const createdRow = {
      id: "wh-1",
      name: "Slack Alerts",
      url: "https://hooks.slack.com/services/T00/B00/XXX",
      events: ["budget_80", "budget_100"],
      isActive: true,
      lastTriggeredAt: null,
      createdAt: new Date(),
    };
    const returning = vi.fn().mockResolvedValue([createdRow]);
    const values = vi.fn().mockReturnValue({ returning });
    mockDbInsert.mockReturnValue({ values });

    const req = new NextRequest("http://localhost:3000/api/admin/webhooks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Slack Alerts",
        url: "https://hooks.slack.com/services/T00/B00/XXX",
        events: ["budget_80", "budget_100"],
      }),
    });

    const res = await webhooksPost(req);
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.webhook.id).toBe("wh-1");
  });

  it("sends a test notification for an existing webhook", async () => {
    chainSelect([
      {
        id: "wh-1",
        name: "Discord Alerts",
        url: "https://discord.com/api/webhooks/123/abc",
        events: ["budget_80"],
        isActive: true,
      },
    ]);
    const whereUpdate = vi.fn().mockResolvedValue([]);
    const setUpdate = vi.fn().mockReturnValue({ where: whereUpdate });
    mockDbUpdate.mockReturnValue({ set: setUpdate });

    const req = new NextRequest("http://localhost:3000/api/admin/webhooks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "test", id: "wh-1" }),
    });

    const res = await webhooksPost(req);
    expect(res.status).toBe(200);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch.mock.calls[0][0]).toBe("https://discord.com/api/webhooks/123/abc");
  });

  it("rotates a virtual key secret in place and returns the new rawKey", async () => {
    mockGenerateVirtualKey.mockReturnValue({
      rawKey: "sk-obs-newsecret999",
      keyHash: "new-hash",
      keyPrefix: "sk-obs-new",
    });
    mockEncryptSecret.mockReturnValue("enc-new-secret");

    const returning = vi.fn().mockResolvedValue([{ id: "vk-1" }]);
    const where = vi.fn().mockReturnValue({ returning });
    const set = vi.fn().mockReturnValue({ where });
    mockDbUpdate.mockReturnValue({ set });

    const req = new NextRequest("http://localhost:3000/api/admin/virtual-keys", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "vk-1", action: "rotate" }),
    });

    const res = await virtualKeysPatch(req);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data).toEqual({
      ok: true,
      rawKey: "sk-obs-newsecret999",
      keyPrefix: "sk-obs-new",
    });
    expect(set).toHaveBeenCalledWith({
      keyHash: "new-hash",
      keyPrefix: "sk-obs-new",
      encryptedKey: "enc-new-secret",
    });
  });

  it("updates virtual key name via PATCH", async () => {
    const where = vi.fn().mockResolvedValue([]);
    const set = vi.fn().mockReturnValue({ where });
    mockDbUpdate.mockReturnValue({ set });

    const req = new NextRequest("http://localhost:3000/api/admin/virtual-keys", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "vk-1", name: "Production Support Bot" }),
    });

    const res = await virtualKeysPatch(req);
    expect(res.status).toBe(200);
    expect(set).toHaveBeenCalledWith({ name: "Production Support Bot" });
  });

  it("dispatchAlertEvent delivers only to active webhooks subscribed to the event", async () => {
    const whereSelect = vi.fn().mockResolvedValue([
      {
        id: "wh-a",
        name: "Active Subscribed",
        url: "https://hooks.slack.com/services/A",
        events: ["budget_80", "budget_100"],
        isActive: true,
      },
      {
        id: "wh-b",
        name: "Different Event",
        url: "https://hooks.slack.com/services/B",
        events: ["upstream_error"],
        isActive: true,
      },
    ]);
    const fromSelect = vi.fn().mockReturnValue({ where: whereSelect });
    mockDbSelect.mockReturnValue({ from: fromSelect });

    const whereUpdate = vi.fn().mockResolvedValue([]);
    const setUpdate = vi.fn().mockReturnValue({ where: whereUpdate });
    mockDbUpdate.mockReturnValue({ set: setUpdate });

    await dispatchAlertEvent("budget_80", "80% Cap", "Key reached 80%");

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch.mock.calls[0][0]).toBe("https://hooks.slack.com/services/A");
  });
});
