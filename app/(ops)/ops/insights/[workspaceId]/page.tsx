import type { Metadata } from "next";
import { getT } from "@/lib/i18n/server";
import { WorkspaceInsightsScreen } from "@/components/ops/insights/workspace-insights-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("ops");
  return { title: t("insights.title") };
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;

export default async function Page({ params, searchParams }: PageProps<"/ops/insights/[workspaceId]">) {
  const { workspaceId } = await params;
  const sp = await searchParams;
  return <WorkspaceInsightsScreen workspaceId={workspaceId} from={one(sp.from)} to={one(sp.to)} />;
}
