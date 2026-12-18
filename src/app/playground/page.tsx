import { redirect } from "next/navigation";
import { isAdminAuthenticated } from "@/lib/auth";
import { AppShell } from "@/modules/layout/AppShell";
import { PlaygroundPanel } from "@/modules/playground/PlaygroundPanel";

export const dynamic = "force-dynamic";

export default async function PlaygroundPage() {
  if (!(await isAdminAuthenticated())) {
    redirect("/login");
  }

  return (
    <AppShell
      title="AI Playground"
      subtitle="Send test requests through your proxy directly from the browser"
    >
      <PlaygroundPanel />
    </AppShell>
  );
}
