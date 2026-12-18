"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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

interface PricingRow {
  id: string;
  provider: string;
  model: string;
  inputCostPer1m: string;
  outputCostPer1m: string;
}

export function PricingPanel() {
  const router = useRouter();
  const [pricing, setPricing] = useState<PricingRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [prProvider, setPrProvider] = useState("openai");
  const [prModel, setPrModel] = useState("");
  const [prInputCost, setPrInputCost] = useState("");
  const [prOutputCost, setPrOutputCost] = useState("");

  const loadPricing = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/admin/pricing");
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      if (!res.ok) {
        setError("Failed to load model pricing.");
        return;
      }
      setPricing(((await res.json()) as { pricing: PricingRow[] }).pricing);
    } catch {
      setError("Network error while loading model pricing.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    loadPricing();
  }, [loadPricing]);

  async function handleSavePricing(e: React.FormEvent) {
    e.preventDefault();
    if (!prModel.trim()) {
      setFormError("Model ID is required.");
      return;
    }
    const inNum = Number(prInputCost);
    const outNum = Number(prOutputCost);
    if (Number.isNaN(inNum) || inNum < 0 || Number.isNaN(outNum) || outNum < 0) {
      setFormError("Input and output costs must be non-negative numbers.");
      return;
    }
    setSubmitting(true);
    setFormError("");
    try {
      const res = await fetch("/api/admin/pricing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: prProvider,
          model: prModel.trim(),
          inputCostPer1m: prInputCost,
          outputCostPer1m: prOutputCost,
        }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        setFormError(errData.error ?? "Failed to save model pricing.");
        return;
      }
      setPrModel("");
      setPrInputCost("");
      setPrOutputCost("");
      await loadPricing();
    } catch {
      setFormError("Network error while saving model pricing.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeletePricing(id: string) {
    setError("");
    try {
      const res = await fetch(`/api/admin/pricing?id=${id}`, { method: "DELETE" });
      if (!res.ok) {
        setError("Failed to delete model pricing.");
        return;
      }
      await loadPricing();
    } catch {
      setError("Network error while deleting model pricing.");
    }
  }

  return (
    <div className="space-y-6">
      {error && (
        <Alert variant="destructive" className="flex items-center justify-between gap-2">
          <span>{error}</span>
          <Button variant="outline" size="sm" onClick={loadPricing}>
            Retry
          </Button>
        </Alert>
      )}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle>Add or Update Model Pricing</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSavePricing} className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1">
                <Label htmlFor="pr-provider">Provider</Label>
                <Select value={prProvider} onValueChange={setPrProvider}>
                  <SelectTrigger id="pr-provider">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="openai">OpenAI</SelectItem>
                    <SelectItem value="anthropic">Anthropic</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="pr-model">Model ID</Label>
                <Input
                  id="pr-model"
                  placeholder="e.g. gpt-4o"
                  value={prModel}
                  onChange={(e) => setPrModel(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="pr-input">Input ($/1M tokens)</Label>
                <Input
                  id="pr-input"
                  type="number"
                  step="0.0001"
                  min="0"
                  placeholder="0.15"
                  value={prInputCost}
                  onChange={(e) => setPrInputCost(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="pr-output">Output ($/1M tokens)</Label>
                <Input
                  id="pr-output"
                  type="number"
                  step="0.0001"
                  min="0"
                  placeholder="0.60"
                  value={prOutputCost}
                  onChange={(e) => setPrOutputCost(e.target.value)}
                  required
                />
              </div>
            </div>

            {formError && <Alert variant="destructive">{formError}</Alert>}

            <Button type="submit" disabled={submitting}>
              <Plus className="h-3.5 w-3.5" />
              {submitting ? "Saving..." : "Save Model Pricing"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-5">
          <Table className="min-w-[460px]">
            <TableHeader>
              <TableRow>
                <TableHead>Provider</TableHead>
                <TableHead>Model</TableHead>
                <TableHead>Input ($/1M)</TableHead>
                <TableHead>Output ($/1M)</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pricing.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>
                    <Badge className="uppercase text-[10px]">{row.provider}</Badge>
                  </TableCell>
                  <TableCell className="font-mono">{row.model}</TableCell>
                  <TableCell className="font-mono">${Number(row.inputCostPer1m).toFixed(4)}</TableCell>
                  <TableCell className="font-mono">${Number(row.outputCostPer1m).toFixed(4)}</TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Delete pricing for ${row.model}`}
                      onClick={() => handleDeletePricing(row.id)}
                      className="hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
              {loading && pricing.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                    Loading model pricing...
                  </TableCell>
                </TableRow>
              )}
              {!loading && pricing.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                    No models configured yet. Add your models and token pricing above.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
