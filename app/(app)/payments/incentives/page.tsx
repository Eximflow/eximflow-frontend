import { DemoClaim } from "@/components/reports/demo-record";
// INC-01 Incentives
import type { Metadata } from "next";
import { Suspense } from "react";
import { IncentivesScreen } from "@/components/money/incentives/incentives-screen";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("proceeds");
  return { title: t("incentive.title") };
}

export default function Page() {
  return (
    <Suspense>
      <DemoClaim>
        <IncentivesScreen />
      </DemoClaim>
    </Suspense>
  );
}
