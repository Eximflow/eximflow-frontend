// RLS-01 Export proceeds countdown
import type { Metadata } from "next";
import { Suspense } from "react";
import { CountdownScreen } from "@/components/money/proceeds/countdown-screen";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("proceeds");
  return { title: t("countdown.title") };
}

export default function Page() {
  return (
    <Suspense>
      <CountdownScreen />
    </Suspense>
  );
}
