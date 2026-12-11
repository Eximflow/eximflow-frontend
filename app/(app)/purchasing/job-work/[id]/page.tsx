import type { Metadata } from "next";
import { Suspense } from "react";
import { RecordPageSkeleton } from "@/components/patterns";
import { JobWorkRecord } from "@/components/purchasing/job-work/job-work-record";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("purchasing");
  return { title: t("jobWork.recordNoun") };
}

export default async function Page(props: PageProps<"/purchasing/job-work/[id]">) {
  const { id } = await props.params;
  return (
    <Suspense fallback={<RecordPageSkeleton />}>
      <JobWorkRecord id={id} />
    </Suspense>
  );
}
