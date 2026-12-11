// RET-02 Return record
import type { Metadata } from "next";
import { getT } from "@/lib/i18n/server";
import { ReturnScreen } from "@/components/returns/return-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("sales");
  return { title: t("returns.one") };
}

export default async function Page(props: PageProps<"/returns/[id]">) {
  const { id } = await props.params;
  return <ReturnScreen id={decodeURIComponent(id)} />;
}
