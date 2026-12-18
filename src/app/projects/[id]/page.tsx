import { redirect } from "next/navigation";
import { isAdminAuthenticated } from "@/lib/auth";
import { AppShell } from "@/modules/layout/AppShell";
import { ProjectDetailPanel } from "@/modules/projects/ProjectDetailPanel";

export const dynamic = "force-dynamic";

export default async function ProjectDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  if (!(await isAdminAuthenticated())) {
    redirect("/login");
  }

  const { id } = await params;

  return (
    <AppShell
      title="Project Details"
      subtitle="View virtual keys, spend, and recent requests for this project"
    >
      <ProjectDetailPanel projectId={id} />
    </AppShell>
  );
}
