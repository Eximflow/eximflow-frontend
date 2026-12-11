import type { Metadata } from "next";
import { Suspense } from "react";
import { ListPageSkeleton } from "@/components/patterns/states/states";
import { GuaranteeRegister } from "@/components/guarantees/guarantee-register";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("lc");
  return { title: t("guarantees.register.title") };
}

// GTE-01 Guarantees register (the new-guarantee drawer opens with ?new=1)
export default function Page() {
  return (
    <Suspense fallback={<div className="p-6"><ListPageSkeleton /></div>}>
      <GuaranteeRegister />
    </Suspense>
  );
}
