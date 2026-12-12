import type { Metadata } from "next";
import { getT } from "@/lib/i18n/server";
import { WorkspacesScreen } from "@/components/ops/workspaces/workspaces-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("ops");
  return { title: t("workspaces.title") };
}

export default function Page() {
  return <WorkspacesScreen />;
}
