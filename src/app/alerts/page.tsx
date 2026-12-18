import { AppShell } from "@/modules/layout/AppShell";
import { AlertsPanel } from "@/modules/alerts/AlertsPanel";

export default function AlertsPage() {
  return (
    <AppShell
      title="Budget & Error Alerts"
      subtitle="Configure Slack, Discord, and webhook notifications for spend thresholds and upstream errors"
    >
      <AlertsPanel />
    </AppShell>
  );
}
