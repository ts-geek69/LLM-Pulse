"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Download, Play, Radio, Search } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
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

interface ProjectOption {
  id: string;
  name: string;
}

interface VirtualKeyOption {
  id: string;
  name: string;
}

export interface LogRow {
  id: string;
  projectName: string | null;
  virtualKeyName: string | null;
  provider: string;
  model: string;
  endpoint: string;
  isStreaming: boolean;
  promptJson: unknown;
  responseText: string | null;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  costUsd: string;
  latencyMs: number;
  ttftMs: number | null;
  cacheHit?: boolean;
  statusCode: number;
  errorMessage: string | null;
  createdAt: string;
}

function formatUsd(val: string | number) {
  const num = Number(val);
  if (!Number.isFinite(num)) return "$0.0000";
  if (num > 0 && num < 0.01) return `$${num.toFixed(6)}`;
  return `$${num.toFixed(4)}`;
}

function extractReplayPrompt(promptJson: unknown): string {
  const list = Array.isArray(promptJson)
    ? promptJson
    : promptJson &&
      typeof promptJson === "object" &&
      Array.isArray((promptJson as { messages?: unknown[] }).messages)
    ? (promptJson as { messages: unknown[] }).messages
    : null;

  if (list) {
    for (let i = list.length - 1; i >= 0; i--) {
      const msg = list[i] as { role?: string; content?: unknown } | undefined;
      if (msg?.role === "user" && typeof msg.content === "string") {
        return msg.content;
      }
    }
  }
  return typeof promptJson === "string" ? promptJson : JSON.stringify(promptJson, null, 2);
}

export function RequestLogsPanel() {
  const router = useRouter();
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [virtualKeys, setVirtualKeys] = useState<VirtualKeyOption[]>([]);
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [search, setSearch] = useState("");
  const [provider, setProvider] = useState("");
  const [status, setStatus] = useState("");
  const [projectId, setProjectId] = useState("");
  const [virtualKeyId, setVirtualKeyId] = useState("");
  const [range, setRange] = useState("7d");
  const [autoRefresh, setAutoRefresh] = useState(false);

  const [selectedLog, setSelectedLog] = useState<LogRow | null>(null);

  useEffect(() => {
    Promise.all([fetch("/api/admin/projects"), fetch("/api/admin/virtual-keys")])
      .then(async ([pRes, vkRes]) => {
        if (pRes.status === 401 || vkRes.status === 401) {
          router.push("/login");
          return;
        }
        if (pRes.ok) {
          setProjects(((await pRes.json()) as { projects: ProjectOption[] }).projects);
        }
        if (vkRes.ok) {
          setVirtualKeys(
            ((await vkRes.json()) as { virtualKeys: VirtualKeyOption[] }).virtualKeys
          );
        }
      })
      .catch(() => {
        // Filter dropdown errors are non-fatal
      });
  }, [router]);

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: "20",
        range,
      });
      if (search.trim()) params.set("search", search.trim());
      if (provider) params.set("provider", provider);
      if (status) params.set("status", status);
      if (projectId) params.set("projectId", projectId);
      if (virtualKeyId) params.set("virtualKeyId", virtualKeyId);

      const res = await fetch(`/api/admin/logs?${params.toString()}`);
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      if (!res.ok) {
        setError("Failed to load request logs.");
        return;
      }
      const data = (await res.json()) as {
        logs: LogRow[];
        total: number;
        page: number;
        totalPages: number;
      };
      setLogs(data.logs);
      setTotal(data.total);
      setTotalPages(data.totalPages);
    } catch {
      setError("Network error while loading request logs.");
    } finally {
      setLoading(false);
    }
  }, [page, range, search, provider, status, projectId, virtualKeyId, router]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchLogs();
    }, 200);
    return () => clearTimeout(timer);
  }, [fetchLogs]);

  useEffect(() => {
    if (!autoRefresh) return;
    const interval = setInterval(fetchLogs, 5000);
    return () => clearInterval(interval);
  }, [autoRefresh, fetchLogs]);

  function resetFilters() {
    setSearch("");
    setProvider("");
    setStatus("");
    setProjectId("");
    setVirtualKeyId("");
    setRange("7d");
    setPage(1);
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <div className="relative sm:col-span-2">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                aria-label="Search request logs"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search prompt, response, model, error..."
                className="pl-8"
              />
            </div>

            <Select
              value={provider || "__all__"}
              onValueChange={(v) => {
                setProvider(v === "__all__" ? "" : v);
                setPage(1);
              }}
            >
              <SelectTrigger aria-label="Filter by provider">
                <SelectValue placeholder="All Providers" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">All Providers</SelectItem>
                <SelectItem value="openai">OpenAI</SelectItem>
                <SelectItem value="anthropic">Anthropic</SelectItem>
              </SelectContent>
            </Select>

            <Select
              value={status || "__all__"}
              onValueChange={(v) => {
                setStatus(v === "__all__" ? "" : v);
                setPage(1);
              }}
            >
              <SelectTrigger aria-label="Filter by status">
                <SelectValue placeholder="All Statuses" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">All Statuses</SelectItem>
                <SelectItem value="success">Success (2xx)</SelectItem>
                <SelectItem value="error">Errors (4xx / 5xx)</SelectItem>
              </SelectContent>
            </Select>

            <Select
              value={virtualKeyId || "__all__"}
              onValueChange={(v) => {
                setVirtualKeyId(v === "__all__" ? "" : v);
                setPage(1);
              }}
            >
              <SelectTrigger aria-label="Filter by virtual key">
                <SelectValue placeholder="All Virtual Keys" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">All Virtual Keys</SelectItem>
                {virtualKeys.map((vk) => (
                  <SelectItem key={vk.id} value={vk.id}>
                    {vk.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              value={range}
              onValueChange={(v) => {
                setRange(v);
                setPage(1);
              }}
            >
              <SelectTrigger aria-label="Filter by time range">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="24h">Last 24 hours</SelectItem>
                <SelectItem value="7d">Last 7 days</SelectItem>
                <SelectItem value="30d">Last 30 days</SelectItem>
                <SelectItem value="all">All time</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <div className="w-44">
                <Select
                  value={projectId || "__all__"}
                  onValueChange={(v) => {
                    setProjectId(v === "__all__" ? "" : v);
                    setPage(1);
                  }}
                >
                  <SelectTrigger aria-label="Filter by project" className="h-8">
                    <SelectValue placeholder="All Projects" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__all__">All Projects</SelectItem>
                    {projects.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button variant="ghost" size="sm" onClick={resetFilters}>
                Reset filters
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-muted-foreground mr-1">
                {total.toLocaleString()} matching {total === 1 ? "log" : "logs"}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={loading || total === 0}
                title={total === 0 ? "No matching logs to export" : "Export matching logs as CSV"}
                onClick={() => {
                  const params = new URLSearchParams({ format: "csv", range });
                  if (search.trim()) params.set("search", search.trim());
                  if (provider) params.set("provider", provider);
                  if (status) params.set("status", status);
                  if (projectId) params.set("projectId", projectId);
                  if (virtualKeyId) params.set("virtualKeyId", virtualKeyId);
                  window.location.assign(`/api/admin/logs/export?${params.toString()}`);
                }}
              >
                <Download className="h-3 w-3" />
                CSV
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={loading || total === 0}
                title={total === 0 ? "No matching logs to export" : "Export matching logs as JSONL"}
                onClick={() => {
                  const params = new URLSearchParams({ format: "jsonl", range });
                  if (search.trim()) params.set("search", search.trim());
                  if (provider) params.set("provider", provider);
                  if (status) params.set("status", status);
                  if (projectId) params.set("projectId", projectId);
                  if (virtualKeyId) params.set("virtualKeyId", virtualKeyId);
                  window.location.assign(`/api/admin/logs/export?${params.toString()}`);
                }}
              >
                <Download className="h-3 w-3" />
                JSONL
              </Button>
              <Button
                variant={autoRefresh ? "default" : "outline"}
                size="sm"
                aria-pressed={autoRefresh}
                onClick={() => setAutoRefresh((v) => !v)}
              >
                <Radio className={`h-3 w-3 ${autoRefresh ? "animate-pulse" : ""}`} />
                Live Tail {autoRefresh ? "On" : "Off"}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {error && (
        <Alert variant="destructive" className="flex items-center justify-between gap-2">
          <span>{error}</span>
          <Button variant="outline" size="sm" onClick={fetchLogs}>
            Retry
          </Button>
        </Alert>
      )}

      {/* Mobile Log Cards */}
      <div className="space-y-3 sm:hidden">
        {logs.map((log) => (
          <Card key={log.id}>
            <CardContent className="p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <Badge variant={log.statusCode < 400 ? "success" : "destructive"} className="font-mono">
                    {log.statusCode}
                  </Badge>
                  {log.cacheHit && (
                    <Badge variant="secondary" className="text-[10px]">
                      CACHE
                    </Badge>
                  )}
                  <Badge className="uppercase text-[10px]">{log.provider}</Badge>
                  <span className="truncate text-xs font-semibold">{log.model}</span>
                </div>
                <Button variant="outline" size="sm" onClick={() => setSelectedLog(log)}>
                  View
                </Button>
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <span>{log.virtualKeyName ?? "Deleted key"}</span>
                <span>{new Date(log.createdAt).toLocaleString()}</span>
              </div>
              <div className="mt-2.5 grid grid-cols-3 gap-2 border-t border-border pt-2.5 text-xs">
                <div>
                  <div className="text-[10px] text-muted-foreground">Tokens</div>
                  <div className="font-mono">
                    {log.inputTokens}/{log.outputTokens}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-muted-foreground">Cost</div>
                  <div className="font-mono font-medium">{formatUsd(log.costUsd)}</div>
                </div>
                <div>
                  <div className="text-[10px] text-muted-foreground">Latency</div>
                  <div className="font-mono">{log.latencyMs} ms</div>
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
        {loading && logs.length === 0 && (
          <Card>
            <CardContent className="p-6 text-center text-xs text-muted-foreground">
              Loading request logs...
            </CardContent>
          </Card>
        )}
        {!loading && logs.length === 0 && (
          <Card>
            <CardContent className="p-6 text-center text-xs text-muted-foreground">
              No request logs match your filters.
            </CardContent>
          </Card>
        )}
      </div>

      {/* Desktop Table */}
      <Card className="hidden sm:block">
        <CardContent className="p-5">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Time</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Key / Project</TableHead>
                <TableHead>Model</TableHead>
                <TableHead>Tokens (In/Out)</TableHead>
                <TableHead>Cost</TableHead>
                <TableHead>Latency</TableHead>
                <TableHead className="text-right">Inspect</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {logs.map((log) => (
                <TableRow key={log.id}>
                  <TableCell className="whitespace-nowrap text-muted-foreground">
                    {new Date(log.createdAt).toLocaleString()}
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1.5">
                      <Badge variant={log.statusCode < 400 ? "success" : "destructive"} className="font-mono">
                        {log.statusCode}
                      </Badge>
                      {log.cacheHit && (
                        <Badge variant="secondary" className="text-[10px]">
                          CACHE
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="font-medium">{log.virtualKeyName ?? "Deleted key"}</div>
                    <div className="text-[11px] text-muted-foreground">
                      {log.projectName ?? "-"}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge className="mr-1.5 uppercase text-[10px]">{log.provider}</Badge>
                    {log.model}
                  </TableCell>
                  <TableCell className="font-mono">
                    {log.inputTokens} / {log.outputTokens}
                  </TableCell>
                  <TableCell className="font-mono font-medium">{formatUsd(log.costUsd)}</TableCell>
                  <TableCell className="text-muted-foreground">
                    <div>{log.latencyMs} ms</div>
                    {log.ttftMs !== null && (
                      <div className="text-[10px] text-muted-foreground/80">
                        TTFT {log.ttftMs} ms
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button variant="outline" size="sm" onClick={() => setSelectedLog(log)}>
                      View
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
              {loading && logs.length === 0 && (
                <TableRow>
                  <TableCell colSpan={8} className="py-8 text-center text-muted-foreground">
                    Loading request logs...
                  </TableCell>
                </TableRow>
              )}
              {!loading && logs.length === 0 && (
                <TableRow>
                  <TableCell colSpan={8} className="py-8 text-center text-muted-foreground">
                    No request logs match your filters.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Pagination */}
      <Card>
        <CardContent className="flex items-center justify-between px-4 py-3 text-xs text-muted-foreground">
          <span>
            Page {page} of {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Prev
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Request Inspector Dialog */}
      <Dialog open={Boolean(selectedLog)} onOpenChange={(o) => !o && setSelectedLog(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <DialogTitle>
                  Request Inspector — {selectedLog?.provider}/{selectedLog?.model}
                </DialogTitle>
                <DialogDescription className="mt-1">
                  {selectedLog ? new Date(selectedLog.createdAt).toLocaleString() : ""} •{" "}
                  {selectedLog?.latencyMs} ms
                  {selectedLog?.ttftMs !== null && selectedLog?.ttftMs !== undefined
                    ? ` (TTFT ${selectedLog.ttftMs} ms)`
                    : ""}{" "}
                  • {formatUsd(selectedLog?.costUsd ?? 0)}
                </DialogDescription>
              </div>
              {Boolean(selectedLog?.promptJson) && selectedLog && (
                <Button
                  size="sm"
                  onClick={() => {
                    const promptText = extractReplayPrompt(selectedLog.promptJson);
                    const params = new URLSearchParams({
                      model: selectedLog.model,
                      prompt: promptText,
                    });
                    router.push(`/playground?${params.toString()}`);
                  }}
                >
                  <Play className="h-3 w-3" />
                  Replay in Playground
                </Button>
              )}
            </div>
          </DialogHeader>

          {selectedLog?.errorMessage && (
            <Alert variant="destructive" className="mb-3">
              <strong>Error:</strong> {selectedLog.errorMessage}
            </Alert>
          )}

          <div className="space-y-4">
            <div>
              <h4 className="mb-1.5 text-xs font-medium text-muted-foreground">Prompt Messages</h4>
              <pre className="max-h-60 overflow-auto rounded-lg border border-border bg-muted/40 p-3 text-xs">
                {selectedLog?.promptJson
                  ? JSON.stringify(selectedLog.promptJson, null, 2)
                  : "Metadata-only logging enabled for this key."}
              </pre>
            </div>

            <div>
              <h4 className="mb-1.5 text-xs font-medium text-muted-foreground">
                Assistant Response
              </h4>
              <pre className="max-h-60 overflow-auto whitespace-pre-wrap rounded-lg border border-border bg-muted/40 p-3 text-xs">
                {selectedLog?.responseText ?? "No response text recorded."}
              </pre>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
