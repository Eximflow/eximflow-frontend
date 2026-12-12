"use client";

// RPT-15 Scheduled reports (list, /reports/schedules) — with the schedule dialog for edit and new
/**
 * Every scheduled report the person created or receives (managers see all): what it sends, when, to whom,
 * status. Quick filters (Mine, Waiting for approval, Paused, Archived), row actions (Edit, Pause/Resume, Send now,
 * Archive; Approve/Reject for approvers on waiting rows) and a details drawer with recent sends. Pause and resume
 * are optimistic; "Send now" stays off until an approver has approved outside recipients.
 */
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  Drawer,
  DropdownMenu,
  type MenuEntry,
} from "@/components/ui/overlay";
import { Avatar, initialsOf, Skeleton } from "@/components/ui/primitives";
import { Textarea, TextInput } from "@/components/ui/text-input";
import { useToast } from "@/components/ui/toast";
import {
  IconMore,
  IconOutside,
  IconPlus,
  IconSearch,
} from "@/components/ui/icons";
import { ErrorPanel, StatusText, usePhone } from "@/components/patterns";
import { useErrorText } from "@/lib/i18n/errors";
import { formatDateTime, formatInZones, formatRelative } from "@/lib/format";
import {
  scheduleTransition,
  type ReportSchedule,
  type ScheduleStatus,
} from "@/lib/api/reports";
import {
  useApproveSchedule,
  useArchiveSchedule,
  usePauseSchedule,
  useRejectSchedule,
  useReportCatalogue,
  useDashboards,
  useRestoreSchedule,
  useResumeSchedule,
  useSchedule,
  useScheduleRuns,
  useSchedules,
  useSendScheduleNow,
} from "@/lib/api/reports/hooks";
import {
  codeTone,
  useDialogFocus,
  useReportLabels,
  useReportsT,
  useReportWorkspace,
} from "./context";
import { ScheduleDialog } from "./schedule-dialog";

type Quick = "all" | "mine" | "pending_approval" | "paused" | "archived";

/** The schedule's state; an archived schedule reads "Archived" whatever it was before. */
function ScheduleState({ s }: { s: ReportSchedule }) {
  const { tl } = useReportsT();
  if (s.archived_at)
    return (
      <StatusText tone="neutral">{tl("schedule.status.archived")}</StatusText>
    );
  return (
    <StatusText tone={statusTone(s.status)}>
      {tl(`schedule.status.${s.status}`)}
    </StatusText>
  );
}

/** "View approval": the approval the outside recipients wait on (`approval_id`). */
function ApprovalLink({ s }: { s: ReportSchedule }) {
  const { tl } = useReportsT();
  if (s.archived_at || s.status !== "pending_approval" || !s.approval_id) return null;
  return (
    <Link href={`/approvals?id=${encodeURIComponent(s.approval_id)}`} className="inline-flex items-center text-[12px] text-action touch:min-h-11" onClick={(e) => e.stopPropagation()}>
      {tl("schedule.viewApproval")}
    </Link>
  );
}

/** The words for a run's error code (an unknown or missing code reads as "didn't complete"). */
function runErrorText(tl: ReturnType<typeof useReportsT>["tl"], error: string | null | undefined): string {
  return error && RUN_ERRORS.has(error) ? tl(`schedule.runError.${error as RunErrorCode}`) : tl("schedule.runError.unknown");
}

const RUN_ERROR_CODES = ["creator_no_access", "saved_view_unavailable", "report_unavailable", "too_many_rows", "target_not_supported", "external_not_sent", "render_failed"] as const;
type RunErrorCode = (typeof RUN_ERROR_CODES)[number];
const RUN_ERRORS: ReadonlySet<string> = new Set(RUN_ERROR_CODES);

/** A time in the schedule's own zone with its abbreviation ("Mon 8 Dec, 08:00 IST"). */
function inZone(iso: string, s: Pick<ReportSchedule, "cadence">): string {
  return formatDateTime(iso, { timeZone: s.cadence.timezone, zone: true });
}

function statusTone(s: ScheduleStatus) {
  return s === "pending_approval"
    ? "warn"
    : s === "active"
      ? "ok"
      : s === "rejected"
        ? "block"
        : codeTone(s);
}

function useCadenceText() {
  const { tl } = useReportsT();
  return (s: ReportSchedule) => {
    const c = s.cadence;
    const at = c.time;
    if (c.frequency === "daily")
      return tl("schedule.cadence.daily", { time: at });
    if (c.frequency === "weekly")
      return tl("schedule.cadence.weekly", {
        days: (c.weekdays ?? [])
          .map((d) => tl(`schedule.daysShort.${d}`))
          .join(", "),
        time: at,
      });
    return c.day_of_month === -1
      ? tl("schedule.cadence.monthlyLast", { time: at })
      : tl("schedule.cadence.monthly", { day: c.day_of_month ?? 1, time: at });
  };
}

function Recipients({ s }: { s: ReportSchedule }) {
  const { tl } = useReportsT();
  const outside = s.recipients.filter((r) => r.external).length;
  const inside = s.recipients.filter((r) => !r.external);
  return (
    <span className="inline-flex items-center gap-2">
      <span className="flex gap-0.5">
        {inside.slice(0, 3).map((r) => (
          <Avatar
            key={r.email}
            size="xs"
            initials={initialsOf(r.name ?? r.email)}
            name={r.name ?? r.email}
            className="ring-2 ring-panel"
          />
        ))}
      </span>
      {inside.length > 3 && (
        <span className="text-[12px] text-ink-4">+{inside.length - 3}</span>
      )}
      {outside > 0 && (
        <span className="inline-flex items-center gap-1 text-[12px] font-medium text-warn-ink">
          <IconOutside size={12} />
          {tl("schedule.outsideCount", { count: outside })}
        </span>
      )}
    </span>
  );
}

export function SchedulesScreen() {
  const { tl } = useReportsT();
  const sp = useSearchParams();
  const router = useRouter();
  const ws = useReportWorkspace();
  const phone = usePhone();
  const toast = useToast();
  const errorText = useErrorText();
  const catalogue = useReportCatalogue();
  const dashboards = useDashboards();
  const labels = useReportLabels(
    null,
    catalogue.data?.home_pack ?? ws.homePack,
  );
  const cadenceText = useCadenceText();
  const quick = ((sp.get("status") as Quick) ?? "all") as Quick;
  const setQuick = (q: Quick) =>
    router.replace(
      q === "all" ? "/reports/schedules" : `/reports/schedules?status=${q}`,
      { scroll: false },
    );
  const canArchived = ws.permissions.includes("records:archived");
  const list = useSchedules(
    quick === "archived" ? { include_archived: true } : {},
  );
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<ReportSchedule | null>(null);
  const [creating, setCreating] = useState(false);
  const [rejecting, setRejecting] = useState<ReportSchedule | null>(null);
  const rejectRef = useDialogFocus<HTMLDivElement>(!!rejecting);
  const [reason, setReason] = useState("");
  const pause = usePauseSchedule();
  const resume = useResumeSchedule();
  const approve = useApproveSchedule();
  const reject = useRejectSchedule();
  const sendNow = useSendScheduleNow();
  const archive = useArchiveSchedule();
  const restore = useRestoreSchedule();
  const canDecide = ws.permissions.includes("approvals:decide");
  const manage = ws.permissions.includes("settings:manage");

  const targetName = (s: ReportSchedule) =>
    s.target.kind === "report"
      ? labels.title(s.target.report_key)
      : (dashboards.data?.find(
          (d) => d.id === (s.target as { dashboard_id: string }).dashboard_id,
        )?.name ?? tl("schedule.dashboard"));

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return list.items.filter((s) => {
      if (quick === "archived" ? !s.archived_at : s.archived_at) return false;
      if (quick === "mine" && s.created_by !== ws.userId) return false;
      if (
        (quick === "pending_approval" || quick === "paused") &&
        s.status !== quick
      )
        return false;
      if (
        needle &&
        !`${s.name} ${targetName(s)} ${s.recipients.map((r) => `${r.name ?? ""} ${r.email}`).join(" ")}`
          .toLowerCase()
          .includes(needle)
      )
        return false;
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.items, quick, search, ws.userId, labels, dashboards.data]);

  const fail = (e: unknown) => toast(errorText(e), { tone: "block" });
  const canEdit = (s: ReportSchedule) =>
    !s.archived_at && (s.created_by === ws.userId || manage);

  const actionsFor = (s: ReportSchedule): MenuEntry[] => {
    if (s.archived_at)
      return canArchived
        ? [
            {
              key: "restore",
              label: tl("schedule.restore"),
              onSelect: () =>
                restore.mutate(s, {
                  onSuccess: () =>
                    toast(tl("schedule.restored"), { tone: "ok" }),
                  onError: fail,
                }),
            },
          ]
        : [];
    const out: MenuEntry[] = [];
    if (canDecide && s.status === "pending_approval") {
      out.push({
        key: "approve",
        label: tl("schedule.approve"),
        onSelect: () =>
          approve.mutate(s, {
            onSuccess: () => toast(tl("schedule.approved"), { tone: "ok" }),
            onError: fail,
          }),
      });
      out.push({
        key: "reject",
        label: tl("schedule.reject"),
        onSelect: () => setRejecting(s),
      });
      out.push({ kind: "separator", key: "s0" });
    }
    if (canEdit(s))
      out.push({
        key: "edit",
        label: tl("schedule.edit"),
        onSelect: () => setEditing(s),
      });
    if (canEdit(s) && scheduleTransition(s.status, "pause"))
      out.push({
        key: "pause",
        label: tl("schedule.pause"),
        onSelect: () =>
          pause.mutate(s, {
            onSuccess: () => toast(tl("schedule.paused"), { tone: "ok" }),
            onError: fail,
          }),
      });
    if (canEdit(s) && scheduleTransition(s.status, "resume"))
      out.push({
        key: "resume",
        label: tl("schedule.resume"),
        onSelect: () =>
          resume.mutate(s, {
            onSuccess: () => toast(tl("schedule.resumed"), { tone: "ok" }),
            onError: fail,
          }),
      });
    const sendable = !!scheduleTransition(s.status, "send_now");
    if (canEdit(s))
      out.push({
        key: "send",
        label: tl("schedule.sendNow"),
        disabled: !sendable,
        hint: sendable ? undefined : tl("schedule.sendBlocked"),
        onSelect: () =>
          sendNow.mutate(s.id, {
            onSuccess: (r) => {
              // The run answers in the request: it can have failed or found nothing to send.
              if (r.status === "failed")
                toast(runErrorText(tl, r.error), { tone: "block" });
              else if (r.status === "skipped_empty")
                toast(tl("schedule.skippedEmpty"), { tone: "info" });
              else
                toast(tl("schedule.sent", { count: r.recipient_count }), {
                  tone: r.error ? "warn" : "ok",
                  description: r.error ? runErrorText(tl, r.error) : undefined,
                });
              setOpen(s.id);
            },
            onError: fail,
          }),
      });
    if (canEdit(s)) {
      out.push({ kind: "separator", key: "s1" });
      out.push({
        key: "archive",
        label: tl("schedule.archive"),
        tone: "danger",
        onSelect: () =>
          archive.mutate(s, {
            onSuccess: () =>
              toast(tl("schedule.archived"), {
                tone: "ok",
                undo: () =>
                  restore.mutate(
                    // Archiving moved the version on by one.
                    { id: s.id, version: s.version + 1 },
                    {
                      onSuccess: () =>
                        toast(tl("schedule.restored"), { tone: "ok" }),
                      onError: fail,
                    },
                  ),
              }),
            onError: fail,
          }),
      });
    }
    return out;
  };

  const tabs: { key: Quick; label: string }[] = [
    { key: "all", label: tl("schedule.quick.all") },
    { key: "mine", label: tl("schedule.quick.mine") },
    { key: "pending_approval", label: tl("schedule.status.pending_approval") },
    { key: "paused", label: tl("schedule.status.paused") },
    ...(canArchived
      ? [{ key: "archived" as Quick, label: tl("schedule.quick.archived") }]
      : []),
  ];
  useBreadcrumb(tl("schedule.list"));
  const pendingCount = list.items.filter(
    (s) => s.status === "pending_approval" && !s.archived_at,
  ).length;

  const menuButton = (s: ReportSchedule) => {
    const items = actionsFor(s);
    if (!items.length) return null;
    return (
      <DropdownMenu
        label={tl("schedule.actionsFor", { name: s.name })}
        items={items}
        trigger={
          <Button
            size="sm"
            variant="ghost"
            aria-label={tl("schedule.actionsFor", { name: s.name })}
            className="px-1.5 touch:size-11"
          >
            <IconMore size={16} />
          </Button>
        }
      />
    );
  };

  return (
    <div data-screen="RPT-15" className="contents">
      <PageHeader
        title={tl("schedule.list")}
        crumbs={[
          { label: tl("catalogue.title"), href: "/reports" },
          { label: tl("schedule.list") },
        ]}
        meta={tl("schedule.listMeta")}
        actions={
          <Button
            variant="primary"
            icon={<IconPlus size={14} />}
            onClick={() => setCreating(true)}
          >
            {tl("schedule.title")}
          </Button>
        }
      />
      <PageBody>
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label={tl("schedule.quick.label")}
            className="flex flex-wrap gap-1.5"
          >
            {tabs.map((t) => (
              <button
                key={t.key}
                type="button"
                aria-pressed={quick === t.key}
                onClick={() => setQuick(t.key)}
                className={cn(
                  "press inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-medium touch:h-11",
                  quick === t.key
                    ? "border-ink bg-ink text-on-ink"
                    : "border-control bg-panel text-ink-2 hover:bg-subtle",
                )}
              >
                {t.label}
                {t.key === "pending_approval" && pendingCount > 0 && (
                  <span
                    className={cn(
                      "tabular-nums",
                      quick === t.key ? "text-on-ink/80" : "text-warn-ink",
                    )}
                  >
                    {pendingCount}
                  </span>
                )}
              </button>
            ))}
          </div>
          <div className="w-full md:ms-auto md:w-[260px]">
            <TextInput
              type="search"
              value={search}
              onChange={setSearch}
              label={tl("schedule.search")}
              labelHidden
              placeholder={tl("schedule.search")}
              leading={<IconSearch size={14} />}
            />
          </div>
        </div>

        {list.query.isPending ? (
          <div className="flex flex-col gap-2">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-14 w-full" rounded="card" />
            ))}
          </div>
        ) : list.query.isError ? (
          <ErrorPanel
            error={list.query.error}
            onRetry={() => list.query.refetch()}
          />
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-card border border-dashed border-ink-6 px-6 py-14 text-center">
            <h2 className="m-0 text-[15px] font-semibold">
              {quick === "all" && !search
                ? tl("schedule.none")
                : tl("schedule.noneMatch")}
            </h2>
            <p className="m-0 max-w-[380px] text-[13.5px] text-ink-3">
              {quick === "all" && !search
                ? tl("schedule.noneBody")
                : tl("schedule.noneMatchBody")}
            </p>
            {quick === "all" && !search ? (
              <Button
                variant="primary"
                icon={<IconPlus size={14} />}
                onClick={() => setCreating(true)}
              >
                {tl("schedule.title")}
              </Button>
            ) : (
              <Button
                onClick={() => {
                  setSearch("");
                  setQuick("all");
                }}
              >
                {tl("schedule.showAll")}
              </Button>
            )}
          </div>
        ) : phone ? (
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {rows.map((s) => (
              <li
                key={s.id}
                className="relative rounded-card border border-hairline bg-panel px-4 py-3 shadow-raise"
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setOpen(s.id)}
                    className="hit-y min-w-0 text-start"
                  >
                    <span className="block truncate text-[14px] font-semibold text-ink">
                      {s.name}
                    </span>
                    <span className="block truncate text-[12.5px] text-ink-4">
                      {targetName(s)} · {cadenceText(s)}
                    </span>
                  </button>
                  {menuButton(s)}
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="flex flex-wrap items-center gap-2">
                    <ScheduleState s={s} />
                    <ApprovalLink s={s} />
                  </span>
                  <Recipients s={s} />
                </div>
                {s.next_run_at && (
                  <p className="m-0 mt-1.5 text-[12px] text-ink-4">
                    {tl("schedule.nextRun", { when: inZone(s.next_run_at, s) })}
                  </p>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <div className="relative overflow-auto rounded-card border border-hairline bg-panel">
            <table className="w-full min-w-[900px] border-separate border-spacing-0 text-[13px] [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
              <caption className="sr-only">{tl("schedule.list")}</caption>
              <thead>
                <tr className="bg-subtle text-[12px] text-ink-4">
                  {["name", "what", "when", "to", "status", "next", "last"].map(
                    (h) => (
                      <th
                        key={h}
                        scope="col"
                        className="h-9 border-b border-line px-3 text-start font-medium"
                      >
                        {tl(`schedule.cols.${h}`)}
                      </th>
                    ),
                  )}
                  <th scope="col" className="w-12 border-b border-line">
                    <span className="sr-only">
                      {tl("schedule.cols.actions")}
                    </span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => (
                  <tr
                    key={s.id}
                    className={cn(
                      "hover:bg-subtle",
                      s.archived_at && "opacity-70",
                    )}
                  >
                    <td className="h-row border-b border-hairline px-3">
                      <button
                        type="button"
                        onClick={() => setOpen(s.id)}
                        className="max-w-[240px] truncate text-start font-medium touch:min-h-11 text-ink hover:text-action hover:underline focus-visible:outline-2 focus-visible:outline-action"
                      >
                        {s.name}
                      </button>
                    </td>
                    <td className="border-b border-hairline px-3 text-ink-2">
                      {targetName(s)}
                    </td>
                    <td className="border-b border-hairline px-3 text-ink-3">
                      {cadenceText(s)}
                    </td>
                    <td className="border-b border-hairline px-3">
                      <Recipients s={s} />
                    </td>
                    <td className="border-b border-hairline px-3">
                      <span className="flex flex-wrap items-center gap-2">
                        <ScheduleState s={s} />
                        <ApprovalLink s={s} />
                      </span>
                    </td>
                    <td className="border-b border-hairline px-3 tabular-nums text-ink-3">
                      {s.next_run_at ? (
                        <span title={formatRelative(s.next_run_at)}>
                          {inZone(s.next_run_at, s)}
                        </span>
                      ) : (
                        <span className="text-ink-4">—</span>
                      )}
                    </td>
                    <td className="border-b border-hairline px-3 text-ink-3">
                      {s.last_run_at ? (
                        <span title={formatRelative(s.last_run_at)}>
                          {inZone(s.last_run_at, s)}
                          {s.last_run_status &&
                            s.last_run_status !== "sent" && (
                              <span className="block max-w-[180px] truncate text-[12px] text-warn-ink">
                                {tl(`schedule.runStatus.${s.last_run_status}`)}
                              </span>
                            )}
                        </span>
                      ) : (
                        <span className="text-ink-4">
                          {tl("schedule.never")}
                        </span>
                      )}
                    </td>
                    <td className="border-b border-hairline px-1 text-end">
                      {menuButton(s)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </PageBody>

      <ScheduleDrawer
        id={open}
        onClose={() => setOpen(null)}
        onEdit={(s) => {
          setOpen(null);
          setEditing(s);
        }}
        actionsFor={actionsFor}
        targetName={targetName}
        cadenceText={cadenceText}
      />
      <ScheduleDialog
        open={creating || !!editing}
        schedule={editing}
        onClose={() => {
          setCreating(false);
          setEditing(null);
        }}
        target={null}
      />
      <Dialog
        open={!!rejecting}
        onClose={() => setRejecting(null)}
        size="sm"
        title={tl("schedule.rejectTitle", { name: rejecting?.name ?? "" })}
        footer={
          <>
            <Button onClick={() => setRejecting(null)}>
              {tl("views.cancel")}
            </Button>
            <Button
              variant="dangerSolid"
              disabled={!reason.trim()}
              loading={reject.isPending}
              onClick={() =>
                rejecting &&
                reject.mutate(
                  { schedule: rejecting, reason: reason.trim() },
                  {
                    onSuccess: () => {
                      setRejecting(null);
                      setReason("");
                      toast(tl("schedule.rejected"), { tone: "ok" });
                    },
                    onError: fail,
                  },
                )
              }
            >
              {tl("schedule.reject")}
            </Button>
          </>
        }
      >
        <div ref={rejectRef} className="px-5 py-4">
          <Textarea
            label={tl("schedule.rejectReason")}
            value={reason}
            onChange={setReason}
            required
            rows={3}
            maxLength={500}
            autoFocus
          />
        </div>
      </Dialog>
    </div>
  );
}

function ScheduleDrawer({
  id,
  onClose,
  onEdit,
  actionsFor,
  targetName,
  cadenceText,
}: {
  id: string | null;
  onClose: () => void;
  onEdit: (s: ReportSchedule) => void;
  actionsFor: (s: ReportSchedule) => MenuEntry[];
  targetName: (s: ReportSchedule) => string;
  cadenceText: (s: ReportSchedule) => string;
}) {
  const { tl } = useReportsT();
  const ws = useReportWorkspace();
  const q = useSchedule(id);
  const runs = useScheduleRuns(id);
  const s = q.data;
  const next = s?.next_run_at
    ? formatInZones(s.next_run_at, s.cadence.timezone, ws.timeZone)
    : null;
  const items = s ? actionsFor(s) : [];
  return (
    <Drawer
      open={!!id}
      onClose={onClose}
      size="sm"
      title={s?.name ?? tl("schedule.title")}
      description={s ? `${targetName(s)} · ${cadenceText(s)}` : undefined}
      actions={
        s && items.length > 0 ? (
          <DropdownMenu
            label={tl("schedule.actionsFor", { name: s.name })}
            items={items}
            trigger={
              <Button
                size="sm"
                variant="ghost"
                aria-label={tl("schedule.actionsFor", { name: s.name })}
                className="px-1.5"
              >
                <IconMore size={16} />
              </Button>
            }
          />
        ) : undefined
      }
    >
      <div className="px-5 py-4">
      {q.isPending ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-5 w-1/2" />
          <Skeleton className="h-20 w-full" rounded="card" />
        </div>
      ) : q.isError || !s ? (
        <ErrorPanel error={q.error} onRetry={() => q.refetch()} compact />
      ) : (
        <div className="flex flex-col gap-5">
          {s.status === "pending_approval" && (
            <p className="m-0 rounded-control border border-warn-line bg-warn-tint px-3 py-2 text-[13px] text-warn-ink">
              {tl("schedule.pendingBanner")}
            </p>
          )}
          {s.status === "rejected" && (
            <div className="flex flex-col gap-2 rounded-control border border-block-line bg-block-tint px-3 py-2 text-[13px] text-block-ink">
              <span>
                {tl("schedule.rejectedBanner", {
                  reason: s.rejection_reason ?? "",
                })}
              </span>
              <div>
                <Button size="sm" onClick={() => onEdit(s)}>
                  {tl("schedule.editAndAsk")}
                </Button>
              </div>
            </div>
          )}
          <dl className="m-0 grid grid-cols-[120px_1fr] gap-x-4 gap-y-2.5 text-[13px]">
            <dt className="text-ink-4">{tl("schedule.cols.status")}</dt>
            <dd className="m-0 flex flex-wrap items-center gap-2">
              <ScheduleState s={s} />
              <ApprovalLink s={s} />
            </dd>
            <dt className="text-ink-4">{tl("schedule.cols.next")}</dt>
            <dd className="m-0 text-ink-2">
              {next ? (
                <>
                  {next.place}
                  {!next.same && (
                    <span className="block text-[12px] text-ink-4">
                      {tl("schedule.yourTime", { when: next.viewer })}
                    </span>
                  )}
                </>
              ) : (
                "—"
              )}
            </dd>
            <dt className="text-ink-4">{tl("schedule.cols.last")}</dt>
            <dd className="m-0 text-ink-2">
              {s.last_run_at ? inZone(s.last_run_at, s) : tl("schedule.never")}
            </dd>
            <dt className="text-ink-4">{tl("schedule.format")}</dt>
            <dd className="m-0 text-ink-2">
              {tl(`export.format.${s.format}`)}
            </dd>
            <dt className="text-ink-4">{tl("schedule.recipients")}</dt>
            <dd className="m-0">
              <ul className="m-0 flex list-none flex-col gap-1 p-0">
                {s.recipients.map((r) => (
                  <li
                    key={r.email}
                    className="flex min-w-0 items-center gap-1.5 text-ink-2"
                  >
                    <span className="truncate">
                      {r.name ? `${r.name} · ` : ""}
                      {r.email}
                    </span>
                    {r.external && (
                      <span className="inline-flex shrink-0 items-center gap-1 text-[11.5px] font-medium text-warn-ink">
                        <IconOutside size={11} />
                        {tl("schedule.external")}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </dd>
            {s.message && (
              <>
                <dt className="text-ink-4">{tl("schedule.message")}</dt>
                <dd className="m-0 whitespace-pre-wrap text-ink-2">
                  {s.message}
                </dd>
              </>
            )}
            {s.skip_if_empty && (
              <>
                <dt className="text-ink-4">{tl("schedule.whenEmpty")}</dt>
                <dd className="m-0 text-ink-2">{tl("schedule.skipIfEmpty")}</dd>
              </>
            )}
          </dl>
          <section
            aria-labelledby="schedule-runs"
            className="flex flex-col gap-2"
          >
            <h3
              id="schedule-runs"
              className="m-0 text-[13px] font-semibold text-ink"
            >
              {tl("schedule.runs")}
            </h3>
            {runs.query.isPending ? (
              <Skeleton className="h-16 w-full" rounded="card" />
            ) : runs.items.length === 0 ? (
              <p className="m-0 text-[13px] text-ink-4">
                {tl("schedule.never")}
              </p>
            ) : (
              <ol className="m-0 flex list-none flex-col p-0">
                {runs.items.map((r) => (
                  <li
                    key={r.id}
                    className="flex flex-col gap-0.5 border-b border-hairline py-2 last:border-0"
                  >
                    <span className="flex items-center justify-between gap-2">
                      <StatusText
                        tone={
                          r.status === "failed"
                            ? "block"
                            : r.status === "sent"
                              ? "ok"
                              : "neutral"
                        }
                      >
                        {tl(`schedule.runStatus.${r.status}`)}
                      </StatusText>
                      <span
                        className="text-[12px] tabular-nums text-ink-4"
                        title={formatDateTime(r.ran_at, { zone: true })}
                      >
                        {formatRelative(r.ran_at)}
                      </span>
                    </span>
                    <span className="text-[12px] text-ink-4">
                      {tl(`schedule.trigger.${r.trigger}`)} ·{" "}
                      {tl("schedule.sent", { count: r.recipient_count })}
                      {r.row_count !== null &&
                        ` · ${tl("viewer.rows", { count: r.row_count })}`}
                    </span>
                    {r.file_name && (
                      <span className="truncate text-[12px] text-ink-4">
                        {r.file_name}
                      </span>
                    )}
                    {r.error && (
                      <span className="text-[12px] text-block-ink">
                        {runErrorText(tl, r.error)}
                      </span>
                    )}
                  </li>
                ))}
              </ol>
            )}
            {runs.hasMore && (
              <div>
                <Button size="sm" variant="ghost" className="touch:h-11" onClick={() => runs.loadMore()} disabled={runs.isLoadingMore}>
                  {tl("schedule.runsMore")}
                </Button>
              </div>
            )}
          </section>
        </div>
      )}
      </div>
    </Drawer>
  );
}
