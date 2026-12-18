"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight,
  Download,
  FolderKanban,
  FolderPlus,
  KeyRound,
  Pencil,
  Search,
  Trash2,
} from "lucide-react";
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
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export interface ProjectWithStats {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  virtualKeyCount: number;
  requestCount: number;
  totalTokens: number;
  totalCostUsd: string;
}

function formatUsd(val: string | number | undefined) {
  const num = Number(val ?? 0);
  if (!Number.isFinite(num)) return "$0.0000";
  if (num > 0 && num < 0.01) return `$${num.toFixed(6)}`;
  return `$${num.toFixed(4)}`;
}

export function ProjectsPanel() {
  const router = useRouter();
  const [projects, setProjects] = useState<ProjectWithStats[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingProject, setEditingProject] = useState<ProjectWithStats | null>(null);
  const [deletingProject, setDeletingProject] = useState<ProjectWithStats | null>(null);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadProjects = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/admin/projects");
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      if (!res.ok) {
        setError("Failed to load projects.");
        return;
      }
      const data = (await res.json()) as { projects: ProjectWithStats[] };
      setProjects(data.projects);
    } catch {
      setError("Network error while loading projects.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  const filtered = projects.filter((p) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      p.name.toLowerCase().includes(q) ||
      (p.description ?? "").toLowerCase().includes(q)
    );
  });

  function openCreate() {
    setName("");
    setDescription("");
    setFormError("");
    setShowCreateModal(true);
  }

  function openEdit(project: ProjectWithStats) {
    setFormError("");
    setEditingProject(project);
    setName(project.name);
    setDescription(project.description ?? "");
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setFormError("Project name is required.");
      return;
    }
    setSubmitting(true);
    setFormError("");
    try {
      const res = await fetch("/api/admin/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), description: description.trim() }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        setFormError(errData.error ?? "Failed to create project.");
        return;
      }
      setShowCreateModal(false);
      await loadProjects();
    } catch {
      setFormError("Network error while creating project.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUpdate(e: React.FormEvent) {
    e.preventDefault();
    if (!editingProject || !name.trim()) {
      setFormError("Project name is required.");
      return;
    }
    setSubmitting(true);
    setFormError("");
    try {
      const res = await fetch("/api/admin/projects", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editingProject.id,
          name: name.trim(),
          description: description.trim() || null,
        }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        setFormError(errData.error ?? "Failed to update project.");
        return;
      }
      setEditingProject(null);
      await loadProjects();
    } catch {
      setFormError("Network error while updating project.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (!deletingProject) return;
    setSubmitting(true);
    setFormError("");
    try {
      const res = await fetch(`/api/admin/projects?id=${deletingProject.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        setFormError("Failed to delete project.");
        return;
      }
      setDeletingProject(null);
      await loadProjects();
    } catch {
      setFormError("Network error while deleting project.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              aria-label="Search projects"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search projects..."
              className="pl-8"
            />
          </div>

          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <Button
              variant="outline"
              disabled={loading || filtered.length === 0}
              title={filtered.length === 0 ? "No projects to export" : "Export project billing CSV"}
              onClick={() => window.location.assign("/api/admin/projects/export")}
              className="flex-1 sm:flex-initial"
            >
              <Download className="h-3.5 w-3.5" />
              Export Billing CSV
            </Button>
            <Button onClick={openCreate} className="flex-1 sm:flex-initial">
              <FolderPlus className="h-3.5 w-3.5" />
              New Project
            </Button>
          </div>
        </CardContent>
      </Card>

      {error && (
        <Alert variant="destructive" className="flex items-center justify-between gap-2">
          <span>{error}</span>
          <Button variant="outline" size="sm" onClick={loadProjects}>
            Retry
          </Button>
        </Alert>
      )}

      {/* Mobile Cards */}
      <div className="space-y-3 sm:hidden">
        {filtered.map((project) => (
          <Card key={project.id}>
            <CardContent className="p-4">
              <div className="flex items-start justify-between gap-2">
                <Link href={`/projects/${project.id}`} className="flex min-w-0 items-center gap-2.5">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
                    <FolderKanban className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold">{project.name}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      {project.description || "No description"}
                    </div>
                  </div>
                </Link>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label={`Edit ${project.name}`}
                    onClick={() => openEdit(project)}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label={`Delete ${project.name}`}
                    onClick={() => {
                      setFormError("");
                      setDeletingProject(project);
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2 border-t border-border pt-3 text-xs">
                <div>
                  <div className="text-[10px] text-muted-foreground">Keys</div>
                  <div className="font-mono font-medium">{project.virtualKeyCount}</div>
                </div>
                <div>
                  <div className="text-[10px] text-muted-foreground">Requests</div>
                  <div className="font-mono font-medium">
                    {project.requestCount.toLocaleString()}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-muted-foreground">Spend</div>
                  <div className="font-mono font-medium">{formatUsd(project.totalCostUsd)}</div>
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
        {!loading && filtered.length === 0 && (
          <Card>
            <CardContent className="p-6 text-center text-xs text-muted-foreground">
              No projects found.
            </CardContent>
          </Card>
        )}
      </div>

      {/* Desktop Projects Table */}
      <Card className="hidden sm:block">
        <CardContent className="p-5">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Project</TableHead>
                <TableHead>Virtual Keys</TableHead>
                <TableHead>Requests</TableHead>
                <TableHead>Tokens</TableHead>
                <TableHead>Total Spend</TableHead>
                <TableHead>Created</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((project) => (
                <TableRow key={project.id}>
                  <TableCell>
                    <Link
                      href={`/projects/${project.id}`}
                      className="group flex items-center gap-2.5"
                    >
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground transition group-hover:bg-primary group-hover:text-primary-foreground">
                        <FolderKanban className="h-3.5 w-3.5" />
                      </div>
                      <div>
                        <div className="inline-flex items-center gap-1 font-medium group-hover:underline">
                          {project.name}
                          <ArrowUpRight className="h-3 w-3 text-muted-foreground" />
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          {project.description || "No description"}
                        </div>
                      </div>
                    </Link>
                  </TableCell>
                  <TableCell>
                    <Link href={`/projects/${project.id}`}>
                      <Badge variant="secondary" className="gap-1 font-mono">
                        <KeyRound className="h-3 w-3" />
                        {project.virtualKeyCount}
                      </Badge>
                    </Link>
                  </TableCell>
                  <TableCell className="font-mono">{project.requestCount.toLocaleString()}</TableCell>
                  <TableCell className="font-mono">{project.totalTokens.toLocaleString()}</TableCell>
                  <TableCell className="font-mono font-medium">
                    {formatUsd(project.totalCostUsd)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">
                    {new Date(project.createdAt).toLocaleDateString()}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button
                        variant="outline"
                        size="icon"
                        aria-label={`Edit ${project.name}`}
                        onClick={() => openEdit(project)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="outline"
                        size="icon"
                        aria-label={`Delete ${project.name}`}
                        onClick={() => {
                          setFormError("");
                          setDeletingProject(project);
                        }}
                        className="hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
              {loading && filtered.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="py-8 text-center text-muted-foreground">
                    Loading projects...
                  </TableCell>
                </TableRow>
              )}
              {!loading && filtered.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="py-8 text-center text-muted-foreground">
                    No projects found.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Create Dialog */}
      <Dialog open={showCreateModal} onOpenChange={setShowCreateModal}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Project</DialogTitle>
            <DialogDescription>Group virtual keys and usage metrics by project.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreate} className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="create-project-name">Project Name</Label>
              <Input
                id="create-project-name"
                placeholder="e.g. Customer Support Bot"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="create-project-desc">Description</Label>
              <Input
                id="create-project-desc"
                placeholder="Optional description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            {formError && <Alert variant="destructive">{formError}</Alert>}
            <Button type="submit" disabled={submitting} className="w-full">
              {submitting ? "Creating..." : "Create Project"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Dialog */}
      <Dialog open={Boolean(editingProject)} onOpenChange={(o) => !o && setEditingProject(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Project</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleUpdate} className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="edit-project-name">Project Name</Label>
              <Input
                id="edit-project-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="edit-project-desc">Description</Label>
              <Input
                id="edit-project-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            {formError && <Alert variant="destructive">{formError}</Alert>}
            <Button type="submit" disabled={submitting} className="w-full">
              {submitting ? "Saving..." : "Save Changes"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={Boolean(deletingProject)} onOpenChange={(o) => !o && setDeletingProject(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete Project?</DialogTitle>
            <DialogDescription>
              Deleting <strong>{deletingProject?.name}</strong> will also delete its{" "}
              <strong>{deletingProject?.virtualKeyCount ?? 0}</strong> virtual{" "}
              {deletingProject?.virtualKeyCount === 1 ? "key" : "keys"}. Historical request logs
              will remain unassigned.
            </DialogDescription>
          </DialogHeader>
          {formError && <Alert variant="destructive">{formError}</Alert>}
          <div className="mt-2 flex justify-end gap-2">
            <Button
              variant="outline"
              disabled={submitting}
              onClick={() => setDeletingProject(null)}
            >
              Cancel
            </Button>
            <Button variant="destructive" disabled={submitting} onClick={handleDelete}>
              {submitting ? "Deleting..." : "Delete Project"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
