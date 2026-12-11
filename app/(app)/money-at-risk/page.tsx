import type { Metadata } from "next";
import { Suspense } from "react";
import { getT } from "@/lib/i18n/server";
import { MoneyAtRiskScreen } from "@/components/money-at-risk";
import { ListPageSkeleton } from "@/components/patterns";

// HOM-04 Money at risk: `?kind=` (repeatable) filters the list.
export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("home");
  return { title: t("moneyAtRisk.title") };
}

export default function Page() {
  return (
    <Suspense fallback={<ListPageSkeleton />}>
      <MoneyAtRiskScreen />
    </Suspense>
  );
}
