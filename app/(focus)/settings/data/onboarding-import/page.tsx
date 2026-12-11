import type { Metadata } from "next";
import { getT } from "@/lib/i18n/server";
import { BatchesScreen } from "@/components/onboarding-import/batches-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("onboarding");
  return { title: t("onboardingImport.title") };
}

export default function Page() {
  return <BatchesScreen />;
}
