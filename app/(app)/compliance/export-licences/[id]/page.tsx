// ECL-02 Export licence record
import type { Metadata } from "next";
import { Suspense } from "react";
import { ExportLicenceScreen } from "@/components/compliance/export-licences/export-licence-screen";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("risk");
  return { title: t("exportLicences.one") };
}

export default async function Page(props: PageProps<"/compliance/export-licences/[id]">) {
  const { id } = await props.params;
  return (
    <Suspense>
      <ExportLicenceScreen id={id} />
    </Suspense>
  );
}
