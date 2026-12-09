// CASE-02 Case record
import type { Metadata } from "next";
import { getT } from "@/lib/i18n/server";
import { CaseScreen } from "@/components/cases/case-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("inbox");
  return { title: t("cases.record.screen") };
}

export default async function Page(props: PageProps<"/cases/[id]">) {
  const { id } = await props.params;
  return <CaseScreen id={decodeURIComponent(id)} />;
}
