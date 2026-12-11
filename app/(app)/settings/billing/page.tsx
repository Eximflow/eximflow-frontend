import type { Metadata } from "next";
import { getT } from "@/lib/i18n/server";
import { CreditsScreen } from "@/components/settings/credits/credits-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("settings");
  return { title: t("sections.billing.label") };
}

export default function Page() {
  return <CreditsScreen />;
}
