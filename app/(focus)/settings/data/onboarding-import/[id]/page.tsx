import type { Metadata } from "next";
import { getT } from "@/lib/i18n/server";
import { BatchScreen } from "@/components/onboarding-import/batch-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("onboarding");
  return { title: t("onboardingImport.title") };
}

export default async function Page(props: PageProps<"/settings/data/onboarding-import/[id]">) {
  const { id } = await props.params;
  return <BatchScreen id={id} />;
}
