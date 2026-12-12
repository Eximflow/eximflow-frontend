import type { Metadata } from "next";
import { getT } from "@/lib/i18n/server";
import { HolidaysScreen } from "@/components/settings/holidays/holidays-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("settings");
  return { title: t("sections.holidays.label") };
}

export default function Page() {
  return <HolidaysScreen />;
}
