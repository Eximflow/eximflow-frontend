import type { Metadata } from "next";
import { getT } from "@/lib/i18n/server";
import { SignupsScreen } from "@/components/ops/signups/signups-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("ops");
  return { title: t("signups.title") };
}

export default function Page() {
  return <SignupsScreen />;
}
