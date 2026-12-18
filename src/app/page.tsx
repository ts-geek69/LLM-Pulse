import { redirect } from "next/navigation";
import { isAdminAuthenticated } from "@/lib/auth";
import { AppShell } from "@/modules/layout/AppShell";
import { OverviewPageClient } from "@/modules/overview/OverviewPageClient";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  if (!(await isAdminAuthenticated())) {
    redirect("/login");
  }

  return (
    <AppShell
      title="Overview"
      subtitle="Real-time AI spend, token consumption, and latency"
    >
      <OverviewPageClient />
    </AppShell>
  );
}
