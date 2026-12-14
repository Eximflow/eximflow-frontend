import { DemoPrice, DemoRecord } from "@/components/reports/demo-record";
// SO-02 Sales order record (tabs SO-02a..g; dialogs SO-03..SO-08)
import type { Metadata } from "next";
import { Suspense } from "react";
import { getT } from "@/lib/i18n/server";
import { RecordPageSkeleton } from "@/components/patterns";
import { SalesOrderScreen } from "@/components/sales/orders/order-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("sales");
  return { title: t("titles.orders") };
}

export default async function Page(props: PageProps<"/sales/orders/[id]">) {
  const { id } = await props.params;
  return (
    <Suspense fallback={<RecordPageSkeleton />}>
      <DemoRecord report="order-book" id={id}>
        <DemoPrice kind="sales_order" id={id}><SalesOrderScreen id={id} /></DemoPrice>
      </DemoRecord>
    </Suspense>
  );
}
