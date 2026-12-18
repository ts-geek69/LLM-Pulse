import { redirect } from "next/navigation";
import { isAdminAuthenticated } from "@/lib/auth";
import { AppShell } from "@/modules/layout/AppShell";
import { RequestLogsPanel } from "@/modules/logs/RequestLogsPanel";

export const dynamic = "force-dynamic";

export default async function LogsPage() {
  if (!(await isAdminAuthenticated())) {
    redirect("/login");
  }

  return (
    <AppShell
      title="Request Logs"
      subtitle="Search prompts, filter by provider/status/key, and inspect full payloads"
    >
      <RequestLogsPanel />
    </AppShell>
  );
}
