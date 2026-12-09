import type { Metadata } from "next";
import { OriginWorksheetScreen } from "@/components/origin/worksheet-screen";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("products");
  return { title: t("origin.screen.titleLoading") };
}

export default async function Page(props: PageProps<"/products/[id]/origin/[worksheetId]">) {
  const { id, worksheetId } = await props.params;
  return <OriginWorksheetScreen productId={id} worksheetId={worksheetId} />;
}
