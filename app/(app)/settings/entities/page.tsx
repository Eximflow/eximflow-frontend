import type { Metadata } from "next";
import { getT } from "@/lib/i18n/server";
import { EntitiesScreen } from "@/components/settings/entities/entities-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("entities");
  return { title: t("title") };
}

export default function Page() {
  return <EntitiesScreen />;
}
