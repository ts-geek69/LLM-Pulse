"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Circle, Sparkles } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export interface TimeSeriesPoint {
  bucket: string;
  requests: number;
  tokens: number;
  costUsd: string;
}

export interface ModelShareItem {
  provider: string;
  model: string;
  requests: number;
  tokens: number;
  costUsd: string;
}

const CHART_COLORS = ["#4f46e5", "#0ea5e9", "#10b981", "#f59e0b", "#8b5cf6", "#64748b"];

export function SetupChecklist({
  hasProviderKey,
  hasVirtualKey,
  hasLogs,
}: {
  hasProviderKey: boolean;
  hasVirtualKey: boolean;
  hasLogs: boolean;
}) {
  if (hasProviderKey && hasVirtualKey && hasLogs) {
    return null;
  }

  const steps = [
    {
      done: hasProviderKey,
      title: "1. Add a Provider API Key",
      desc: "Store your OpenAI or Anthropic key encrypted in the Vault.",
      actionLabel: "Add Key",
      href: "/keys",
    },
    {
      done: hasVirtualKey,
      title: "2. Issue a Virtual Key",
      desc: "Create a sk-obs-... key for your chatbot or app.",
      actionLabel: "Create Key",
      href: "/keys",
    },
    {
      done: hasLogs,
      title: "3. Send Your First Request",
      desc: "Test it right away in the built-in AI Playground.",
      actionLabel: "Open Playground",
      href: "/playground",
    },
  ];

  return (
    <Card className="border-primary/25 bg-accent/30">
      <CardHeader className="pb-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Sparkles className="h-3.5 w-3.5" />
          </div>
          <div>
            <CardTitle>Quick Setup Guide</CardTitle>
            <CardDescription>
              Complete these 3 steps to start monitoring your AI usage.
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {steps.map((s) => (
            <div
              key={s.title}
              className={`flex flex-col justify-between rounded-xl border p-4 ${
                s.done ? "border-primary/40 bg-card" : "border-border bg-card/80"
              }`}
            >
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                  {s.done ? (
                    <CheckCircle2 className="h-4 w-4 text-primary" />
                  ) : (
                    <Circle className="h-4 w-4 text-muted-foreground" />
                  )}
                  {s.title}
                </div>
                <p className="mt-1.5 text-xs text-muted-foreground">{s.desc}</p>
              </div>
              {!s.done && (
                <Button asChild size="sm" className="mt-3 w-fit">
                  <Link href={s.href}>
                    {s.actionLabel}
                    <ArrowRight className="h-3 w-3" />
                  </Link>
                </Button>
              )}
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

export function SpendAndRequestsChart({ data }: { data: TimeSeriesPoint[] }) {
  const [metric, setMetric] = useState<"requests" | "tokens" | "cost">("requests");

  const chartData = data.map((d) => ({
    bucket: d.bucket,
    requests: d.requests,
    tokens: d.tokens,
    cost: Number(d.costUsd) || 0,
  }));

  const hasAnyActivity = chartData.some(
    (d) => d.requests > 0 || d.tokens > 0 || d.cost > 0
  );

  return (
    <Card className="lg:col-span-2">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-3">
        <div>
          <CardTitle>Usage Over Time</CardTitle>
          <CardDescription>Continuous timeline across the selected range</CardDescription>
        </div>
        <div className="inline-flex rounded-lg border border-border bg-secondary p-0.5 text-xs">
          {(
            [
              { id: "cost", label: "Spend ($)" },
              { id: "requests", label: "Requests" },
              { id: "tokens", label: "Tokens" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              aria-pressed={metric === opt.id}
              onClick={() => setMetric(opt.id)}
              className={`cursor-pointer rounded-md px-2.5 py-1 font-medium transition ${
                metric === opt.id
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </CardHeader>
      <CardContent>
        {chartData.length === 0 || !hasAnyActivity ? (
          <div className="flex h-60 items-center justify-center rounded-xl border border-dashed border-border text-xs text-muted-foreground">
            No usage data in this time range yet.
          </div>
        ) : (
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="bucket"
                  tick={{ fontSize: 11, fill: "#64748b" }}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={18}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: "#64748b" }}
                  axisLine={false}
                  tickLine={false}
                  allowDecimals={metric === "cost"}
                  tickFormatter={(v: number) =>
                    metric === "cost" ? `$${v.toFixed(4)}` : v.toLocaleString()
                  }
                />
                <Tooltip
                  cursor={{ fill: "#f1f5f9" }}
                  contentStyle={{
                    borderRadius: "10px",
                    border: "1px solid #e2e8f0",
                    fontSize: "12px",
                    boxShadow: "0 4px 16px rgba(15, 23, 42, 0.08)",
                  }}
                  formatter={(value) => {
                    const num = Number(value ?? 0);
                    if (metric === "cost") return [`$${num.toFixed(6)}`, "Spend"];
                    if (metric === "tokens") return [num.toLocaleString(), "Tokens"];
                    return [num.toLocaleString(), "Requests"];
                  }}
                />
                <Bar
                  dataKey={metric}
                  fill="#4f46e5"
                  radius={[5, 5, 0, 0]}
                  maxBarSize={28}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function ModelShareChart({ items }: { items: ModelShareItem[] }) {
  const pieData = items.map((item) => ({
    name: item.model,
    value: item.requests,
    cost: Number(item.costUsd) || 0,
  }));

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle>Model Share</CardTitle>
        <CardDescription>Request distribution by model</CardDescription>
      </CardHeader>
      <CardContent>
        {pieData.length === 0 ? (
          <div className="flex h-60 items-center justify-center rounded-xl border border-dashed border-border text-xs text-muted-foreground">
            No model activity yet.
          </div>
        ) : (
          <div className="flex h-60 flex-col justify-between">
            <div className="h-40 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={pieData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={40}
                    outerRadius={64}
                    paddingAngle={2}
                  >
                    {pieData.map((entry, idx) => (
                      <Cell
                        key={entry.name}
                        fill={CHART_COLORS[idx % CHART_COLORS.length]}
                      />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      borderRadius: "10px",
                      border: "1px solid #e2e8f0",
                      fontSize: "12px",
                    }}
                    formatter={(value) => [`${Number(value ?? 0)} reqs`, "Requests"]}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="space-y-1.5 overflow-y-auto text-xs">
              {pieData.slice(0, 4).map((entry, idx) => (
                <div key={entry.name} className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                    />
                    <span className="truncate font-mono text-[11px]">{entry.name}</span>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                    {entry.value} req
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
