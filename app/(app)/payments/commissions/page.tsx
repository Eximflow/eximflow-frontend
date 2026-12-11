// AGT-02 Commissions payable
import type { Metadata } from "next";
import { Suspense } from "react";
import { ListPageSkeleton } from "@/components/patterns";
import { CommissionsScreen } from "@/components/money/commissions/commissions-screen";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("money");
  return { title: t("commissions.title") };
}

export default function Page() {
  return (
    <Suspense fallback={<ListPageSkeleton />}>
      <CommissionsScreen />
    </Suspense>
  );
}
