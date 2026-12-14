import { DemoPrice } from "@/components/reports/demo-record";
// QUO-02 Quotation editor (with QUO-03 Costing tab, QUO-05..QUO-09 dialogs)
import type { Metadata } from "next";
import { Suspense } from "react";
import { getT } from "@/lib/i18n/server";
import { RecordPageSkeleton } from "@/components/patterns";
import { QuotationScreen } from "@/components/sales/quotations/quotation-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("sales");
  return { title: t("titles.quotations") };
}

export default async function Page(props: PageProps<"/sales/quotations/[id]">) {
  const { id } = await props.params;
  return (
    <Suspense fallback={<RecordPageSkeleton />}>
      <DemoPrice kind="quotation" id={id}><QuotationScreen id={id} /></DemoPrice>
    </Suspense>
  );
}
