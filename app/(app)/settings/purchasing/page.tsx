import type { Metadata } from "next";
import { getT } from "@/lib/i18n/server";
import { PurchasingScreen } from "@/components/settings/purchasing/purchasing-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("purchasing-settings");
  return { title: t("title") };
}

export default function Page() {
  return <PurchasingScreen />;
}
