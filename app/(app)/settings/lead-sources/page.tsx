import type { Metadata } from "next";
import { getT } from "@/lib/i18n/server";
import { LeadSourcesScreen } from "@/components/settings/lead-sources/lead-sources-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("settings");
  return { title: t("leadSources.title") };
}

export default function Page() {
  return <LeadSourcesScreen />;
}
