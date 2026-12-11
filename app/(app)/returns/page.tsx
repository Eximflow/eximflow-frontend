// RET-01 Returns
import type { Metadata } from "next";
import { getT } from "@/lib/i18n/server";
import { ReturnsScreen } from "@/components/returns/returns-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("sales");
  return { title: t("returns.title") };
}

export default function Page() {
  return <ReturnsScreen />;
}
