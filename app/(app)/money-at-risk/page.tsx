import type { Metadata } from "next";
import { Suspense } from "react";
import { getT } from "@/lib/i18n/server";
import { MoneyAtRiskViews } from "@/components/money-at-risk/government/view-switch"; // #354: the view switch and `?view=government`
import { ListPageSkeleton } from "@/components/patterns";

// HOM-04 Money at risk: `?kind=` (repeatable) filters the list; `?view=government` shows what the government owes (`?group=`).
export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("home");
  return { title: t("moneyAtRisk.title") };
}

export default function Page() {
  return (
    <Suspense fallback={<ListPageSkeleton />}>
      <MoneyAtRiskViews />
    </Suspense>
  );
}
