"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  Code2,
  Copy,
  Eye,
  EyeOff,
  FolderPlus,
  KeyRound,
  Pencil,
  Plus,
  RotateCw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface ProjectRow {
  id: string;
  name: string;
}

interface VirtualKeyRow {
  id: string;
  projectId: string;
  projectName: string | null;
  providerKeyId?: string | null;
  providerKeyLabel?: string | null;
  providerKeyProvider?: string | null;
  name: string;
  keyPrefix: string;
  hasEncryptedKey: boolean;
  isActive: boolean;
  logPrompts: boolean;
  budgetLimitUsd: string | null;
  spentUsd: string;
  budgetPeriod?: string;
  budgetResetAt?: string | null;
  rateLimitRpm?: number | null;
  allowedModels?: string[] | null;
  expiresAt?: string | null;
  cacheTtlSeconds?: number | null;
}

interface ProviderKeyRow {
  id: string;
  provider: string;
  label: string;
  keyHint: string;
  baseUrl: string | null;
  isActive: boolean;
}

function formatUsd(val: string | number) {
  const num = Number(val);
  if (!Number.isFinite(num)) return "$0.0000";
  if (num > 0 && num < 0.01) return `$${num.toFixed(6)}`;
  return `$${num.toFixed(4)}`;
}

export function ApiKeysPanel() {
  const router = useRouter();
  const [origin, setOrigin] = useState("http://localhost:3000");
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [virtualKeys, setVirtualKeys] = useState<VirtualKeyRow[]>([]);
  const [providerKeys, setProviderKeys] = useState<ProviderKeyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [revealedKeys, setRevealedKeys] = useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [snippetKey, setSnippetKey] = useState<string | null>(null);
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  const [showProviderModal, setShowProviderModal] = useState(false);
  const [showVirtualModal, setShowVirtualModal] = useState(false);
  const [showProjectModal, setShowProjectModal] = useState(false);

  const [pkProvider, setPkProvider] = useState("openai");
  const [pkLabel, setPkLabel] = useState("");
  const [pkApiKey, setPkApiKey] = useState("");
  const [pkBaseUrl, setPkBaseUrl] = useState("");

  const [newProjectName, setNewProjectName] = useState("");
  const [newProjectDesc, setNewProjectDesc] = useState("");

  const [vkProjectId, setVkProjectId] = useState("");
  const [vkProviderKeyId, setVkProviderKeyId] = useState("");
  const [vkName, setVkName] = useState("");
  const [vkBudget, setVkBudget] = useState("");
  const [vkBudgetPeriod, setVkBudgetPeriod] = useState("lifetime");
  const [vkRpm, setVkRpm] = useState("");
  const [vkAllowedModels, setVkAllowedModels] = useState("");
  const [vkExpiresAt, setVkExpiresAt] = useState("");
  const [vkCacheTtl, setVkCacheTtl] = useState("0");
  const [vkLogPrompts, setVkLogPrompts] = useState(true);

  const [editingVk, setEditingVk] = useState<VirtualKeyRow | null>(null);
  const [editVkName, setEditVkName] = useState("");
  const [editVkProviderKeyId, setEditVkProviderKeyId] = useState("");
  const [editVkBudget, setEditVkBudget] = useState("");
  const [editVkBudgetPeriod, setEditVkBudgetPeriod] = useState("lifetime");
  const [editVkRpm, setEditVkRpm] = useState("");
  const [editVkAllowedModels, setEditVkAllowedModels] = useState("");
  const [editVkExpiresAt, setEditVkExpiresAt] = useState("");
  const [editVkCacheTtl, setEditVkCacheTtl] = useState("0");
  const [editVkLogPrompts, setEditVkLogPrompts] = useState(true);

  const [rotatingVk, setRotatingVk] = useState<VirtualKeyRow | null>(null);
  const [rotatingSubmitting, setRotatingSubmitting] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setOrigin(window.location.origin);
    }
  }, []);

  function openEditVkModal(vk: VirtualKeyRow) {
    setFormError("");
    setEditingVk(vk);
    setEditVkName(vk.name);
    setEditVkProviderKeyId(
      vk.providerKeyId ?? providerKeys.find((pk) => pk.isActive)?.id ?? ""
    );
    setEditVkBudget(vk.budgetLimitUsd ? String(Number(vk.budgetLimitUsd)) : "");
    setEditVkBudgetPeriod(vk.budgetPeriod ?? "lifetime");
    setEditVkRpm(vk.rateLimitRpm ? String(vk.rateLimitRpm) : "");
    setEditVkAllowedModels(vk.allowedModels?.join(", ") ?? "");
    setEditVkExpiresAt(
      vk.expiresAt ? new Date(vk.expiresAt).toISOString().slice(0, 16) : ""
    );
    setEditVkCacheTtl(vk.cacheTtlSeconds ? String(vk.cacheTtlSeconds) : "0");
    setEditVkLogPrompts(vk.logPrompts);
  }

  async function handleUpdateVirtualKey(e: React.FormEvent) {
    e.preventDefault();
    if (!editingVk) return;
    if (!editVkName.trim()) {
      setFormError("Virtual key name is required.");
      return;
    }
    if (!editVkProviderKeyId) {
      setFormError("Select a Provider Vault Key.");
      return;
    }
    if (
      editVkBudget &&
      (Number.isNaN(Number(editVkBudget)) || Number(editVkBudget) < 0)
    ) {
      setFormError("Budget cap must be a non-negative number.");
      return;
    }
    if (
      editVkRpm &&
      (!Number.isInteger(Number(editVkRpm)) || Number(editVkRpm) <= 0)
    ) {
      setFormError("Rate limit (RPM) must be a positive whole number.");
      return;
    }

    setSubmitting(true);
    setFormError("");
    try {
      const res = await fetch("/api/admin/virtual-keys", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editingVk.id,
          name: editVkName.trim(),
          providerKeyId: editVkProviderKeyId,
          logPrompts: editVkLogPrompts,
          budgetLimitUsd: editVkBudget || null,
          budgetPeriod: editVkBudgetPeriod,
          rateLimitRpm: editVkRpm ? Number(editVkRpm) : null,
          allowedModels: editVkAllowedModels.trim() || null,
          expiresAt: editVkExpiresAt ? new Date(editVkExpiresAt).toISOString() : null,
          cacheTtlSeconds: Number(editVkCacheTtl) > 0 ? Number(editVkCacheTtl) : null,
        }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        setFormError(errData.error ?? "Failed to update virtual key.");
        return;
      }
      setEditingVk(null);
      await loadData();
    } catch {
      setFormError("Network error while updating virtual key.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRotateVirtualKey() {
    if (!rotatingVk) return;
    setRotatingSubmitting(true);
    setError("");
    try {
      const res = await fetch("/api/admin/virtual-keys", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: rotatingVk.id, action: "rotate" }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        rawKey?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "Failed to rotate virtual key.");
        return;
      }
      if (data.rawKey) {
        setRevealedKeys((prev) => ({ ...prev, [rotatingVk.id]: data.rawKey! }));
      }
      setRotatingVk(null);
      await loadData();
    } catch {
      setError("Network error while rotating virtual key.");
    } finally {
      setRotatingSubmitting(false);
    }
  }

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [pRes, vkRes, pkRes] = await Promise.all([
        fetch("/api/admin/projects"),
        fetch("/api/admin/virtual-keys"),
        fetch("/api/admin/provider-keys"),
      ]);

      if (pRes.status === 401) {
        router.push("/login");
        return;
      }

      if (!pRes.ok || !vkRes.ok || !pkRes.ok) {
        setError("Failed to load keys or projects.");
        return;
      }

      const pData = (await pRes.json()) as { projects: ProjectRow[] };
      setProjects(pData.projects);
      setVkProjectId((prev) => prev || pData.projects[0]?.id || "");
      setVirtualKeys(((await vkRes.json()) as { virtualKeys: VirtualKeyRow[] }).virtualKeys);
      const pkList = ((await pkRes.json()) as { providerKeys: ProviderKeyRow[] }).providerKeys;
      setProviderKeys(pkList);
      const firstActivePk = pkList.find((pk) => pk.isActive)?.id ?? "";
      setVkProviderKeyId((prev) => prev || firstActivePk);
    } catch {
      setError("Network error while loading API keys.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function revealKey(id: string): Promise<string | null> {
    if (revealedKeys[id]) return revealedKeys[id];
    try {
      const res = await fetch(`/api/admin/virtual-keys?revealId=${id}`);
      if (!res.ok) {
        setError("Could not reveal virtual key.");
        return null;
      }
      const data = (await res.json()) as { rawKey?: string };
      if (data.rawKey) {
        setRevealedKeys((prev) => ({ ...prev, [id]: data.rawKey! }));
        return data.rawKey;
      }
    } catch {
      setError("Network error while revealing key.");
    }
    return null;
  }

  async function handleCopyVirtualKey(id: string) {
    const raw = await revealKey(id);
    if (!raw) return;
    await navigator.clipboard.writeText(raw);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  }

  async function handleOpenSnippet(id: string) {
    const raw = await revealKey(id);
    setSnippetKey(raw ?? "sk-obs-YOUR_VIRTUAL_KEY");
  }

  async function handleAddProviderKey(e: React.FormEvent) {
    e.preventDefault();
    if (!pkLabel.trim() || !pkApiKey.trim()) {
      setFormError("Label and API key are required.");
      return;
    }
    setSubmitting(true);
    setFormError("");
    try {
      const res = await fetch("/api/admin/provider-keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: pkProvider,
          label: pkLabel.trim(),
          apiKey: pkApiKey.trim(),
          baseUrl: pkBaseUrl.trim() || null,
        }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        setFormError(errData.error ?? "Failed to save provider key.");
        return;
      }
      setPkLabel("");
      setPkApiKey("");
      setPkBaseUrl("");
      setShowProviderModal(false);
      await loadData();
    } catch {
      setFormError("Network error while saving provider key.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateProject(e: React.FormEvent) {
    e.preventDefault();
    if (!newProjectName.trim()) {
      setFormError("Project name is required.");
      return;
    }
    setSubmitting(true);
    setFormError("");
    try {
      const res = await fetch("/api/admin/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newProjectName.trim(),
          description: newProjectDesc.trim(),
        }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        setFormError(errData.error ?? "Failed to create project.");
        return;
      }
      const data = (await res.json()) as { project?: ProjectRow };
      if (data.project) setVkProjectId(data.project.id);
      setNewProjectName("");
      setNewProjectDesc("");
      setShowProjectModal(false);
      await loadData();
    } catch {
      setFormError("Network error while creating project.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateVirtualKey(e: React.FormEvent) {
    e.preventDefault();
    const targetProject = vkProjectId || projects[0]?.id;
    const activeProviders = providerKeys.filter((pk) => pk.isActive);
    const targetProviderKeyId = vkProviderKeyId || activeProviders[0]?.id;
    if (!targetProject) {
      setFormError("Please create a project first.");
      return;
    }
    if (!targetProviderKeyId) {
      setFormError("Please add an active Provider Vault Key first.");
      return;
    }
    if (!vkName.trim()) {
      setFormError("Key name is required.");
      return;
    }
    if (vkBudget && (Number.isNaN(Number(vkBudget)) || Number(vkBudget) < 0)) {
      setFormError("Budget cap must be a non-negative number.");
      return;
    }
    if (vkRpm && (!Number.isInteger(Number(vkRpm)) || Number(vkRpm) <= 0)) {
      setFormError("Rate limit (RPM) must be a positive whole number.");
      return;
    }
    setSubmitting(true);
    setFormError("");
    try {
      const res = await fetch("/api/admin/virtual-keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: targetProject,
          providerKeyId: targetProviderKeyId,
          name: vkName.trim(),
          logPrompts: vkLogPrompts,
          budgetLimitUsd: vkBudget || null,
          budgetPeriod: vkBudgetPeriod,
          rateLimitRpm: vkRpm ? Number(vkRpm) : null,
          allowedModels: vkAllowedModels.trim() || null,
          expiresAt: vkExpiresAt ? new Date(vkExpiresAt).toISOString() : null,
          cacheTtlSeconds: Number(vkCacheTtl) > 0 ? Number(vkCacheTtl) : null,
        }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        setFormError(errData.error ?? "Failed to create virtual key.");
        return;
      }
      const data = (await res.json()) as { virtualKey?: { id: string }; rawKey?: string };
      if (data.virtualKey?.id && data.rawKey) {
        setRevealedKeys((prev) => ({ ...prev, [data.virtualKey!.id]: data.rawKey! }));
      }
      setVkName("");
      setVkProviderKeyId("");
      setVkBudget("");
      setVkBudgetPeriod("lifetime");
      setVkRpm("");
      setVkAllowedModels("");
      setVkExpiresAt("");
      setVkCacheTtl("0");
      setShowVirtualModal(false);
      await loadData();
    } catch {
      setFormError("Network error while creating virtual key.");
    } finally {
      setSubmitting(false);
    }
  }

  async function toggleVirtualKey(id: string, field: "isActive" | "logPrompts", value: boolean) {
    setError("");
    try {
      const res = await fetch("/api/admin/virtual-keys", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, [field]: value }),
      });
      if (!res.ok) {
        setError("Failed to update virtual key.");
        return;
      }
      await loadData();
    } catch {
      setError("Network error while updating virtual key.");
    }
  }

  async function deleteVirtualKey(id: string) {
    setError("");
    try {
      const res = await fetch(`/api/admin/virtual-keys?id=${id}`, { method: "DELETE" });
      if (!res.ok) {
        setError("Failed to delete virtual key.");
        return;
      }
      await loadData();
    } catch {
      setError("Network error while deleting virtual key.");
    }
  }

  async function toggleProviderKey(id: string, isActive: boolean) {
    setError("");
    try {
      const res = await fetch("/api/admin/provider-keys", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, isActive }),
      });
      if (!res.ok) {
        setError("Failed to update provider key.");
        return;
      }
      await loadData();
    } catch {
      setError("Network error while updating provider key.");
    }
  }

  async function deleteProviderKey(id: string) {
    setError("");
    try {
      const res = await fetch(`/api/admin/provider-keys?id=${id}`, { method: "DELETE" });
      if (!res.ok) {
        setError("Failed to delete provider key.");
        return;
      }
      await loadData();
    } catch {
      setError("Network error while deleting provider key.");
    }
  }

  return (
    <div className="space-y-6">
      {error && (
        <Alert variant="destructive" className="flex items-center justify-between gap-2">
          <span>{error}</span>
          <Button variant="outline" size="sm" onClick={loadData}>
            Retry
          </Button>
        </Alert>
      )}

      {/* Step 1: Provider Vault */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div>
              <CardTitle>Step 1: Provider Vault (Upstream LLM Keys)</CardTitle>
              <CardDescription>
                Paste your real OpenAI or Anthropic API key. Encrypted with AES-256-GCM at rest.
              </CardDescription>
            </div>
          </div>
          <Button
            onClick={() => {
              setFormError("");
              setShowProviderModal(true);
            }}
            className="w-full sm:w-auto"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Provider Key
          </Button>
        </CardHeader>

        <CardContent>
          <Table className="min-w-[600px]">
            <TableHeader>
              <TableRow>
                <TableHead>Provider</TableHead>
                <TableHead>Label</TableHead>
                <TableHead>Key Hint</TableHead>
                <TableHead>Base URL</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {providerKeys.map((pk) => (
                <TableRow key={pk.id}>
                  <TableCell>
                    <Badge className="uppercase text-[10px]">{pk.provider}</Badge>
                  </TableCell>
                  <TableCell className="font-medium">{pk.label}</TableCell>
                  <TableCell className="font-mono text-muted-foreground">{pk.keyHint}</TableCell>
                  <TableCell className="text-muted-foreground">{pk.baseUrl ?? "Default"}</TableCell>
                  <TableCell>
                    <button
                      type="button"
                      onClick={() => toggleProviderKey(pk.id, !pk.isActive)}
                      className="cursor-pointer"
                    >
                      <Badge variant={pk.isActive ? "success" : "secondary"}>
                        {pk.isActive ? "Active" : "Disabled"}
                      </Badge>
                    </button>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Delete provider key ${pk.label}`}
                      onClick={() => deleteProviderKey(pk.id)}
                      className="hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
              {loading && providerKeys.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="py-6 text-center text-muted-foreground">
                    Loading provider keys...
                  </TableCell>
                </TableRow>
              )}
              {!loading && providerKeys.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="py-6 text-center text-muted-foreground">
                    No provider keys stored yet. Click &ldquo;Add Provider Key&rdquo; above.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Step 2: Virtual Keys */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <CardTitle>Step 2: Virtual Keys (For Chatbots &amp; Apps)</CardTitle>
              <CardDescription>
                Use these <code className="rounded bg-muted px-1 py-0.5">sk-obs-...</code> keys in
                your apps. Reveal and copy them anytime.
              </CardDescription>
            </div>
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <Button
              variant="outline"
              onClick={() => {
                setFormError("");
                setShowProjectModal(true);
              }}
            >
              <FolderPlus className="h-3.5 w-3.5" />
              New Project
            </Button>
            <Button
              onClick={() => {
                setFormError("");
                if (!vkProjectId && projects[0]) setVkProjectId(projects[0].id);
                const firstActivePk = providerKeys.find((pk) => pk.isActive)?.id ?? "";
                if (!vkProviderKeyId && firstActivePk) setVkProviderKeyId(firstActivePk);
                setShowVirtualModal(true);
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              Issue Virtual Key
            </Button>
          </div>
        </CardHeader>

        <CardContent>
          <Table className="min-w-[760px]">
            <TableHeader>
              <TableRow>
                <TableHead>Name / Project / Vault</TableHead>
                <TableHead>Virtual Key</TableHead>
                <TableHead>Spend / Guardrails</TableHead>
                <TableHead>Logging</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {virtualKeys.map((vk) => {
                const revealed = revealedKeys[vk.id];
                const budgetNum = vk.budgetLimitUsd ? Number(vk.budgetLimitUsd) : null;
                const spentNum = Number(vk.spentUsd);
                const pct =
                  budgetNum && budgetNum > 0 ? Math.min((spentNum / budgetNum) * 100, 100) : 0;

                return (
                  <TableRow key={vk.id}>
                    <TableCell className="max-w-[240px]">
                      <div className="truncate font-medium" title={vk.name}>
                        {vk.name}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
                        <span className="truncate">{vk.projectName ?? "-"}</span>
                        {vk.providerKeyLabel ? (
                          <Badge variant="secondary" className="text-[10px] font-normal">
                            {(vk.providerKeyProvider ?? "").toUpperCase()}: {vk.providerKeyLabel}
                          </Badge>
                        ) : (
                          <span>• Unassigned</span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1.5 whitespace-nowrap">
                        <code
                          title={revealed ?? vk.keyPrefix}
                          className="max-w-[190px] truncate rounded-md border border-border bg-muted/50 px-2 py-1 font-mono text-[11px]"
                        >
                          {revealed ?? vk.keyPrefix}
                        </code>
                        {vk.hasEncryptedKey && (
                          <>
                            <Button
                              variant="outline"
                              size="icon"
                              aria-label={revealed ? `Hide ${vk.name}` : `Reveal ${vk.name}`}
                              onClick={() => {
                                if (revealed) {
                                  setRevealedKeys((prev) => {
                                    const copy = { ...prev };
                                    delete copy[vk.id];
                                    return copy;
                                  });
                                } else {
                                  revealKey(vk.id);
                                }
                              }}
                            >
                              {revealed ? (
                                <EyeOff className="h-3.5 w-3.5" />
                              ) : (
                                <Eye className="h-3.5 w-3.5" />
                              )}
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleCopyVirtualKey(vk.id)}
                            >
                              {copiedId === vk.id ? (
                                <>
                                  <Check className="h-3 w-3 text-emerald-600" /> Copied
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3 w-3" /> Copy
                                </>
                              )}
                            </Button>
                          </>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap font-mono">
                      <div className="font-medium">
                        {formatUsd(vk.spentUsd)}
                        {vk.budgetLimitUsd
                          ? ` / ${formatUsd(vk.budgetLimitUsd)}${
                              vk.budgetPeriod === "daily"
                                ? "/day"
                                : vk.budgetPeriod === "monthly"
                                ? "/mo"
                                : ""
                            }`
                          : " / ∞"}
                      </div>
                      <div className="mt-0.5 text-[10px] text-muted-foreground">
                        {vk.rateLimitRpm ? `${vk.rateLimitRpm} RPM` : "Unlimited RPM"}
                        {vk.allowedModels && vk.allowedModels.length > 0
                          ? ` • ${vk.allowedModels.length} model${vk.allowedModels.length > 1 ? "s" : ""}`
                          : " • All models"}
                        {vk.expiresAt
                          ? new Date(vk.expiresAt).getTime() <= Date.now()
                            ? " • Expired"
                            : ` • Exp ${new Date(vk.expiresAt).toLocaleDateString()}`
                          : ""}
                        {vk.cacheTtlSeconds && vk.cacheTtlSeconds > 0
                          ? ` • Cache ${
                              vk.cacheTtlSeconds >= 86400
                                ? `${Math.round(vk.cacheTtlSeconds / 86400)}d`
                                : vk.cacheTtlSeconds >= 3600
                                ? `${Math.round(vk.cacheTtlSeconds / 3600)}h`
                                : `${Math.round(vk.cacheTtlSeconds / 60)}m`
                            }`
                          : ""}
                      </div>
                      {budgetNum !== null && (
                        <Progress
                          value={pct}
                          className="mt-1.5 w-28"
                          indicatorClassName={pct >= 90 ? "bg-destructive" : "bg-primary"}
                        />
                      )}
                    </TableCell>
                    <TableCell>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => toggleVirtualKey(vk.id, "logPrompts", !vk.logPrompts)}
                      >
                        {vk.logPrompts ? "Full Prompts" : "Metadata Only"}
                      </Button>
                    </TableCell>
                    <TableCell>
                      <button
                        type="button"
                        onClick={() => toggleVirtualKey(vk.id, "isActive", !vk.isActive)}
                        className="cursor-pointer"
                      >
                        <Badge variant={vk.isActive ? "success" : "secondary"}>
                          {vk.isActive ? "Active" : "Disabled"}
                        </Badge>
                      </button>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center gap-1">
                        {vk.hasEncryptedKey && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleOpenSnippet(vk.id)}
                          >
                            <Code2 className="h-3 w-3" /> Snippet
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Edit virtual key ${vk.name}`}
                          title="Edit key settings"
                          onClick={() => openEditVkModal(vk)}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Rotate virtual key ${vk.name}`}
                          title="Rotate secret"
                          onClick={() => setRotatingVk(vk)}
                        >
                          <RotateCw className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Delete virtual key ${vk.name}`}
                          onClick={() => deleteVirtualKey(vk.id)}
                          className="hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
              {loading && virtualKeys.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="py-6 text-center text-muted-foreground">
                    Loading virtual keys...
                  </TableCell>
                </TableRow>
              )}
              {!loading && virtualKeys.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="py-6 text-center text-muted-foreground">
                    No virtual keys issued yet. Click &ldquo;Issue Virtual Key&rdquo; above.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Add Provider Key Dialog */}
      <Dialog open={showProviderModal} onOpenChange={setShowProviderModal}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Provider API Key</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleAddProviderKey} className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="pk-provider">Provider</Label>
              <Select value={pkProvider} onValueChange={setPkProvider}>
                <SelectTrigger id="pk-provider">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="openai">OpenAI</SelectItem>
                  <SelectItem value="anthropic">Anthropic</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="pk-label">Label</Label>
              <Input
                id="pk-label"
                placeholder="e.g. Production OpenAI"
                value={pkLabel}
                onChange={(e) => setPkLabel(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pk-api-key">Actual API Key</Label>
              <Input
                id="pk-api-key"
                type="password"
                placeholder="sk-..."
                value={pkApiKey}
                onChange={(e) => setPkApiKey(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pk-base-url">Custom Base URL (Optional)</Label>
              <Input
                id="pk-base-url"
                placeholder="Leave blank for official API"
                value={pkBaseUrl}
                onChange={(e) => setPkBaseUrl(e.target.value)}
              />
            </div>
            {formError && <Alert variant="destructive">{formError}</Alert>}
            <Button type="submit" disabled={submitting} className="w-full">
              {submitting ? "Saving..." : "Encrypt & Save Key"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Create Project Dialog */}
      <Dialog open={showProjectModal} onOpenChange={setShowProjectModal}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Project</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateProject} className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="ak-project-name">Project Name</Label>
              <Input
                id="ak-project-name"
                placeholder="Project name (e.g. Support Chatbot)"
                value={newProjectName}
                onChange={(e) => setNewProjectName(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ak-project-desc">Description (Optional)</Label>
              <Input
                id="ak-project-desc"
                placeholder="Description (optional)"
                value={newProjectDesc}
                onChange={(e) => setNewProjectDesc(e.target.value)}
              />
            </div>
            {formError && <Alert variant="destructive">{formError}</Alert>}
            <Button type="submit" disabled={submitting} className="w-full">
              {submitting ? "Creating..." : "Create Project"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Issue Virtual Key Dialog */}
      <Dialog open={showVirtualModal} onOpenChange={setShowVirtualModal}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Issue Virtual Key</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateVirtualKey} className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="vk-project">Project</Label>
              <Select
                value={vkProjectId || projects[0]?.id || "__none__"}
                onValueChange={(v) => setVkProjectId(v === "__none__" ? "" : v)}
                disabled={projects.length === 0}
              >
                <SelectTrigger id="vk-project">
                  <SelectValue placeholder="Select project" />
                </SelectTrigger>
                <SelectContent>
                  {projects.length === 0 ? (
                    <SelectItem value="__none__">No projects available</SelectItem>
                  ) : (
                    projects.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="vk-provider-key">Provider Vault Key</Label>
              <Select
                value={
                  vkProviderKeyId ||
                  providerKeys.find((pk) => pk.isActive)?.id ||
                  "__none__"
                }
                onValueChange={(v) => setVkProviderKeyId(v === "__none__" ? "" : v)}
                disabled={providerKeys.filter((pk) => pk.isActive).length === 0}
              >
                <SelectTrigger id="vk-provider-key">
                  <SelectValue placeholder="Select a provider vault key" />
                </SelectTrigger>
                <SelectContent>
                  {providerKeys.filter((pk) => pk.isActive).length === 0 ? (
                    <SelectItem value="__none__">No active provider vault keys</SelectItem>
                  ) : (
                    providerKeys
                      .filter((pk) => pk.isActive)
                      .map((pk) => (
                        <SelectItem key={pk.id} value={pk.id}>
                          [{pk.provider.toUpperCase()}] {pk.label} ({pk.keyHint})
                        </SelectItem>
                      ))
                  )}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="vk-name">Key Name</Label>
              <Input
                id="vk-name"
                placeholder="e.g. Prod Web Chatbot"
                value={vkName}
                onChange={(e) => setVkName(e.target.value)}
                required
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="vk-budget">Budget Cap USD (Optional)</Label>
                <Input
                  id="vk-budget"
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="Leave blank for unlimited"
                  value={vkBudget}
                  onChange={(e) => setVkBudget(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Budget Reset Period</Label>
                <Select value={vkBudgetPeriod} onValueChange={setVkBudgetPeriod}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="lifetime">Lifetime (No Reset)</SelectItem>
                    <SelectItem value="daily">Daily (00:00 UTC)</SelectItem>
                    <SelectItem value="monthly">Monthly (1st 00:00 UTC)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="vk-rpm">Rate Limit — Requests / Min (Optional)</Label>
              <Input
                id="vk-rpm"
                type="number"
                step="1"
                min="1"
                placeholder="Leave blank for unlimited RPM"
                value={vkRpm}
                onChange={(e) => setVkRpm(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="vk-models">Allowed Models (Optional, comma-separated)</Label>
              <Input
                id="vk-models"
                placeholder="e.g. gpt-4o-mini, claude-3-5-haiku-20241022"
                value={vkAllowedModels}
                onChange={(e) => setVkAllowedModels(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="vk-expires">Expiration Date (Optional)</Label>
              <Input
                id="vk-expires"
                type="datetime-local"
                value={vkExpiresAt}
                onChange={(e) => setVkExpiresAt(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label>Response Cache TTL</Label>
              <Select value={vkCacheTtl} onValueChange={setVkCacheTtl}>
                <SelectTrigger>
                  <SelectValue placeholder="Off (No caching)" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="0">Off (No caching)</SelectItem>
                  <SelectItem value="300">5 minutes</SelectItem>
                  <SelectItem value="3600">1 hour</SelectItem>
                  <SelectItem value="86400">24 hours</SelectItem>
                  <SelectItem value="604800">7 days</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox
                id="vk-log-prompts"
                checked={vkLogPrompts}
                onCheckedChange={(c) => setVkLogPrompts(c === true)}
              />
              <Label htmlFor="vk-log-prompts">Store full prompt &amp; response text</Label>
            </div>
            {formError && <Alert variant="destructive">{formError}</Alert>}
            <Button
              type="submit"
              disabled={
                submitting ||
                projects.length === 0 ||
                providerKeys.filter((pk) => pk.isActive).length === 0
              }
              className="w-full"
            >
              {submitting ? "Generating..." : "Generate Virtual Key"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Virtual Key Dialog */}
      <Dialog
        open={Boolean(editingVk)}
        onOpenChange={(o) => {
          if (!o) {
            setEditingVk(null);
            setFormError("");
          }
        }}
      >
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit Virtual Key</DialogTitle>
            <DialogDescription>
              Update guardrails, upstream vault key, or logging preferences without changing the key secret.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleUpdateVirtualKey} className="space-y-4">
            {formError && <Alert variant="destructive">{formError}</Alert>}
            <div className="space-y-1.5">
              <Label>Key Name</Label>
              <Input
                value={editVkName}
                onChange={(e) => setEditVkName(e.target.value)}
                placeholder="e.g. Support Chatbot"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label>Provider Vault Key</Label>
              <Select
                value={editVkProviderKeyId}
                onValueChange={setEditVkProviderKeyId}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select a provider vault key" />
                </SelectTrigger>
                <SelectContent>
                  {providerKeys
                    .filter((pk) => pk.isActive)
                    .map((pk) => (
                      <SelectItem key={pk.id} value={pk.id}>
                        [{pk.provider.toUpperCase()}] {pk.label} ({pk.keyHint})
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Budget Cap USD (Optional)</Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="Unlimited"
                  value={editVkBudget}
                  onChange={(e) => setEditVkBudget(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Budget Reset Period</Label>
                <Select value={editVkBudgetPeriod} onValueChange={setEditVkBudgetPeriod}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="lifetime">Lifetime (No Reset)</SelectItem>
                    <SelectItem value="daily">Daily (00:00 UTC)</SelectItem>
                    <SelectItem value="monthly">Monthly (1st 00:00 UTC)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Rate Limit RPM (Optional)</Label>
              <Input
                type="number"
                min="1"
                placeholder="Unlimited"
                value={editVkRpm}
                onChange={(e) => setEditVkRpm(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Allowed Models (Optional, comma-separated)</Label>
              <Input
                placeholder="e.g. gpt-4o-mini, claude-3-5-haiku-20241022"
                value={editVkAllowedModels}
                onChange={(e) => setEditVkAllowedModels(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Expiration Date (Optional)</Label>
              <Input
                type="datetime-local"
                value={editVkExpiresAt}
                onChange={(e) => setEditVkExpiresAt(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Response Cache TTL</Label>
              <Select value={editVkCacheTtl} onValueChange={setEditVkCacheTtl}>
                <SelectTrigger>
                  <SelectValue placeholder="Off (No caching)" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="0">Off (No caching)</SelectItem>
                  <SelectItem value="300">5 minutes</SelectItem>
                  <SelectItem value="3600">1 hour</SelectItem>
                  <SelectItem value="86400">24 hours</SelectItem>
                  <SelectItem value="604800">7 days</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <Checkbox
                id="edit-vk-log-prompts"
                checked={editVkLogPrompts}
                onCheckedChange={(v) => setEditVkLogPrompts(Boolean(v))}
              />
              <Label htmlFor="edit-vk-log-prompts" className="cursor-pointer font-normal">
                Store full prompt &amp; response text
              </Label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingVk(null)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? "Saving..." : "Save Changes"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Rotate Virtual Key Dialog */}
      <Dialog
        open={Boolean(rotatingVk)}
        onOpenChange={(o) => {
          if (!o) setRotatingVk(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Rotate Virtual Key Secret</DialogTitle>
            <DialogDescription>
              This immediately invalidates the current <code className="font-mono text-xs">sk-obs-...</code> secret for{" "}
              <strong>{rotatingVk?.name}</strong> and generates a new one. Your project, spend history, and request logs are preserved.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setRotatingVk(null)}
              disabled={rotatingSubmitting}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleRotateVirtualKey}
              disabled={rotatingSubmitting}
            >
              <RotateCw className={`mr-1.5 h-3.5 w-3.5 ${rotatingSubmitting ? "animate-spin" : ""}`} />
              {rotatingSubmitting ? "Rotating..." : "Rotate Secret"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Integration Snippet Dialog */}
      <Dialog
        open={Boolean(snippetKey)}
        onOpenChange={(o) => {
          if (!o) {
            setSnippetKey(null);
            setCopiedSnippet(false);
          }
        }}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Ready-to-Use Integration</DialogTitle>
            <DialogDescription>
              Copy a snippet below to connect your application or CLI using this virtual key.
            </DialogDescription>
          </DialogHeader>

          {snippetKey && (
            <Tabs defaultValue="openai" className="w-full">
              <TabsList className="w-full justify-start">
                <TabsTrigger value="openai">OpenAI / Fetch</TabsTrigger>
                <TabsTrigger value="anthropic">Anthropic / Claude</TabsTrigger>
                <TabsTrigger value="usage">Usage API</TabsTrigger>
              </TabsList>

              {(
                [
                  {
                    id: "openai",
                    filename: "chat-completion.js",
                    code: `const res = await fetch("${origin}/v1/chat/completions", {\n  method: "POST",\n  headers: {\n    "Content-Type": "application/json",\n    Authorization: "Bearer ${snippetKey}",\n  },\n  body: JSON.stringify({\n    model: "gpt-4o-mini",\n    messages: [{ role: "user", content: "Hello!" }],\n  }),\n});\n\nconst data = await res.json();`,
                  },
                  {
                    id: "anthropic",
                    filename: ".env / shell",
                    code: `export ANTHROPIC_BASE_URL="${origin}"\nexport ANTHROPIC_API_KEY="${snippetKey}"\n\n# Or via curl:\ncurl "${origin}/v1/messages" \\\n  -H "Content-Type: application/json" \\\n  -H "x-api-key: ${snippetKey}" \\\n  -H "anthropic-version: 2023-06-01" \\\n  -d '{"model":"claude-sonnet-4-20250514","max_tokens":256,"messages":[{"role":"user","content":"Hello!"}]}'`,
                  },
                  {
                    id: "usage",
                    filename: "check-usage.js",
                    code: `const usage = await fetch("${origin}/v1/usage?range=30d", {\n  headers: {\n    Authorization: "Bearer ${snippetKey}",\n  },\n}).then((r) => r.json());\n\nconsole.log(usage.budget, usage.usage);`,
                  },
                ] as const
              ).map((tab) => (
                <TabsContent key={tab.id} value={tab.id}>
                  <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950 text-slate-100">
                    <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900/80 px-3.5 py-2">
                      <span className="font-mono text-[11px] text-slate-400">
                        {tab.filename}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={async () => {
                          await navigator.clipboard.writeText(tab.code);
                          setCopiedSnippet(true);
                          setTimeout(() => setCopiedSnippet(false), 2000);
                        }}
                        className="h-7 px-2 text-slate-200 hover:bg-slate-800 hover:text-white"
                      >
                        {copiedSnippet ? (
                          <>
                            <Check className="h-3 w-3 text-emerald-400" /> Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" /> Copy
                          </>
                        )}
                      </Button>
                    </div>
                    <pre className="max-h-[55vh] overflow-y-auto whitespace-pre-wrap break-all p-4 font-mono text-xs leading-relaxed text-slate-100">
                      {tab.code}
                    </pre>
                  </div>
                </TabsContent>
              ))}
            </Tabs>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
