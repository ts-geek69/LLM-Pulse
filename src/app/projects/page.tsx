import { redirect } from "next/navigation";
import { isAdminAuthenticated } from "@/lib/auth";
import { AppShell } from "@/modules/layout/AppShell";
import { ProjectsPanel } from "@/modules/projects/ProjectsPanel";

export const dynamic = "force-dynamic";

export default async function ProjectsPage() {
  if (!(await isAdminAuthenticated())) {
    redirect("/login");
  }

  return (
    <AppShell
      title="Projects"
      subtitle="Organize chatbots and apps, track per-project spend, and manage project keys"
    >
      <ProjectsPanel />
    </AppShell>
  );
}
