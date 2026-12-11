import type { Metadata } from "next";
import { getT } from "@/lib/i18n/server";
import { WorkspaceCreditsScreen } from "@/components/ops/credits/workspace-credits-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("ops");
  return { title: t("credits.workspace.title") };
}

export default async function Page({ params }: PageProps<"/ops/workspaces/[workspaceId]/credits">) {
  const { workspaceId } = await params;
  return <WorkspaceCreditsScreen workspaceId={workspaceId} />;
}
