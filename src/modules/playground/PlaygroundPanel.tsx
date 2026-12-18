"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Bot, Columns2, Play, Sparkles } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

interface VirtualKeyOption {
  id: string;
  name: string;
  keyPrefix: string;
  hasEncryptedKey: boolean;
  isActive: boolean;
}

interface PricingOption {
  provider: string;
  model: string;
  inputCostPer1m: string;
  outputCostPer1m: string;
}

interface RunResult {
  output: string;
  error: string;
  meta: {
    status: number;
    latencyMs: number;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    costUsd: number;
  } | null;
}

const EMPTY_RESULT: RunResult = { output: "", error: "", meta: null };

function estimateCost(
  model: string,
  inputTokens: number,
  outputTokens: number,
  pricing: PricingOption[]
): number {
  const matched =
    pricing.find((p) => p.model === model) ??
    pricing
      .filter((p) => model.startsWith(p.model))
      .sort((a, b) => b.model.length - a.model.length)[0];
  if (!matched) return 0;
  return (
    (inputTokens / 1_000_000) * Number(matched.inputCostPer1m) +
    (outputTokens / 1_000_000) * Number(matched.outputCostPer1m)
  );
}

function formatUsd(val: number) {
  if (!Number.isFinite(val) || val === 0) return "$0.0000";
  if (val < 0.01) return `$${val.toFixed(6)}`;
  return `$${val.toFixed(4)}`;
}

export function PlaygroundPanel() {
  const router = useRouter();
  const [virtualKeys, setVirtualKeys] = useState<VirtualKeyOption[]>([]);
  const [models, setModels] = useState<PricingOption[]>([]);
  const [loadingInit, setLoadingInit] = useState(true);
  const [initError, setInitError] = useState("");

  const [mode, setMode] = useState<"single" | "compare">("single");
  const [selectedKeyId, setSelectedKeyId] = useState("");
  const [modelA, setModelA] = useState("gpt-4o-mini");
  const [modelB, setModelB] = useState("claude-3-5-haiku-20241022");
  const [prompt, setPrompt] = useState("Say hello in one short sentence.");
  const [stream, setStream] = useState(true);

  const [running, setRunning] = useState(false);
  const [resultA, setResultA] = useState<RunResult>(EMPTY_RESULT);
  const [resultB, setResultB] = useState<RunResult>(EMPTY_RESULT);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    const qModel = sp.get("model");
    const qPrompt = sp.get("prompt");
    if (qModel) setModelA(qModel);
    if (qPrompt) setPrompt(qPrompt);
  }, []);

  useEffect(() => {
    setLoadingInit(true);
    setInitError("");
    Promise.all([fetch("/api/admin/virtual-keys"), fetch("/api/admin/pricing")])
      .then(async ([vkRes, prRes]) => {
        if (vkRes.status === 401 || prRes.status === 401) {
          router.push("/login");
          return;
        }
        if (!vkRes.ok || !prRes.ok) {
          setInitError("Failed to load virtual keys or models.");
          return;
        }
        const vkData = (await vkRes.json()) as { virtualKeys: VirtualKeyOption[] };
        const usable = vkData.virtualKeys.filter((k) => k.isActive && k.hasEncryptedKey);
        setVirtualKeys(usable);
        if (usable[0]) setSelectedKeyId(usable[0].id);

        const prData = (await prRes.json()) as { pricing: PricingOption[] };
        setModels(prData.pricing);
        const hasUrlModel =
          typeof window !== "undefined" &&
          Boolean(new URLSearchParams(window.location.search).get("model"));
        if (!hasUrlModel && prData.pricing[0]) setModelA(prData.pricing[0].model);
        if (prData.pricing[1]) setModelB(prData.pricing[1].model);
      })
      .catch(() => {
        setInitError("Network error while loading Playground.");
      })
      .finally(() => {
        setLoadingInit(false);
      });
  }, [router]);

  async function runSingleTarget(
    rawKey: string,
    targetModel: string,
    setResult: React.Dispatch<React.SetStateAction<RunResult>>
  ) {
    const startedAt = Date.now();
    try {
      const res = await fetch("/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${rawKey}`,
        },
        body: JSON.stringify({
          model: targetModel,
          stream,
          messages: [{ role: "user", content: prompt.trim() }],
        }),
      });

      if (!res.ok) {
        const errText = await res.text();
        setResult({
          output: "",
          error: `HTTP ${res.status}: ${errText}`,
          meta: {
            status: res.status,
            latencyMs: Date.now() - startedAt,
            inputTokens: 0,
            outputTokens: 0,
            totalTokens: 0,
            costUsd: 0,
          },
        });
        return;
      }

      let inputTokens = 0;
      let outputTokens = 0;
      let totalTokens = 0;

      if (stream && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith("data:")) continue;
            const dataStr = trimmed.slice(5).trim();
            if (dataStr === "[DONE]") continue;
            try {
              const chunk = JSON.parse(dataStr) as {
                choices?: Array<{ delta?: { content?: string } }>;
                usage?: {
                  prompt_tokens?: number;
                  completion_tokens?: number;
                  total_tokens?: number;
                };
              };
              const delta = chunk.choices?.[0]?.delta?.content;
              if (delta) {
                setResult((prev) => ({ ...prev, output: prev.output + delta }));
              }
              if (chunk.usage) {
                inputTokens = chunk.usage.prompt_tokens ?? inputTokens;
                outputTokens = chunk.usage.completion_tokens ?? outputTokens;
                totalTokens = chunk.usage.total_tokens ?? inputTokens + outputTokens;
              }
            } catch {
              // Ignore partial JSON
            }
          }
        }
      } else {
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
          usage?: {
            prompt_tokens?: number;
            completion_tokens?: number;
            total_tokens?: number;
          };
        };
        inputTokens = data.usage?.prompt_tokens ?? 0;
        outputTokens = data.usage?.completion_tokens ?? 0;
        totalTokens = data.usage?.total_tokens ?? inputTokens + outputTokens;
        setResult((prev) => ({
          ...prev,
          output: data.choices?.[0]?.message?.content ?? JSON.stringify(data, null, 2),
        }));
      }

      const latencyMs = Date.now() - startedAt;
      const costUsd = estimateCost(targetModel, inputTokens, outputTokens, models);
      setResult((prev) => ({
        ...prev,
        meta: {
          status: res.status,
          latencyMs,
          inputTokens,
          outputTokens,
          totalTokens,
          costUsd,
        },
      }));
    } catch (err) {
      setResult({
        output: "",
        error: err instanceof Error ? err.message : "Request failed",
        meta: null,
      });
    }
  }

  async function handleRun(e: React.FormEvent) {
    e.preventDefault();
    const targetId = selectedKeyId || virtualKeys[0]?.id;
    if (!targetId) {
      setResultA({ ...EMPTY_RESULT, error: "Please issue an active virtual key first in API Keys." });
      return;
    }
    if (!prompt.trim()) {
      setResultA({ ...EMPTY_RESULT, error: "Prompt cannot be empty." });
      return;
    }
    if (!modelA.trim() || (mode === "compare" && !modelB.trim())) {
      setResultA({ ...EMPTY_RESULT, error: "Please specify model ID(s)." });
      return;
    }

    setRunning(true);
    setResultA(EMPTY_RESULT);
    setResultB(EMPTY_RESULT);

    try {
      const keyRes = await fetch(`/api/admin/virtual-keys?revealId=${targetId}`);
      if (!keyRes.ok) {
        setResultA({ ...EMPTY_RESULT, error: "Could not reveal virtual key." });
        return;
      }
      const { rawKey } = (await keyRes.json()) as { rawKey: string };

      if (mode === "single") {
        await runSingleTarget(rawKey, modelA.trim(), setResultA);
      } else {
        await Promise.allSettled([
          runSingleTarget(rawKey, modelA.trim(), setResultA),
          runSingleTarget(rawKey, modelB.trim(), setResultB),
        ]);
      }
    } finally {
      setRunning(false);
    }
  }

  function renderResponseCard(title: string, targetModel: string, res: RunResult) {
    return (
      <Card className="flex min-w-0 flex-col">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-3">
          <div className="flex min-w-0 items-center gap-2">
            <Bot className="h-4 w-4 shrink-0 text-primary" />
            <CardTitle className="truncate">
              {title}{" "}
              <span className="font-mono text-xs font-normal text-muted-foreground">
                ({targetModel})
              </span>
            </CardTitle>
          </div>
          {res.meta && (
            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
              <Badge variant={res.meta.status < 400 ? "success" : "destructive"}>
                HTTP {res.meta.status} • {res.meta.latencyMs} ms
              </Badge>
              {res.meta.totalTokens > 0 && (
                <Badge variant="secondary">
                  {res.meta.totalTokens} tok • {formatUsd(res.meta.costUsd)}
                </Badge>
              )}
            </div>
          )}
        </CardHeader>

        <CardContent className="flex flex-1 flex-col">
          {res.error && (
            <Alert variant="destructive" className="mb-3">
              {res.error}
            </Alert>
          )}
          <pre className="min-h-[220px] flex-1 overflow-auto whitespace-pre-wrap rounded-xl border border-border bg-muted/40 p-4 text-xs">
            {res.output || (running ? "Waiting for tokens..." : "Response will appear here.")}
          </pre>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {initError && <Alert variant="destructive">{initError}</Alert>}

      <div className={mode === "single" ? "grid grid-cols-1 gap-6 lg:grid-cols-2" : "space-y-6"}>
        <Card className="min-w-0">
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                  <Sparkles className="h-3.5 w-3.5" />
                </div>
                <div>
                  <CardTitle>AI Proxy Playground</CardTitle>
                  <CardDescription>
                    Test virtual keys and models directly through{" "}
                    <code className="rounded bg-muted px-1 py-0.5">/v1/chat/completions</code>
                  </CardDescription>
                </div>
              </div>

              <div className="inline-flex rounded-lg border border-border bg-secondary p-0.5 text-xs">
                <button
                  type="button"
                  aria-pressed={mode === "single"}
                  onClick={() => setMode("single")}
                  className={`rounded-md px-2.5 py-1 font-medium transition cursor-pointer ${
                    mode === "single"
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Single
                </button>
                <button
                  type="button"
                  aria-pressed={mode === "compare"}
                  onClick={() => setMode("compare")}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition cursor-pointer ${
                    mode === "compare"
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Columns2 className="h-3 w-3" />
                  Compare (A vs B)
                </button>
              </div>
            </div>
          </CardHeader>

          <CardContent>
            <form onSubmit={handleRun} className="space-y-4">
              <div className="space-y-1">
                <Label htmlFor="pg-virtual-key">Virtual Key</Label>
                <Select
                  value={selectedKeyId || virtualKeys[0]?.id || "__none__"}
                  onValueChange={(v) => setSelectedKeyId(v === "__none__" ? "" : v)}
                  disabled={loadingInit || virtualKeys.length === 0}
                >
                  <SelectTrigger id="pg-virtual-key">
                    <SelectValue
                      placeholder={
                        loadingInit ? "Loading keys..." : "No active copyable keys found"
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {virtualKeys.length === 0 ? (
                      <SelectItem value="__none__">No active copyable keys found</SelectItem>
                    ) : (
                      virtualKeys.map((k) => (
                        <SelectItem key={k.id} value={k.id}>
                          {k.name} ({k.keyPrefix})
                        </SelectItem>
                      ))
                    )}
                  </SelectContent>
                </Select>
              </div>

              <div className={mode === "compare" ? "grid grid-cols-1 gap-3 sm:grid-cols-2" : ""}>
                <div className="space-y-1">
                  <Label htmlFor="pg-model">{mode === "compare" ? "Model A" : "Model"}</Label>
                  {models.length > 0 ? (
                    <Select value={modelA} onValueChange={setModelA}>
                      <SelectTrigger id="pg-model">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {models.map((m) => (
                          <SelectItem key={`a-${m.provider}-${m.model}`} value={m.model}>
                            [{m.provider.toUpperCase()}] {m.model}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      id="pg-model"
                      value={modelA}
                      onChange={(e) => setModelA(e.target.value)}
                      placeholder="Enter model ID (e.g. gpt-4o-mini)"
                      required
                    />
                  )}
                </div>

                {mode === "compare" && (
                  <div className="space-y-1">
                    <Label htmlFor="pg-model-b">Model B</Label>
                    {models.length > 0 ? (
                      <Select value={modelB} onValueChange={setModelB}>
                        <SelectTrigger id="pg-model-b">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {models.map((m) => (
                            <SelectItem key={`b-${m.provider}-${m.model}`} value={m.model}>
                              [{m.provider.toUpperCase()}] {m.model}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      <Input
                        id="pg-model-b"
                        value={modelB}
                        onChange={(e) => setModelB(e.target.value)}
                        placeholder="Enter model ID (e.g. claude-3-5-haiku-20241022)"
                        required
                      />
                    )}
                  </div>
                )}
              </div>

              <div className="space-y-1">
                <Label htmlFor="pg-prompt">Prompt</Label>
                <Textarea
                  id="pg-prompt"
                  rows={4}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  required
                />
              </div>

              <div className="flex items-center gap-2">
                <Checkbox
                  id="pg-stream"
                  checked={stream}
                  onCheckedChange={(c) => setStream(c === true)}
                />
                <Label htmlFor="pg-stream">Stream response (SSE)</Label>
              </div>

              <Button
                type="submit"
                disabled={running || loadingInit || virtualKeys.length === 0}
              >
                <Play className="h-3.5 w-3.5" />
                {running
                  ? "Running..."
                  : mode === "compare"
                  ? "Compare Both Models"
                  : "Send Test Request"}
              </Button>
            </form>
          </CardContent>
        </Card>

        {mode === "single" ? (
          renderResponseCard("AI Response", modelA, resultA)
        ) : (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {renderResponseCard("Model A", modelA, resultA)}
            {renderResponseCard("Model B", modelB, resultB)}
          </div>
        )}
      </div>
    </div>
  );
}
