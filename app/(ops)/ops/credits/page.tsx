import type { Metadata } from "next";
import { getT } from "@/lib/i18n/server";
import { RequestsScreen } from "@/components/ops/credits/requests-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("ops");
  return { title: t("credits.title") };
}

export default function Page() {
  return <RequestsScreen />;
}
