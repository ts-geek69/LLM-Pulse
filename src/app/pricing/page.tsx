import { redirect } from "next/navigation";
import { isAdminAuthenticated } from "@/lib/auth";
import { AppShell } from "@/modules/layout/AppShell";
import { PricingPanel } from "@/modules/pricing/PricingPanel";

export const dynamic = "force-dynamic";

export default async function PricingPage() {
  if (!(await isAdminAuthenticated())) {
    redirect("/login");
  }

  return (
    <AppShell
      title="Model Pricing"
      subtitle="Configure USD cost per 1M input and output tokens"
    >
      <PricingPanel />
    </AppShell>
  );
}
