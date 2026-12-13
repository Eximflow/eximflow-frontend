import { DemoRecord } from "@/components/reports/demo-record";
import type { Metadata } from "next";
import { Suspense } from "react";
import { RecordPageSkeleton } from "@/components/patterns/states/states";
import { LcRecord } from "@/components/lc/lc-record";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("lc");
  return { title: t("record.noun") };
}

// LC-03 LC record (tabs LC-03a…f)
export default async function Page(props: PageProps<"/letters-of-credit/[id]">) {
  const { id } = await props.params;
  return (
    <Suspense fallback={<div className="p-6"><RecordPageSkeleton /></div>}>
      <DemoRecord report="lc" id={id}>
        <LcRecord id={decodeURIComponent(id)} />
      </DemoRecord>
    </Suspense>
  );
}
