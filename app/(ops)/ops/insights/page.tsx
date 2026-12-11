import type { Metadata } from "next";
import { getT } from "@/lib/i18n/server";
import { InsightsScreen } from "@/components/ops/insights/insights-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("ops");
  return { title: t("insights.title") };
}

export default function Page() {
  return <InsightsScreen />;
}
