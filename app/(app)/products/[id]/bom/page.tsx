import type { Metadata } from "next";
import { Suspense } from "react";
import { RecordPageSkeleton } from "@/components/patterns";
import { ProductRecordScreen } from "@/components/products/product-record";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("products");
  return { title: t("tabs.bom") };
}

/** The product record opened on this tab (the tab is part of the URL). */
export default async function Page(props: PageProps<"/products/[id]/bom">) {
  const { id } = await props.params;
  return (
    <Suspense fallback={<RecordPageSkeleton />}>
      <ProductRecordScreen id={id} tab="bom" />
    </Suspense>
  );
}
