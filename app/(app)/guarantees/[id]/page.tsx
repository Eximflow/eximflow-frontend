// GTE-02 Guarantee record
import type { Metadata } from "next";
import { getT } from "@/lib/i18n/server";
import { GuaranteeRecord } from "@/components/guarantees/guarantee-record";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("lc");
  return { title: t("guarantees.record.noun") };
}

export default async function Page(props: PageProps<"/guarantees/[id]">) {
  const { id } = await props.params;
  return <GuaranteeRecord id={decodeURIComponent(id)} />;
}
