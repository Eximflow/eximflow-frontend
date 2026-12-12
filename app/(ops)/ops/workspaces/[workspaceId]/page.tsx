import type { Metadata } from "next";
import { getT } from "@/lib/i18n/server";
import { WorkspaceDetailScreen } from "@/components/ops/workspaces/workspace-detail-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("ops");
  return { title: t("workspaces.title") };
}

export default async function Page({ params }: PageProps<"/ops/workspaces/[workspaceId]">) {
  const { workspaceId } = await params;
  return <WorkspaceDetailScreen workspaceId={workspaceId} />;
}
