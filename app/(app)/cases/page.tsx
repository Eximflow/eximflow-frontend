// CASE-01 Cases
import type { Metadata } from "next";
import { Suspense } from "react";
import { ListPageSkeleton } from "@/components/patterns";
import { CasesScreen } from "@/components/cases/cases-screen";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("inbox");
  return { title: t("cases.title") };
}

export default function Page() {
  return (
    <Suspense fallback={<ListPageSkeleton />}>
      <CasesScreen />
    </Suspense>
  );
}
