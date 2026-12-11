import type { Metadata } from "next";
import { Suspense } from "react";
import { getT } from "@/lib/i18n/server";
import { OwnerDashboardScreen } from "@/components/dashboard/owner";
import { ListPageSkeleton } from "@/components/patterns";

// HOM-04 Owner dashboard
export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("home");
  return { title: t("owner.title") };
}

export default function Page() {
  return (
    <Suspense fallback={<ListPageSkeleton />}>
      <OwnerDashboardScreen />
    </Suspense>
  );
}
