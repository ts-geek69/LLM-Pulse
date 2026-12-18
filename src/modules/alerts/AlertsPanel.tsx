"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Trash2,
} from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

type AlertEvent = "budget_80" | "budget_100" | "upstream_error";

interface AlertWebhookRow {
  id: string;
  name: string;
  url: string;
  events: AlertEvent[];
  isActive: boolean;
  lastTriggeredAt: string | null;
  createdAt: string;
}

const EVENT_OPTIONS: { id: AlertEvent; label: string; description: string }[] = [
  {
    id: "budget_80",
    label: "80% Budget Warning",
    description: "Fires once when a virtual key crosses 80% of its USD cap.",
  },
  {
    id: "budget_100",
    label: "100% Budget Reached",
    description: "Fires once when a virtual key reaches or exceeds 100% of its cap.",
  },
  {
    id: "upstream_error",
    label: "Upstream 5xx Error",
    description: "Fires when an upstream LLM provider returns a 5xx server error.",
  },
];

export function AlertsPanel() {
  const [webhooks, setWebhooks] = useState<AlertWebhookRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [events, setEvents] = useState<AlertEvent[]>([
    "budget_80",
    "budget_100",
    "upstream_error",
  ]);
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);

  const loadWebhooks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/webhooks");
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to load webhooks");
        return;
      }
      setWebhooks(data.webhooks ?? []);
    } catch {
      setError("Network error while loading webhooks");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadWebhooks();
  }, [loadWebhooks]);

  function openCreateDialog() {
    setEditingId(null);
    setName("");
    setUrl("");
    setEvents(["budget_80", "budget_100", "upstream_error"]);
    setError(null);
    setDialogOpen(true);
  }

  function openEditDialog(row: AlertWebhookRow) {
    setEditingId(row.id);
    setName(row.name);
    setUrl(row.url);
    setEvents(row.events?.length ? row.events : ["budget_80", "budget_100", "upstream_error"]);
    setError(null);
    setDialogOpen(true);
  }

  function toggleEvent(evt: AlertEvent, checked: boolean) {
    setEvents((prev) => {
      if (checked) return prev.includes(evt) ? prev : [...prev, evt];
      return prev.filter((item) => item !== evt);
    });
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (events.length === 0) {
      setError("Select at least one alert event.");
      return;
    }

    setSaving(true);
    setError(null);
    setNotice(null);

    try {
      const method = editingId ? "PATCH" : "POST";
      const payload = editingId
        ? { id: editingId, name, url, events }
        : { name, url, events };

      const res = await fetch("/api/admin/webhooks", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to save webhook");
        return;
      }

      setDialogOpen(false);
      setNotice(editingId ? "Webhook updated." : "Webhook created.");
      await loadWebhooks();
    } catch {
      setError("Network error while saving webhook");
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(row: AlertWebhookRow) {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/webhooks", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: row.id, isActive: !row.isActive }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to update webhook status");
        return;
      }
      await loadWebhooks();
    } catch {
      setError("Network error while updating webhook");
    }
  }

  async function handleTest(row: AlertWebhookRow) {
    setTestingId(row.id);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/webhooks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test", id: row.id }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Test delivery failed");
        return;
      }
      setNotice(`Test notification sent to "${row.name}".`);
      await loadWebhooks();
    } catch {
      setError("Network error while sending test alert");
    } finally {
      setTestingId(null);
    }
  }

  async function handleDelete(row: AlertWebhookRow) {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/webhooks?id=${encodeURIComponent(row.id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to delete webhook");
        return;
      }
      setNotice(`Deleted webhook "${row.name}".`);
      await loadWebhooks();
    } catch {
      setError("Network error while deleting webhook");
    }
  }

  return (
    <div className="space-y-6">
      {error && (
        <Alert className="flex items-center gap-2 border-red-200 bg-red-50 text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span className="text-sm">{error}</span>
        </Alert>
      )}

      {notice && (
        <Alert className="flex items-center gap-2 border-emerald-200 bg-emerald-50 text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span className="text-sm">{notice}</span>
        </Alert>
      )}

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Bell className="h-4 w-4 text-primary" />
              Webhook Destinations
            </CardTitle>
            <CardDescription>
              Send real-time notifications to Slack, Discord, or custom HTTP endpoints on budget thresholds and upstream 5xx errors.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={loadWebhooks} disabled={loading}>
              <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            <Button size="sm" onClick={openCreateDialog}>
              <Plus className="mr-1.5 h-4 w-4" />
              Add Webhook
            </Button>
          </div>
        </CardHeader>

        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Endpoint</TableHead>
                  <TableHead>Subscribed Events</TableHead>
                  <TableHead>Last Triggered</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {webhooks.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="py-10 text-center text-sm text-muted-foreground">
                      {loading
                        ? "Loading alert webhooks..."
                        : "No webhooks configured yet. Click \"Add Webhook\" to receive budget and error alerts."}
                    </TableCell>
                  </TableRow>
                ) : (
                  webhooks.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell className="font-medium text-foreground">{row.name}</TableCell>
                      <TableCell className="max-w-[260px] truncate font-mono text-xs text-muted-foreground">
                        {row.url}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {row.events.map((evt) => (
                            <Badge key={evt} variant="secondary" className="text-[11px]">
                              {evt === "budget_80"
                                ? "80% Cap"
                                : evt === "budget_100"
                                ? "100% Cap"
                                : "5xx Error"}
                            </Badge>
                          ))}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {row.lastTriggeredAt
                          ? new Date(row.lastTriggeredAt).toLocaleString()
                          : "Never"}
                      </TableCell>
                      <TableCell>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2"
                          onClick={() => handleToggleActive(row)}
                        >
                          <Badge
                            variant={row.isActive ? "default" : "outline"}
                            className={
                              row.isActive
                                ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200"
                                : "text-muted-foreground"
                            }
                          >
                            {row.isActive ? "Active" : "Paused"}
                          </Badge>
                        </Button>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleTest(row)}
                            disabled={testingId === row.id}
                          >
                            <Send className="mr-1.5 h-3.5 w-3.5" />
                            {testingId === row.id ? "Sending..." : "Send Test"}
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Edit ${row.name}`}
                            onClick={() => openEditDialog(row)}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Delete ${row.name}`}
                            className="text-red-600 hover:bg-red-50 hover:text-red-700"
                            onClick={() => handleDelete(row)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingId ? "Edit Alert Webhook" : "Add Alert Webhook"}</DialogTitle>
            <DialogDescription>
              Compatible with Slack Incoming Webhooks, Discord Webhooks, and custom JSON receivers.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="webhook-name">Webhook Name</Label>
              <Input
                id="webhook-name"
                placeholder="e.g. Engineering Slack #llm-alerts"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="webhook-url">Destination URL</Label>
              <Input
                id="webhook-url"
                type="url"
                placeholder="https://hooks.slack.com/services/..."
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                required
              />
            </div>

            <div className="space-y-2.5">
              <Label>Trigger Events</Label>
              <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3">
                {EVENT_OPTIONS.map((opt) => {
                  const checked = events.includes(opt.id);
                  return (
                    <label
                      key={opt.id}
                      className="flex cursor-pointer items-start gap-2.5 text-sm"
                    >
                      <Checkbox
                        checked={checked}
                        onCheckedChange={(val) => toggleEvent(opt.id, Boolean(val))}
                        className="mt-0.5"
                      />
                      <div>
                        <div className="font-medium text-foreground">{opt.label}</div>
                        <div className="text-xs text-muted-foreground">{opt.description}</div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? "Saving..." : editingId ? "Save Changes" : "Create Webhook"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
