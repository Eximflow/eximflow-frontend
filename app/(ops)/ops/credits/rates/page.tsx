import type { Metadata } from "next";
import { getT } from "@/lib/i18n/server";
import { RatesScreen } from "@/components/ops/credits/rates-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("ops");
  return { title: t("credits.rates.title") };
}

export default function Page() {
  return <RatesScreen />;
}
