// ECL-01 Export licences
import type { Metadata } from "next";
import { Suspense } from "react";
import { ExportLicencesScreen } from "@/components/compliance/export-licences/export-licences-screen";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("risk");
  return { title: t("exportLicences.title") };
}

export default function Page() {
  return (
    <Suspense>
      <ExportLicencesScreen />
    </Suspense>
  );
}
