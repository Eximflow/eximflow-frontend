"use client";

// Dashboard (group O, owner dashboard — Build Map #171): /reports/dashboards/[id]
/**
 * One dashboard: name, scope and "Team default"; Edit (add, remove, resize, reorder widgets, saved as you go),
 * Schedule (emails the dashboard, RPT-15), and More: make the team's default, rename, duplicate, archive
 * (409 lists the schedules that still email it) or restore.
 */
import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { useBreadcrumb, useShell } from "@/components/shell/shell-context";
import { useAiFeature } from "@/lib/api/me";
import { Button, ButtonLink } from "@/components/ui/button";
import {
  Dialog,
  DropdownMenu,
  ConfirmDialog,
  type MenuEntry,
} from "@/components/ui/overlay";
import { Pill, Skeleton } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import {
  IconCalendar,
  IconCheck,
  IconEdit,
  IconMore,
  IconPlus,
} from "@/components/ui/icons";
import { DependentsList, ErrorPanel } from "@/components/patterns";
import { ApiError, isConflictError } from "@/lib/api/core/errors";
import { usePermission } from "@/lib/permissions";
import { reportsApi, type Dashboard, type DashboardWidget } from "@/lib/api/reports";
import {
  reportsKeys,
  useArchiveDashboard,
  useCreateDashboard,
  useDashboard,
  useRestoreDashboard,
  useUpdateDashboard,
} from "@/lib/api/reports/hooks";
import { useReportsT, useReportWorkspace } from "./context";
import {
  AddWidgetDialog,
  BoardSkeleton,
  DashboardBoard,
  DashboardNameDialog,
  invalidWidgetIndex,
  useDashboardErrorText,
} from "./dashboard";
import { ScheduleDialog } from "./schedule-dialog";

export function DashboardSkeleton() {
  return (
    <>
      <div className="flex min-h-[52px] items-center justify-between gap-3 border-b border-line-soft px-4 py-2.5 md:px-6">
        <Skeleton className="h-5 w-48" />
        <Skeleton className="h-8 w-40" />
      </div>
      <PageBody>
        <BoardSkeleton />
      </PageBody>
    </>
  );
}

function d_canRestore(d: Dashboard | undefined, manage: boolean): boolean {
  return !!d && (d.scope !== "team" || manage);
}

export function canEditDashboard(
  d: Dashboard,
  ws: { userId: string | null; permissions: readonly string[] },
): boolean {
  if (d.archived_at) return false;
  return d.scope === "team"
    ? ws.permissions.includes("settings:manage")
    : d.owner_user_id === ws.userId || !d.owner_user_id;
}

/** Header actions and dialogs shared by the dashboard page and the strip on /reports. */
export function useDashboardActions(dashboard: Dashboard | undefined) {
  const { tl } = useReportsT();
  const ws = useReportWorkspace();
  const router = useRouter();
  const toast = useToast();
  const errorText = useDashboardErrorText();
  const update = useUpdateDashboard();
  const archive = useArchiveDashboard();
  const restore = useRestoreDashboard();
  const create = useCreateDashboard();
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [naming, setNaming] = useState<"rename" | "duplicate" | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [archiving, setArchiving] = useState(false);
  const [blocked, setBlocked] = useState<ApiError | null>(null);
  const [scheduling, setScheduling] = useState(false);
  const [invalid, setInvalid] = useState<{ id: string | null; index: number; count: number } | null>(null);
  const [stale, setStale] = useState(false);
  const canEdit = !!dashboard && canEditDashboard(dashboard, ws);
  const manage = usePermission("settings:manage");

  // Edits in quick succession (two moves in a row) run one after another, each with the version the previous
  // one returned, so they never trip over their own If-Match.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const saveWidgets = (
    widgets: (DashboardWidget | Omit<DashboardWidget, "id">)[],
  ) => {
    if (!dashboard) return;
    const id = dashboard.id;
    queue.current = queue.current.then(() => {
      const latest =
        qc.getQueryData<Dashboard>(reportsKeys.dashboard(id)) ?? dashboard;
      setInvalid(null);
      return update
        .mutateAsync({ dashboard: latest, body: { widgets } })
        .catch((e) => {
          if (isConflictError(e) || (e instanceof ApiError && e.kind === "precondition_failed")) return setStale(true);
          const bad = invalidWidgetIndex(e);
          if (bad !== null) setInvalid({ id: (widgets[bad] as { id?: string } | undefined)?.id ?? null, index: bad, count: widgets.length });
          toast(errorText(e), { tone: "block" });
        });
    });
  };

  const menu: MenuEntry[] = dashboard
    ? [
        ...(dashboard.scope === "team" &&
        manage &&
        !dashboard.is_default &&
        !dashboard.archived_at
          ? [
              {
                key: "default",
                label: tl("dashboard.makeDefault"),
                onSelect: () =>
                  update.mutate(
                    { dashboard, body: { is_default: true } },
                    {
                      onSuccess: () =>
                        toast(tl("dashboard.defaultSet"), { tone: "ok" }),
                      onError: (e) => toast(errorText(e), { tone: "block" }),
                    },
                  ),
              } as MenuEntry,
            ]
          : []),
        ...(canEdit
          ? [
              {
                key: "rename",
                label: tl("dashboard.rename"),
                onSelect: () => setNaming("rename"),
              } as MenuEntry,
            ]
          : []),
        ...(!dashboard.archived_at
          ? [
              {
                key: "duplicate",
                label: tl("dashboard.duplicate"),
                onSelect: () => setNaming("duplicate"),
              } as MenuEntry,
            ]
          : []),
        ...(canEdit
          ? [
              { kind: "separator", key: "s" } as MenuEntry,
              {
                key: "archive",
                label: tl("dashboard.archive"),
                tone: "danger",
                onSelect: () => setArchiving(true),
              } as MenuEntry,
            ]
          : []),
      ]
    : [];

  const dialogs = dashboard ? (
    <>
      <AddWidgetDialog
        open={adding}
        onClose={() => setAdding(false)}
        count={dashboard.widgets.length}
        onAdd={(w) => saveWidgets([...dashboard.widgets, w])}
      />
      <DashboardNameDialog
        open={naming !== null}
        mode={naming ?? "rename"}
        initial={
          naming === "duplicate"
            ? tl("dashboard.copyOf", { name: dashboard.name })
            : dashboard.name
        }
        canTeam={manage}
        busy={update.isPending || create.isPending}
        error={nameError}
        onClose={() => {
          setNaming(null);
          setNameError(null);
        }}
        onSave={({ name, scope }) => {
          setNameError(null);
          if (naming === "rename")
            update.mutate(
              { dashboard, body: { name } },
              {
                onSuccess: () => setNaming(null),
                onError: (e) =>
                  setNameError(
                    e instanceof ApiError && e.fieldErrors.name
                      ? e.fieldErrors.name
                      : errorText(e),
                  ),
              },
            );
          else
            create.mutate(
              {
                name,
                scope,
                description: dashboard.description,
                widgets: dashboard.widgets.map((w) => ({
                  kind: w.kind,
                  title: w.title,
                  report_key: w.report_key,
                  saved_view_id: w.saved_view_id,
                  filters: w.filters,
                  measure: w.measure,
                  group_by: w.group_by,
                  chart_kind: w.chart_kind,
                  compare: w.compare,
                  size: w.size,
                })),
              },
              {
                onSuccess: (d) => {
                  setNaming(null);
                  router.push(`/reports/dashboards/${d.id}`);
                },
                onError: (e) =>
                  setNameError(
                    e instanceof ApiError && e.fieldErrors.name
                      ? e.fieldErrors.name
                      : errorText(e),
                  ),
              },
            );
        }}
      />
      <ConfirmDialog
        open={archiving}
        onClose={() => setArchiving(false)}
        title={tl("dashboard.archiveConfirm", { name: dashboard.name })}
        confirmLabel={tl("dashboard.archive")}
        tone="danger"
        busy={archive.isPending}
        onConfirm={() =>
          archive.mutate(dashboard, {
            onSuccess: () => {
              setArchiving(false);
              toast(tl("dashboard.archived"), {
                tone: "ok",
                undo: () =>
                  void reportsApi
                    .getDashboard(dashboard.id)
                    .then((d) => restore.mutateAsync(d))
                    .catch((e) => toast(errorText(e), { tone: "block" })),
              });
              router.push("/dashboards");
            },
            onError: (e) => {
              setArchiving(false);
              if (e instanceof ApiError && e.kind === "has_dependents")
                setBlocked(e);
              else toast(errorText(e), { tone: "block" });
            },
          })
        }
      >
        {tl("dashboard.archiveHelp")}
      </ConfirmDialog>
      <Dialog
        open={!!blocked}
        onClose={() => setBlocked(null)}
        size="sm"
        title={tl("dashboard.inUseTitle")}
        description={tl("dashboard.inUse")}
        footer={
          <Button variant="primary" onClick={() => setBlocked(null)}>
            {tl("views.gotIt")}
          </Button>
        }
      >
        {blocked && (
          <div className="px-5 py-4">
            <DependentsList
              dependents={blocked.dependents}
              hrefOf={() => "/reports/schedules"}
            />
          </div>
        )}
      </Dialog>
      <Dialog
        open={stale}
        onClose={() => setStale(false)}
        size="sm"
        title={tl("dashboard.staleTitle")}
        footer={
          <Button
            variant="primary"
            onClick={() => {
              setStale(false);
              void qc.invalidateQueries({ queryKey: ["dashboards"] });
            }}
          >
            {tl("dashboard.reload")}
          </Button>
        }
      >
        <p className="m-0 px-5 py-4 text-[13.5px] text-ink-3">
          {tl("dashboard.staleBody")}
        </p>
      </Dialog>
      <ScheduleDialog
        open={scheduling}
        onClose={() => setScheduling(false)}
        target={{ kind: "dashboard", dashboard_id: dashboard.id }}
      />
    </>
  ) : null;

  return {
    canEdit,
    menu,
    dialogs,
    setAdding,
    setScheduling,
    saveWidgets,
    // Follows the widget by id; with no id (a widget just added) it holds only while the list keeps its length.
    invalidIndex: !invalid || !dashboard ? null : invalid.id ? (dashboard.widgets.findIndex((w) => w.id === invalid.id) >= 0 ? dashboard.widgets.findIndex((w) => w.id === invalid.id) : null) : dashboard.widgets.length === invalid.count ? invalid.index : null,
    canRestore: d_canRestore(dashboard, manage),
    toastError: (e: unknown) => toast(errorText(e), { tone: "block" }),
    update,
    restore,
  };
}

export function DashboardScreen({ id }: { id: string }) {
  const { tl } = useReportsT();
  const q = useDashboard(id);
  const sp = useSearchParams();
  const router = useRouter();
  const [editing, setEditing] = useState(sp.get("edit") === "1");
  const d = q.data;
  const actions = useDashboardActions(d);
  const ai = useAiFeature("purser");
  const shell = useShell();
  useBreadcrumb(d?.name ?? null);

  if (q.isPending) return <DashboardSkeleton />;
  if (q.isError || !d)
    return (
      <>
        <PageHeader title={tl("dashboard.title")} />
        <PageBody>
          <ErrorPanel error={q.error} onRetry={() => q.refetch()} />
        </PageBody>
      </>
    );

  const editingNow = editing && actions.canEdit;
  return (
    <div data-screen="DASH" className="contents">
      <PageHeader
        title={d.name}
        crumbs={[
          { label: tl("dashboard.title"), href: "/dashboards" },
          { label: d.name },
        ]}
        meta={
          <span className="inline-flex items-center gap-2">
            <Pill>
              {d.scope === "team"
                ? tl("dashboard.scope.team")
                : tl("dashboard.scope.user")}
            </Pill>
            {d.is_default && <Pill tone="ok">{tl("dashboard.default")}</Pill>}
            {d.description && (
              <span className="max-w-[420px] truncate">{d.description}</span>
            )}
          </span>
        }
        actions={
          d.archived_at ? undefined : (
            <>
              {editingNow ? (
                <>
                  <Button
                    icon={<IconPlus size={14} />}
                    onClick={() => actions.setAdding(true)}
                  >
                    {tl("dashboard.addWidget")}
                  </Button>
                  <Button
                    variant="primary"
                    icon={<IconCheck size={14} />}
                    onClick={() => {
                      setEditing(false);
                      router.replace(`/reports/dashboards/${d.id}`, {
                        scroll: false,
                      });
                    }}
                  >
                    {tl("dashboard.done")}
                  </Button>
                </>
              ) : (
                <>
                  {actions.canEdit && (
                    <Button
                      icon={<IconEdit size={14} />}
                      onClick={() => setEditing(true)}
                    >
                      {tl("dashboard.edit")}
                    </Button>
                  )}
                  {ai.enabled && (
                    <Button
                      variant="ai"
                      onClick={() =>
                        shell.openPalette(
                          tl("dashboard.explainQuestion", { name: d.name }),
                        )
                      }
                      className="max-md:hidden"
                    >
                      {tl("dashboard.explain")}
                    </Button>
                  )}
                  <Button
                    icon={<IconCalendar size={14} />}
                    onClick={() => actions.setScheduling(true)}
                    className="max-md:hidden"
                  >
                    {tl("dashboard.schedule")}
                  </Button>
                </>
              )}
              {actions.menu.length > 0 && (
                <DropdownMenu
                  label={tl("viewer.more")}
                  items={actions.menu}
                  trigger={
                    <Button
                      variant="ghost"
                      aria-label={tl("viewer.more")}
                      className="px-2"
                    >
                      <IconMore size={16} />
                    </Button>
                  }
                />
              )}
            </>
          )
        }
      />
      <PageBody>
        {d.archived_at && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-warn-line bg-warn-tint px-4 py-2.5 text-[13px] text-warn-ink"
          >
            <span>{tl("dashboard.archivedBanner")}</span>
            {actions.canRestore && (
            <Button
              size="sm"
              onClick={() => actions.restore.mutate(d, { onError: (e) => actions.toastError(e) })}
              loading={actions.restore.isPending}
            >
              {tl("schedule.restore")}
            </Button>
            )}
          </div>
        )}
        {editingNow && (
          <p className="m-0 text-[12.5px] text-ink-4">
            {tl("dashboard.editHelp", { count: d.widgets.length })}
          </p>
        )}
        <DashboardBoard
          dashboard={d}
          editing={editingNow}
          onChange={actions.saveWidgets}
          invalidIndex={actions.invalidIndex}
        />
        {!d.widgets.length && actions.canEdit && !editingNow && (
          <div className="flex justify-center">
            <Button
              variant="primary"
              icon={<IconPlus size={14} />}
              onClick={() => {
                setEditing(true);
                actions.setAdding(true);
              }}
            >
              {tl("dashboard.addWidget")}
            </Button>
          </div>
        )}
        <div className="flex justify-start">
          <ButtonLink href="/dashboards" variant="link" size="sm">
            {tl("dashboard.all")}
          </ButtonLink>
        </div>
      </PageBody>
      {actions.dialogs}
    </div>
  );
}
