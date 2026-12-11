import type { Metadata } from "next";
import type { ReactNode } from "react";
import { getT } from "@/lib/i18n/server";
import { OpsConsole } from "@/components/ops/console-shell";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("ops");
  return { title: t("console.metaTitle"), robots: { index: false, follow: false } };
}

/** The platform console (EximFlow staff): its own frame, no customer shell. The operator gate decides what renders. */
export default function OpsLayout({ children }: { children: ReactNode }) {
  return <OpsConsole>{children}</OpsConsole>;
}
