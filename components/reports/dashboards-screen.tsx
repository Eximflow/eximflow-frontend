"use client";

// Dashboards (group O): /dashboards — the team's and my dashboards, archived ones on request
/**
 * Every dashboard the person can open, team first with the default on top. New dashboard (team scope only for
 * workspace managers), archived toggle (records:archived) with Restore.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/choice";
import { Pill, Skeleton } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { IconPlus } from "@/components/ui/icons";
import { ErrorPanel } from "@/components/patterns";
import { ApiError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { formatRelative } from "@/lib/format";
import type { Dashboard } from "@/lib/api/reports";
import {
  useCreateDashboard,
  useDashboards,
  useReportCatalogue,
  useRestoreDashboard,
} from "@/lib/api/reports/hooks";
import { useReportLabels, useReportsT, useReportWorkspace } from "./context";
import { usePermission } from "@/lib/permissions";
import { DashboardNameDialog, useDashboardErrorText } from "./dashboard";

export function useNewDashboard() {
  const router = useRouter();
  const errorText = useDashboardErrorText();
  const canTeam = usePermission("settings:manage");
  const create = useCreateDashboard();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialog = (
    <DashboardNameDialog
      open={open}
      mode="create"
      canTeam={canTeam}
      busy={create.isPending}
      error={error}
      onClose={() => {
        setOpen(false);
        setError(null);
      }}
      onSave={({ name, scope }) =>
        create.mutate(
          { name, scope, widgets: [] },
          {
            onSuccess: (d) => {
              setOpen(false);
              router.push(`/reports/dashboards/${d.id}?edit=1`);
            },
            onError: (e) =>
              setError(
                e instanceof ApiError && e.fieldErrors.name
                  ? e.fieldErrors.name
                  : errorText(e),
              ),
          },
        )
      }
    />
  );
  return { open: () => setOpen(true), dialog };
}

function DashboardCard({
  d,
  onRestore,
  restoring,
  canRestore,
}: {
  d: Dashboard;
  onRestore: () => void;
  restoring: boolean;
  /** A team dashboard is restored by people with settings:manage. */
  canRestore: boolean;
}) {
  const { tl } = useReportsT();
  const catalogue = useReportCatalogue();
  const labels = useReportLabels(null, catalogue.data?.home_pack ?? null);
  const reports = [...new Set(d.widgets.map((w) => w.report_key))];
  const body = (
    <>
      <span className="flex flex-wrap gap-1.5">
        <Pill>
          {d.scope === "team"
            ? tl("dashboard.scope.team")
            : tl("dashboard.scope.user")}
        </Pill>
        {d.is_default && <Pill tone="ok">{tl("dashboard.default")}</Pill>}
      </span>
      <h2 className="m-0 line-clamp-2 text-[15px] font-semibold leading-5 text-ink">
        {d.name}
      </h2>
      {d.description && (
        <p className="m-0 line-clamp-2 text-[13px] text-ink-3">
          {d.description}
        </p>
      )}
      <p className="m-0 text-[12.5px] text-ink-4">
        {tl("dashboard.widgetCount", { count: d.widgets.length })} ·{" "}
        {reports
          .slice(0, 3)
          .map((k) => labels.title(k))
          .join(", ")}
        {reports.length > 3 ? ` +${reports.length - 3}` : ""}
      </p>
      <p className="m-0 mt-auto text-[12px] text-ink-4">
        {tl("dashboard.updated", { when: formatRelative(d.updated_at) })}
      </p>
    </>
  );
  if (d.archived_at)
    return (
      <li className="flex min-h-[150px] flex-col gap-2 rounded-card border border-dashed border-ink-6 bg-panel p-4 opacity-80">
        {body}
        {canRestore && (
          <div>
            <Button size="sm" onClick={onRestore} loading={restoring}>
              {tl("schedule.restore")}
            </Button>
          </div>
        )}
      </li>
    );
  return (
    <li className="min-w-0">
      <Link
        href={`/reports/dashboards/${d.id}`}
        className="flex h-full min-h-[150px] flex-col gap-2 rounded-card border border-hairline bg-panel p-4 shadow-raise transition-[border-color,box-shadow] hover:border-line hover:shadow-lift focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
      >
        {body}
      </Link>
    </li>
  );
}

export function DashboardsScreen() {
  const { tl } = useReportsT();
  const ws = useReportWorkspace();
  const toast = useToast();
  const errorText = useErrorText();
  const [archived, setArchived] = useState(false);
  const q = useDashboards(archived ? { include_archived: true } : {});
  const canTeam = usePermission("settings:manage");
  const restore = useRestoreDashboard();
  const nd = useNewDashboard();
  const list = [...(q.data ?? [])].sort(
    (a, b) =>
      Number(!!a.archived_at) - Number(!!b.archived_at) ||
      Number(b.is_default) - Number(a.is_default) ||
      (a.scope === b.scope
        ? a.name.localeCompare(b.name)
        : a.scope === "team"
          ? -1
          : 1),
  );
  return (
    <>
      <PageHeader
        title={tl("dashboard.title")}
        meta={tl("dashboard.subtitle")}
        actions={
          <Button
            variant="primary"
            icon={<IconPlus size={14} />}
            onClick={nd.open}
          >
            {tl("dashboard.new")}
          </Button>
        }
      />
      <PageBody>
        {ws.permissions.includes("records:archived") && (
          <div className="flex justify-end">
            <Switch
              checked={archived}
              onChange={setArchived}
              label={tl("dashboard.showArchived")}
              size="sm"
            />
          </div>
        )}
        {q.isPending ? (
          <ul className="m-0 grid list-none grid-cols-1 gap-4 p-0 md:grid-cols-2 wide:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <li key={i}>
                <Skeleton className="h-[150px] w-full" rounded="card" />
              </li>
            ))}
          </ul>
        ) : q.isError ? (
          <ErrorPanel error={q.error} onRetry={() => q.refetch()} />
        ) : list.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-card border border-dashed border-ink-6 px-6 py-14 text-center">
            <h2 className="m-0 text-[15px] font-semibold">
              {tl("dashboard.none")}
            </h2>
            <p className="m-0 text-[13.5px] text-ink-3">
              {tl("dashboard.empty.body")}
            </p>
            <Button
              variant="primary"
              icon={<IconPlus size={14} />}
              onClick={nd.open}
            >
              {tl("dashboard.new")}
            </Button>
          </div>
        ) : (
          <ul
            className={cn(
              "m-0 grid list-none grid-cols-1 gap-4 p-0 md:grid-cols-2 wide:grid-cols-3 ultra:grid-cols-4",
            )}
          >
            {list.map((d) => (
              <DashboardCard
                key={d.id}
                d={d}
                restoring={restore.isPending && restore.variables?.id === d.id}
                canRestore={d.scope !== "team" || canTeam}
                onRestore={() =>
                  restore.mutate(d, {
                    onSuccess: () =>
                      toast(tl("dashboard.restored"), { tone: "ok" }),
                    onError: (e) => toast(errorText(e), { tone: "block" }),
                  })
                }
              />
            ))}
          </ul>
        )}
      </PageBody>
      {nd.dialog}
    </>
  );
}
