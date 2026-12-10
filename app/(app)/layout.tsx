import { AiAssistMount } from "@/components/ai-assist/purser-tab";
import { AppShell } from "@/components/shell/app-shell";
import { AiActivityAssist } from "@/components/ai-ops/activity/activity-feed";
import { PreloadNamespaces } from "@/lib/i18n";

/** #133: the assist panel (⌘J: Purser, AI activity) opens on demand; load its catalogues ahead of time, together. */
const SHELL_NAMESPACES = ["purser", "ai"] as const;

/** App shell: sidebar (≥ 900 px) or bottom tabs, glass top bar, assist panel, and the panel every screen renders into. */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <AppShell>
      <PreloadNamespaces namespaces={SHELL_NAMESPACES} />
      <AiActivityAssist />
      <AiAssistMount />
      {children}
    </AppShell>
  );
}
