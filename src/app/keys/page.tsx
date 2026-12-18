import { redirect } from "next/navigation";
import { isAdminAuthenticated } from "@/lib/auth";
import { AppShell } from "@/modules/layout/AppShell";
import { ApiKeysPanel } from "@/modules/api-keys/ApiKeysPanel";

export const dynamic = "force-dynamic";

export default async function KeysPage() {
  if (!(await isAdminAuthenticated())) {
    redirect("/login");
  }

  return (
    <AppShell
      title="API Keys & Vault"
      subtitle="Manage upstream provider keys and issue copyable virtual keys for your apps"
    >
      <ApiKeysPanel />
    </AppShell>
  );
}
