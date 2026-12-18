"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Activity, Clock, Coins, Cpu, RefreshCw } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import {
  ModelShareChart,
  ModelShareItem,
  SetupChecklist,
  SpendAndRequestsChart,
  TimeSeriesPoint,
} from "./OverviewCharts";

interface AnalyticsData {
  totals: {
    totalRequests: number;
    totalInputTokens: number;
    totalOutputTokens: number;
    totalTokens: number;
    totalCostUsd: string;
    avgLatencyMs: number;
    avgTtftMs: number;
    errorCount: number;
  };
  byModel: ModelShareItem[];
  byProject: Array<{
    projectId: string | null;
    projectName: string | null;
    requests: number;
    tokens: number;
    costUsd: string;
  }>;
  byVirtualKey: Array<{
    virtualKeyId: string | null;
    virtualKeyName: string | null;
    requests: number;
    tokens: number;
    costUsd: string;
  }>;
  timeSeries: TimeSeriesPoint[];
}

interface ProjectOption {
  id: string;
  name: string;
}

function formatUsd(val: string | number) {
  const num = Number(val);
  if (!Number.isFinite(num)) return "$0.0000";
  if (num > 0 && num < 0.01) return `$${num.toFixed(6)}`;
  return `$${num.toFixed(4)}`;
}

export function OverviewPageClient() {
  const router = useRouter();
  const [range, setRange] = useState("30d");
  const [projectId, setProjectId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [hasProviderKey, setHasProviderKey] = useState(true);
  const [hasVirtualKey, setHasVirtualKey] = useState(true);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ range });
      if (projectId) params.set("projectId", projectId);

      const [aRes, pRes, pkRes, vkRes] = await Promise.all([
        fetch(`/api/admin/analytics?${params.toString()}`),
        fetch("/api/admin/projects"),
        fetch("/api/admin/provider-keys"),
        fetch("/api/admin/virtual-keys"),
      ]);

      if (aRes.status === 401) {
        router.push("/login");
        return;
      }

      if (!aRes.ok || !pRes.ok || !pkRes.ok || !vkRes.ok) {
        setError("Failed to load overview metrics. Please try again.");
        return;
      }

      setAnalytics((await aRes.json()) as AnalyticsData);
      setProjects(((await pRes.json()) as { projects: ProjectOption[] }).projects);
      const pkData = (await pkRes.json()) as { providerKeys: unknown[] };
      setHasProviderKey(pkData.providerKeys.length > 0);
      const vkData = (await vkRes.json()) as { virtualKeys: unknown[] };
      setHasVirtualKey(vkData.virtualKeys.length > 0);
    } catch {
      setError("Network error while loading overview metrics.");
    } finally {
      setLoading(false);
    }
  }, [range, projectId, router]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const totalReqs = analytics?.totals.totalRequests ?? 0;
  const errorCount = analytics?.totals.errorCount ?? 0;
  const successRate =
    totalReqs > 0 ? (((totalReqs - errorCount) / totalReqs) * 100).toFixed(1) : "100.0";
  const avgCostPerReq =
    totalReqs > 0 ? Number(analytics?.totals.totalCostUsd ?? 0) / totalReqs : 0;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center sm:justify-end">
        <div className="w-full sm:w-48">
          <Select
            value={projectId || "__all__"}
            onValueChange={(v) => setProjectId(v === "__all__" ? "" : v)}
          >
            <SelectTrigger aria-label="Filter overview by project">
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

        <div className="w-full sm:w-40">
          <Select value={range} onValueChange={setRange}>
            <SelectTrigger aria-label="Filter overview by time range">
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

        <Button
          variant="outline"
          onClick={loadData}
          disabled={loading}
          className="w-full sm:w-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      {error && (
        <Alert variant="destructive" className="flex items-center justify-between gap-2">
          <span>{error}</span>
          <Button variant="outline" size="sm" onClick={loadData}>
            Retry
          </Button>
        </Alert>
      )}

      <SetupChecklist
        hasProviderKey={hasProviderKey}
        hasVirtualKey={hasVirtualKey}
        hasLogs={totalReqs > 0}
      />

      {/* Enriched KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-muted-foreground">Total Spend</p>
              <Coins className="h-4 w-4 text-primary" />
            </div>
            <p className="mt-2 text-2xl font-semibold">
              {loading && !analytics ? "—" : formatUsd(analytics?.totals.totalCostUsd ?? 0)}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Avg/Req: {formatUsd(avgCostPerReq)}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-muted-foreground">Total Tokens</p>
              <Cpu className="h-4 w-4 text-primary" />
            </div>
            <p className="mt-2 text-2xl font-semibold">
              {loading && !analytics
                ? "—"
                : (analytics?.totals.totalTokens ?? 0).toLocaleString()}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              In: {(analytics?.totals.totalInputTokens ?? 0).toLocaleString()} / Out:{" "}
              {(analytics?.totals.totalOutputTokens ?? 0).toLocaleString()}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-muted-foreground">Total Requests</p>
              <Activity className="h-4 w-4 text-primary" />
            </div>
            <p className="mt-2 text-2xl font-semibold">
              {loading && !analytics ? "—" : totalReqs.toLocaleString()}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Success: {successRate}% • Errors: {errorCount}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-muted-foreground">Avg Latency</p>
              <Clock className="h-4 w-4 text-primary" />
            </div>
            <p className="mt-2 text-2xl font-semibold">
              {loading && !analytics ? "—" : `${analytics?.totals.avgLatencyMs ?? 0} ms`}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Avg TTFT: {analytics?.totals.avgTtftMs ?? 0} ms
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <SpendAndRequestsChart data={analytics?.timeSeries ?? []} />
        <ModelShareChart items={analytics?.byModel ?? []} />
      </div>

      {/* Breakdown Tables */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle>Usage by Model</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Model</TableHead>
                  <TableHead>Reqs</TableHead>
                  <TableHead>Tokens</TableHead>
                  <TableHead className="text-right">Cost</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(analytics?.byModel ?? []).map((row) => (
                  <TableRow key={`${row.provider}-${row.model}`}>
                    <TableCell className="font-medium">
                      <Badge className="mr-1.5 uppercase text-[10px]">{row.provider}</Badge>
                      {row.model}
                    </TableCell>
                    <TableCell>{row.requests}</TableCell>
                    <TableCell>{row.tokens.toLocaleString()}</TableCell>
                    <TableCell className="text-right font-mono font-medium">
                      {formatUsd(row.costUsd)}
                    </TableCell>
                  </TableRow>
                ))}
                {(analytics?.byModel ?? []).length === 0 && (
                  <TableRow>
                    <TableCell colSpan={4} className="py-6 text-center text-muted-foreground">
                      No requests logged yet.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle>Usage by Project</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Project</TableHead>
                  <TableHead>Reqs</TableHead>
                  <TableHead>Tokens</TableHead>
                  <TableHead className="text-right">Cost</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(analytics?.byProject ?? []).map((row, idx) => (
                  <TableRow key={row.projectId ?? idx}>
                    <TableCell className="font-medium">
                      {row.projectName ?? "Unassigned"}
                    </TableCell>
                    <TableCell>{row.requests}</TableCell>
                    <TableCell>{row.tokens.toLocaleString()}</TableCell>
                    <TableCell className="text-right font-mono font-medium">
                      {formatUsd(row.costUsd)}
                    </TableCell>
                  </TableRow>
                ))}
                {(analytics?.byProject ?? []).length === 0 && (
                  <TableRow>
                    <TableCell colSpan={4} className="py-6 text-center text-muted-foreground">
                      No project usage yet.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle>Usage by Virtual Key</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Key</TableHead>
                  <TableHead>Reqs</TableHead>
                  <TableHead>Tokens</TableHead>
                  <TableHead className="text-right">Cost</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(analytics?.byVirtualKey ?? []).map((row, idx) => (
                  <TableRow key={row.virtualKeyId ?? idx}>
                    <TableCell className="font-medium">
                      {row.virtualKeyName ?? "Deleted key"}
                    </TableCell>
                    <TableCell>{row.requests}</TableCell>
                    <TableCell>{row.tokens.toLocaleString()}</TableCell>
                    <TableCell className="text-right font-mono font-medium">
                      {formatUsd(row.costUsd)}
                    </TableCell>
                  </TableRow>
                ))}
                {(analytics?.byVirtualKey ?? []).length === 0 && (
                  <TableRow>
                    <TableCell colSpan={4} className="py-6 text-center text-muted-foreground">
                      No virtual key usage yet.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
