import { DemoRecord } from "@/components/reports/demo-record";
// LIC-02 Licence record
import type { Metadata } from "next";
import { Suspense } from "react";
import { LicenceScreen } from "@/components/money/licences/licence-screen";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("proceeds");
  return { title: t("licence.one") };
}

export default async function Page(props: PageProps<"/licences/[id]">) {
  const { id } = await props.params;
  return (
    <Suspense>
      <DemoRecord report="licences" id={id}>
        <LicenceScreen id={id} />
      </DemoRecord>
    </Suspense>
  );
}
