import type { Metadata } from "next";
import { Suspense } from "react";
import { ListPageSkeleton } from "@/components/patterns";
import { DemandScreen } from "@/components/purchasing/demand-screen";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("purchasing");
  return { title: t("demand.title") };
}

export default function Page() {
  return (
    <Suspense fallback={<ListPageSkeleton />}>
      <DemandScreen />
    </Suspense>
  );
}
