"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, Copy, Eye, EyeOff, KeyRound, Plus, Trash2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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

interface ProjectDetail {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  requestCount: number;
  totalTokens: number;
  totalCostUsd: string;
}

interface ProjectKey {
  id: string;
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
  rateLimitRpm?: number | null;
  allowedModels?: string[] | null;
  expiresAt?: string | null;
  createdAt: string;
}

interface ProjectLog {
  id: string;
  provider: string;
  model: string;
  totalTokens: number;
  costUsd: string;
  latencyMs: number;
  statusCode: number;
  virtualKeyName: string | null;
  createdAt: string;
}

interface ProviderKeyOption {
  id: string;
  provider: string;
  label: string;
  keyHint: string;
  isActive: boolean;
}

function formatUsd(val: string | number) {
  const num = Number(val);
  if (!Number.isFinite(num)) return "$0.0000";
  if (num > 0 && num < 0.01) return `$${num.toFixed(6)}`;
  return `$${num.toFixed(4)}`;
}

export function ProjectDetailPanel({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [project, setProject] = useState<ProjectDetail | null>(null);
  const [keys, setKeys] = useState<ProjectKey[]>([]);
  const [providerKeys, setProviderKeys] = useState<ProviderKeyOption[]>([]);
  const [logs, setLogs] = useState<ProjectLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [showModal, setShowModal] = useState(false);
  const [vkName, setVkName] = useState("");
  const [vkProviderKeyId, setVkProviderKeyId] = useState("");
  const [vkBudget, setVkBudget] = useState("");
  const [vkRpm, setVkRpm] = useState("");
  const [vkAllowedModels, setVkAllowedModels] = useState("");
  const [vkExpiresAt, setVkExpiresAt] = useState("");
  const [vkLogPrompts, setVkLogPrompts] = useState(true);
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [res, pkRes] = await Promise.all([
        fetch(`/api/admin/projects/${projectId}`),
        fetch("/api/admin/provider-keys"),
      ]);
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        setError(errData.error ?? "Failed to load project details.");
        return;
      }
      const data = (await res.json()) as {
        project: ProjectDetail;
        virtualKeys: ProjectKey[];
        recentLogs: ProjectLog[];
      };
      setProject(data.project);
      setKeys(data.virtualKeys);
      setLogs(data.recentLogs);
      if (pkRes.ok) {
        const pkData = (await pkRes.json()) as { providerKeys: ProviderKeyOption[] };
        const active = pkData.providerKeys.filter((pk) => pk.isActive);
        setProviderKeys(active);
        setVkProviderKeyId((prev) => prev || active[0]?.id || "");
      }
    } catch {
      setError("Network error while loading project details.");
    } finally {
      setLoading(false);
    }
  }, [projectId, router]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  async function revealKey(id: string): Promise<string | null> {
    if (revealed[id]) return revealed[id];
    try {
      const res = await fetch(`/api/admin/virtual-keys?revealId=${id}`);
      if (!res.ok) {
        setError("Could not reveal virtual key.");
        return null;
      }
      const data = (await res.json()) as { rawKey?: string };
      if (data.rawKey) {
        setRevealed((prev) => ({ ...prev, [id]: data.rawKey! }));
        return data.rawKey;
      }
    } catch {
      setError("Network error while revealing key.");
    }
    return null;
  }

  async function copyKey(id: string) {
    const raw = await revealKey(id);
    if (!raw) return;
    await navigator.clipboard.writeText(raw);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  }

  async function handleCreateKey(e: React.FormEvent) {
    e.preventDefault();
    const targetProviderKeyId = vkProviderKeyId || providerKeys[0]?.id;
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
          projectId,
          providerKeyId: targetProviderKeyId,
          name: vkName.trim(),
          logPrompts: vkLogPrompts,
          budgetLimitUsd: vkBudget || null,
          rateLimitRpm: vkRpm ? Number(vkRpm) : null,
          allowedModels: vkAllowedModels.trim() || null,
          expiresAt: vkExpiresAt ? new Date(vkExpiresAt).toISOString() : null,
        }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        setFormError(errData.error ?? "Failed to generate virtual key.");
        return;
      }
      const data = (await res.json()) as { virtualKey?: { id: string }; rawKey?: string };
      if (data.virtualKey?.id && data.rawKey) {
        setRevealed((prev) => ({ ...prev, [data.virtualKey!.id]: data.rawKey! }));
      }
      setVkName("");
      setVkProviderKeyId("");
      setVkBudget("");
      setVkRpm("");
      setVkAllowedModels("");
      setVkExpiresAt("");
      setShowModal(false);
      await loadDetail();
    } catch {
      setFormError("Network error while generating virtual key.");
    } finally {
      setSubmitting(false);
    }
  }

  async function deleteKey(id: string) {
    setError("");
    try {
      const res = await fetch(`/api/admin/virtual-keys?id=${id}`, { method: "DELETE" });
      if (!res.ok) {
        setError("Failed to delete virtual key.");
        return;
      }
      await loadDetail();
    } catch {
      setError("Network error while deleting virtual key.");
    }
  }

  if (loading && !project) {
    return (
      <Card>
        <CardContent className="p-8 text-center text-xs text-muted-foreground">
          Loading project details...
        </CardContent>
      </Card>
    );
  }

  if (!project) {
    return (
      <div className="space-y-4">
        <Button asChild variant="outline" size="sm">
          <Link href="/projects">
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Projects
          </Link>
        </Button>
        <Alert variant="destructive">{error || "Project not found."}</Alert>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && <Alert variant="destructive">{error}</Alert>}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button asChild variant="outline" size="sm">
          <Link href="/projects">
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Projects
          </Link>
        </Button>
        <Button
          onClick={() => {
            setFormError("");
            setShowModal(true);
          }}
        >
          <Plus className="h-3.5 w-3.5" />
          Issue Key for {project.name}
        </Button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Project</p>
            <p className="mt-1 text-base font-semibold">{project.name}</p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              {project.description || "No description"}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Virtual Keys</p>
            <p className="mt-1 text-2xl font-semibold">{keys.length}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Requests / Tokens</p>
            <p className="mt-1 text-2xl font-semibold">
              {project.requestCount.toLocaleString()}
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              {project.totalTokens.toLocaleString()} tokens
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Total Spend</p>
            <p className="mt-1 text-2xl font-semibold">{formatUsd(project.totalCostUsd)}</p>
          </CardContent>
        </Card>
      </div>

      {/* Project Virtual Keys */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-primary" />
            <CardTitle>Project Virtual Keys</CardTitle>
          </div>
        </CardHeader>
        <CardContent>
          <Table className="min-w-[640px]">
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Virtual Key</TableHead>
                <TableHead>Spend / Budget</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {keys.map((k) => {
                const raw = revealed[k.id];
                return (
                  <TableRow key={k.id}>
                    <TableCell>
                      <div className="font-medium">{k.name}</div>
                      <div className="text-[11px] text-muted-foreground">
                        {k.providerKeyLabel
                          ? `${(k.providerKeyProvider ?? "").toUpperCase()}: ${k.providerKeyLabel}`
                          : "Unassigned"}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <code className="rounded border border-border bg-muted/50 px-2 py-1 font-mono text-[11px]">
                          {raw ?? k.keyPrefix}
                        </code>
                        {k.hasEncryptedKey && (
                          <>
                            <Button
                              variant="outline"
                              size="icon"
                              aria-label={raw ? `Hide ${k.name}` : `Reveal ${k.name}`}
                              onClick={() => {
                                if (raw) {
                                  setRevealed((prev) => {
                                    const copy = { ...prev };
                                    delete copy[k.id];
                                    return copy;
                                  });
                                } else {
                                  revealKey(k.id);
                                }
                              }}
                            >
                              {raw ? (
                                <EyeOff className="h-3.5 w-3.5" />
                              ) : (
                                <Eye className="h-3.5 w-3.5" />
                              )}
                            </Button>
                            <Button variant="outline" size="sm" onClick={() => copyKey(k.id)}>
                              {copiedId === k.id ? (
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
                    <TableCell className="font-mono">
                      <div>
                        {formatUsd(k.spentUsd)}
                        {k.budgetLimitUsd ? ` / ${formatUsd(k.budgetLimitUsd)}` : " / ∞"}
                      </div>
                      <div className="text-[10px] text-muted-foreground">
                        {k.rateLimitRpm ? `${k.rateLimitRpm} RPM` : "Unlimited RPM"}
                        {k.allowedModels && k.allowedModels.length > 0
                          ? ` • ${k.allowedModels.length} model${k.allowedModels.length > 1 ? "s" : ""}`
                          : " • All models"}
                        {k.expiresAt
                          ? new Date(k.expiresAt).getTime() <= Date.now()
                            ? " • Expired"
                            : ` • Exp ${new Date(k.expiresAt).toLocaleDateString()}`
                          : ""}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant={k.isActive ? "success" : "secondary"}>
                        {k.isActive ? "Active" : "Disabled"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Delete ${k.name}`}
                        onClick={() => deleteKey(k.id)}
                        className="hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
              {keys.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="py-6 text-center text-muted-foreground">
                    No virtual keys issued for this project yet.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Recent Logs */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle>Recent Project Requests</CardTitle>
        </CardHeader>
        <CardContent>
          <Table className="min-w-[600px]">
            <TableHeader>
              <TableRow>
                <TableHead>Time</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Key</TableHead>
                <TableHead>Model</TableHead>
                <TableHead>Tokens</TableHead>
                <TableHead>Cost</TableHead>
                <TableHead>Latency</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {logs.map((l) => (
                <TableRow key={l.id}>
                  <TableCell className="text-muted-foreground">
                    {new Date(l.createdAt).toLocaleString()}
                  </TableCell>
                  <TableCell>
                    <Badge variant={l.statusCode < 400 ? "success" : "destructive"} className="font-mono">
                      {l.statusCode}
                    </Badge>
                  </TableCell>
                  <TableCell>{l.virtualKeyName ?? "-"}</TableCell>
                  <TableCell>
                    {l.provider}/{l.model}
                  </TableCell>
                  <TableCell className="font-mono">{l.totalTokens.toLocaleString()}</TableCell>
                  <TableCell className="font-mono">{formatUsd(l.costUsd)}</TableCell>
                  <TableCell className="text-muted-foreground">{l.latencyMs} ms</TableCell>
                </TableRow>
              ))}
              {logs.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="py-6 text-center text-muted-foreground">
                    No requests recorded for this project yet.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Create Key Dialog */}
      <Dialog open={showModal} onOpenChange={setShowModal}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Issue Virtual Key — {project.name}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateKey} className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="project-vk-provider-key">Provider Vault Key</Label>
              <Select
                value={vkProviderKeyId || providerKeys[0]?.id || "__none__"}
                onValueChange={(v) => setVkProviderKeyId(v === "__none__" ? "" : v)}
                disabled={providerKeys.length === 0}
              >
                <SelectTrigger id="project-vk-provider-key">
                  <SelectValue placeholder="Select a provider vault key" />
                </SelectTrigger>
                <SelectContent>
                  {providerKeys.length === 0 ? (
                    <SelectItem value="__none__">No active provider vault keys</SelectItem>
                  ) : (
                    providerKeys.map((pk) => (
                      <SelectItem key={pk.id} value={pk.id}>
                        [{pk.provider.toUpperCase()}] {pk.label} ({pk.keyHint})
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="project-vk-name">Key Name</Label>
              <Input
                id="project-vk-name"
                placeholder="e.g. Prod Chatbot"
                value={vkName}
                onChange={(e) => setVkName(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="project-vk-budget">Budget Cap USD (Optional)</Label>
              <Input
                id="project-vk-budget"
                type="number"
                step="0.01"
                min="0"
                placeholder="Leave blank for unlimited"
                value={vkBudget}
                onChange={(e) => setVkBudget(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pd-vk-rpm">Rate Limit — Requests / Min (Optional)</Label>
              <Input
                id="pd-vk-rpm"
                type="number"
                step="1"
                min="1"
                placeholder="Leave blank for unlimited RPM"
                value={vkRpm}
                onChange={(e) => setVkRpm(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pd-vk-models">Allowed Models (Optional, comma-separated)</Label>
              <Input
                id="pd-vk-models"
                placeholder="e.g. gpt-4o-mini, claude-3-5-haiku-20241022"
                value={vkAllowedModels}
                onChange={(e) => setVkAllowedModels(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pd-vk-expires">Expiration Date (Optional)</Label>
              <Input
                id="pd-vk-expires"
                type="datetime-local"
                value={vkExpiresAt}
                onChange={(e) => setVkExpiresAt(e.target.value)}
              />
            </div>
            <div className="flex items-center gap-2">
              <Checkbox
                id="pd-vk-log-prompts"
                checked={vkLogPrompts}
                onCheckedChange={(c) => setVkLogPrompts(c === true)}
              />
              <Label htmlFor="pd-vk-log-prompts">Store full prompt &amp; response text</Label>
            </div>
            {formError && <Alert variant="destructive">{formError}</Alert>}
            <Button
              type="submit"
              disabled={submitting || providerKeys.length === 0}
              className="w-full"
            >
              {submitting ? "Generating..." : "Generate Virtual Key"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
