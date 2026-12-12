import type { Metadata } from "next";
import { Suspense } from "react";
import { getT } from "@/lib/i18n/server";
import { AlertsScreen } from "@/components/alerts";
import { ListPageSkeleton } from "@/components/patterns";

// HOM-04 Alerts: `?kind=` and `?severity=` (repeatable), `assignee`, `due_before`, `include_snoozed=true` filter the list.
export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("home");
  return { title: t("alerts.title") };
}

export default function Page() {
  return (
    <Suspense fallback={<ListPageSkeleton />}>
      <AlertsScreen />
    </Suspense>
  );
}
