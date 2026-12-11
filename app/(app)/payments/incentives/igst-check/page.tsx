// INC-04 IGST refund check
import type { Metadata } from "next";
import { Suspense } from "react";
import { IgstCheckScreen } from "@/components/money/incentives/igst-check-screen";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("proceeds");
  return { title: t("igstCheck.title") };
}

export default function Page() {
  return (
    <Suspense>
      <IgstCheckScreen />
    </Suspense>
  );
}
