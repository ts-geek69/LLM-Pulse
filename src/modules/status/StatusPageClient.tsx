"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  Bot,
  CheckCircle2,
  Clock,
  Database,
  Radio,
  RefreshCw,
  Server,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface StatusPayload {
  status: "operational" | "degraded" | "down";
  checkedAt: string;
  database: "connected" | "disconnected";
  providers: Record<string, boolean>;
  last24h: {
    totalRequests: number;
    errorCount: number;
    successRatePct: number;
    avgLatencyMs: number;
  };
}

export function StatusPageClient() {
  const [data, setData] = useState<StatusPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [autoRefresh, setAutoRefresh] = useState(true);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/status", { cache: "no-store" });
      const payload = (await res.json()) as StatusPayload;
      setData(payload);
    } catch {
      setError("Unable to reach the gateway status endpoint.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = setInterval(loadStatus, 30_000);
    return () => clearInterval(id);
  }, [autoRefresh, loadStatus]);

  const statusBadge =
    data?.status === "operational"
      ? {
          label: "All Systems Operational",
          variant: "success" as const,
          icon: <CheckCircle2 className="h-4 w-4 text-emerald-600" />,
        }
      : data?.status === "degraded"
      ? {
          label: "Degraded Performance",
          variant: "warning" as const,
          icon: <ShieldAlert className="h-4 w-4 text-amber-600" />,
        }
      : {
          label: "Service Unavailable",
          variant: "destructive" as const,
          icon: <XCircle className="h-4 w-4 text-red-600" />,
        };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-xs">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-sm font-semibold tracking-tight">LLM Pulse Status</h1>
              <p className="text-[11px] text-muted-foreground">Public Gateway Health &amp; Uptime</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant={autoRefresh ? "default" : "outline"}
              size="sm"
              aria-pressed={autoRefresh}
              onClick={() => setAutoRefresh((v) => !v)}
            >
              <Radio className={`h-3 w-3 ${autoRefresh ? "animate-pulse" : ""}`} />
              Auto-Refresh {autoRefresh ? "On" : "Off"}
            </Button>

            <Button variant="outline" size="sm" onClick={loadStatus} disabled={loading}>
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </Button>

            <Button asChild size="sm">
              <Link href="/">Admin Console</Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
        {error && <Alert variant="destructive">{error}</Alert>}

        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-4 p-6">
            <div className="flex items-center gap-3">
              {data ? (
                statusBadge.icon
              ) : (
                <RefreshCw className="h-4 w-4 animate-spin text-muted-foreground" />
              )}
              <div>
                <h2 className="text-base font-semibold">
                  {data ? statusBadge.label : "Checking gateway status..."}
                </h2>
                <p className="text-xs text-muted-foreground">
                  {data
                    ? `Last checked ${new Date(data.checkedAt).toLocaleString()}`
                    : "Connecting to health endpoint..."}
                </p>
              </div>
            </div>

            {data && (
              <Badge variant={statusBadge.variant} className="rounded-full px-3 py-1 uppercase tracking-wide">
                {data.status}
              </Badge>
            )}
          </CardContent>
        </Card>

        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardContent className="p-5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-muted-foreground">24h Requests</p>
                <Activity className="h-4 w-4 text-primary" />
              </div>
              <p className="mt-2 text-2xl font-semibold">
                {(data?.last24h.totalRequests ?? 0).toLocaleString()}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-muted-foreground">24h Success Rate</p>
                <CheckCircle2 className="h-4 w-4 text-primary" />
              </div>
              <p className="mt-2 text-2xl font-semibold">
                {data ? `${data.last24h.successRatePct}%` : "—"}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-muted-foreground">24h Avg Latency</p>
                <Clock className="h-4 w-4 text-primary" />
              </div>
              <p className="mt-2 text-2xl font-semibold">
                {data ? `${data.last24h.avgLatencyMs} ms` : "—"}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-muted-foreground">24h Errors</p>
                <ShieldAlert className="h-4 w-4 text-primary" />
              </div>
              <p className="mt-2 text-2xl font-semibold">
                {(data?.last24h.errorCount ?? 0).toLocaleString()}
              </p>
            </CardContent>
          </Card>
        </section>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle>System Components</CardTitle>
          </CardHeader>
          <CardContent className="divide-y divide-border/60 text-xs">
            <div className="flex items-center justify-between py-3">
              <div className="flex items-center gap-2.5">
                <Server className="h-4 w-4 text-muted-foreground" />
                <div>
                  <div className="font-medium">LLM Proxy Gateway</div>
                  <div className="text-[11px] text-muted-foreground">
                    /v1/chat/completions, /v1/messages, /v1/usage
                  </div>
                </div>
              </div>
              <Badge variant="success">Online</Badge>
            </div>

            <div className="flex items-center justify-between py-3">
              <div className="flex items-center gap-2.5">
                <Database className="h-4 w-4 text-muted-foreground" />
                <div>
                  <div className="font-medium">PostgreSQL Database</div>
                  <div className="text-[11px] text-muted-foreground">
                    Encrypted vault, virtual keys &amp; request logs
                  </div>
                </div>
              </div>
              <Badge variant={data?.database === "connected" ? "success" : "destructive"}>
                {data?.database === "connected" ? "Connected" : "Disconnected"}
              </Badge>
            </div>

            {Object.entries(data?.providers ?? { openai: false, anthropic: false }).map(
              ([provider, configured]) => (
                <div key={provider} className="flex items-center justify-between py-3">
                  <div className="flex items-center gap-2.5">
                    <Bot className="h-4 w-4 text-muted-foreground" />
                    <div>
                      <div className="font-medium uppercase">{provider} Provider</div>
                      <div className="text-[11px] text-muted-foreground">
                        Upstream API key availability in vault
                      </div>
                    </div>
                  </div>
                  <Badge variant={configured ? "success" : "secondary"}>
                    {configured ? "Configured" : "Not Configured"}
                  </Badge>
                </div>
              )
            )}
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
