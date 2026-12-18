// TSK-01 My tasks
"use client";

import { useConfirmCompletion } from "@/components/tasks/confirm-completion";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { KeyHints } from "@/components/operations/shared";
import { useT } from "@/lib/i18n";
import { useNow } from "@/lib/use-now";
import { dayKey } from "@/lib/dates";
import { dueThisWeek } from "./due-week";
import { formatRelative } from "@/lib/format";
import { getLocaleContext } from "@/lib/locale-context";
import { usePermission } from "@/lib/permissions";
import { useErrorText } from "@/lib/i18n/errors";
import { BulkBar, ListPage, isTyping, usePhone, useListState, type BulkAction, type FilterField, type QuickFilter } from "@/components/patterns";
import { Board } from "@/components/views";
import { Button, DateTimeInput, Dialog, Segmented, Select, useToast } from "@/components/ui";
import { AiMark } from "@/components/ai";
import { IconArchive, IconCalendar, IconCheck, IconFlag, IconPlus, IconUser } from "@/components/ui/icons";
import { useShortcut } from "@/components/shell/shortcuts";
import { usePaletteAction } from "@/components/shell/palette-actions";
import {
  DUE_BUCKETS,
  TASK_BOARD,
  groupByDue,
  groupByRecord,
  groupByStatus,
  isClosed,
  recordHref,
  taskQuery,
  toggleDone,
  type Task,
  type TaskPriority,
  type TaskScope,
  type TaskUpdate,
} from "@/lib/api/operations";
import { personName, useArchiveTask, useBulkUpdateTasks, useMeId, useRestoreTask, useTasks, useUpdateTask, useWorkspacePeople } from "@/lib/api/operations/hooks";
import { CreateTaskDrawer, TaskDrawer, type TaskDrawerFocus } from "./task-drawer";
import { TaskRow, dueTone } from "./task-row";
import { ApplyPlaybookDialog } from "./apply-playbook-dialog";
import { useHomeAttention } from "@/components/operations/attention";

const SCOPES: TaskScope[] = ["mine", "team", "unassigned", "overdue", "done"];
const PRIORITIES: TaskPriority[] = ["urgent", "high", "normal", "low"];

export function TasksScreen() {
  const t = useT("tasks");
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const toast = useToast();
  const errorText = useErrorText();
  const phone = usePhone();
  const now = useNow(30_000);
  const minute = Math.floor(now / 60_000);
  const meId = useMeId();
  const tz = (getLocaleContext().workspaceTimeZone ?? getLocaleContext().timeZone);
  const people = useWorkspacePeople();
  useHomeAttention();
  const canWrite = usePermission("trade:write");
  const canArchived = usePermission("records:archived");

  const scope = (SCOPES as string[]).includes(params.get("scope") ?? "") ? (params.get("scope") as TaskScope) : "mine";
  const completedScope = params.get("completed") === "mine" ? "mine" : "team";
  const openId = params.get("task") ?? params.get("id");
  const focus = (params.get("focus") as TaskDrawerFocus) ?? null;
  const creating = params.get("new") === "1";
  const applyShipment = params.get("apply") === "playbook" ? params.get("shipment") : null;

  const setParams = useCallback(
    (patch: Record<string, string | null>, mode: "push" | "replace" = "replace") => {
      const next = new URLSearchParams(window.location.search);
      for (const [k, v] of Object.entries(patch)) {
        if (v === null) next.delete(k);
        else next.set(k, v);
      }
      const qs = next.toString();
      const url = `${pathname}${qs ? `?${qs}` : ""}`;
      if (mode === "push") router.push(url, { scroll: false });
      else router.replace(url, { scroll: false });
    },
    [pathname, router],
  );

  const fields = useMemo<FilterField<Task>[]>(
    () => [
      { id: "priority", label: t("fields.priority"), type: "enum", options: PRIORITIES.map((p) => ({ value: p, label: t(`priority.${p}`) })), value: (r) => r.priority },
      { id: "status", label: t("fields.status"), type: "enum", options: TASK_BOARD.map((s) => ({ value: s, label: t(`status.${s}`) })), value: (r) => r.status },
      { id: "assignee", label: t("fields.assignee"), type: "user", options: (people.data ?? []).map((p) => ({ value: p.id, label: p.name })), value: (r) => r.assignee_user_id },
      { id: "record", label: t("fields.recordType"), type: "enum", options: ["shipment", "sales_order", "purchase_order", "quotation", "invoice", "party", "letter_of_credit", "document"].map((k) => ({ value: k, label: t(`recordTypes.${k as "shipment"}`) })), value: (r) => r.subject_type },
      { id: "source", label: t("fields.source"), type: "enum", options: (["manual", "ai", "timer", "tracking"] as const).map((k) => ({ value: k, label: t(`sources.${k}`) })), value: (r) => r.source },
      { id: "due", label: t("fields.due"), type: "date", value: (r) => r.due_at },
    ],
    [t, people.data],
  );
  const today = dayKey(now, tz);
  const quick = useMemo<QuickFilter[]>(
    () => [
      { id: "urgent", label: t("quick.urgent"), clauses: [{ field: "priority", op: "in", values: ["urgent", "high"] }] },
      { id: "week", label: t("quick.week"), clauses: [dueThisWeek(today)] },
      { id: "blocked", label: t("quick.blocked"), clauses: [{ field: "status", op: "in", values: ["blocked", "waiting_external"] }] },
      { id: "ai", label: t("quick.ai"), clauses: [{ field: "source", op: "in", values: ["ai"] }] },
    ],
    [t, today],
  );
  const list = useListState<Task>({ page: "tasks", fields, quickFilters: quick, defaults: { group: "due" } });
  const view = list.view === "board" ? "board" : "list";

  // The server query for the tab; the board also shows done work (recently completed) so cards can move there.
  const query = useMemo(() => {
    const q = { ...taskQuery(scope, new Date(minute * 60_000).toISOString(), completedScope) };
    if (view === "board" && scope !== "done") delete q.open;
    if (list.archived && canArchived) q.include_archived = true;
    return q;
  }, [scope, minute, view, list.archived, canArchived, completedScope]);
  const tasks = useTasks(query);
  const rows = useMemo(() => {
    let r = list.apply(tasks.items, { search: (x) => `${x.title} ${x.subject?.label ?? ""} ${x.detail ?? ""}` });
    // The board shows open work and what was finished in the last two weeks.
    if (view === "board" && scope !== "done") r = r.filter((x) => !isClosed(x.status) || (x.status === "done" && (!x.completed_at || now - Date.parse(x.completed_at) < 14 * 86_400_000)));
    return r;
  }, [tasks.items, list, view, now, scope]);

  const groups = useMemo(() => {
    if (list.group === "record") return groupByRecord(rows).map((g) => ({ key: g.key, label: g.tasks[0]?.subject?.label ?? t("groups.noRecord"), tasks: g.tasks }));
    if (list.group === "status") return groupByStatus(rows).map((g) => ({ key: g.key, label: t(`status.${g.key}`), tasks: g.tasks }));
    if (list.group === "due" || !list.group) {
      // Finished tasks (the Done tab, or archived ones shown) group last, most recently completed first.
      const closed = rows.filter((x) => isClosed(x.status)).sort((a, b) => (b.completed_at ?? "").localeCompare(a.completed_at ?? ""));
      return [
        ...groupByDue(rows, now, tz)
          .sort((a, b) => DUE_BUCKETS.indexOf(a.key) - DUE_BUCKETS.indexOf(b.key))
          .map((g) => ({ key: g.key as string, label: t(`buckets.${g.key}`), tasks: g.tasks })),
        ...(closed.length ? [{ key: "closed", label: t("buckets.closed"), tasks: closed }] : []),
      ];
    }
    return [{ key: "all", label: "", tasks: rows }];
  }, [rows, list.group, now, tz, t]);
  const ordered = useMemo(() => groups.flatMap((g) => g.tasks), [groups]);

  /* ---------------------------------------------------------------- selection and keyboard */
  const [active, setActive] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const lastPicked = useRef<string | null>(null);
  const update = useUpdateTask();
  const bulk = useBulkUpdateTasks();
  const archive = useArchiveTask();
  const restore = useRestoreTask();
  const [bulkDialog, setBulkDialog] = useState<null | { kind: "assign" | "due" | "priority"; rows: Task[]; clear: () => void }>(null);

  const confirmCompletion = useConfirmCompletion();
  const toggle = (task: Task) => {
    if (!confirmCompletion([task])) return;
    const status = toggleDone(task);
    update.mutate(
      { id: task.id, version: task.version, patch: { status } },
      {
        onSuccess: (saved) => {
          if (status === "done") toast(t("toast.completed", { title: task.title }), { tone: "ok", undo: () => update.mutate({ id: saved.id, version: saved.version, patch: { status: "open" } }) });
        },
        onError: (e) => toast(errorText(e), { tone: "block", action: { label: t("toast.reload"), onClick: () => tasks.query.refetch() } }),
      },
    );
  };
  const openTask = (id: string, f: TaskDrawerFocus = null) => setParams({ task: id, id: null, focus: f }, "push");
  const pick = (id: string, on: boolean, shift: boolean) => {
    setSelected((cur) => {
      const next = new Set(cur);
      if (shift && lastPicked.current) {
        const a = ordered.findIndex((x) => x.id === lastPicked.current);
        const b = ordered.findIndex((x) => x.id === id);
        for (const x of ordered.slice(Math.min(a, b), Math.max(a, b) + 1)) next.add(x.id);
      } else if (on) next.add(id);
      else next.delete(id);
      return next;
    });
    lastPicked.current = id;
  };

  const move = (dir: 1 | -1) => {
    if (!ordered.length) return;
    const i = ordered.findIndex((x) => x.id === active);
    const next = ordered[Math.max(0, Math.min(ordered.length - 1, i < 0 ? 0 : i + dir))];
    setActive(next.id);
    const el = document.querySelector<HTMLElement>(`[data-task-id="${next.id}"]`);
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: "nearest" });
  };
  const activeTask = ordered.find((x) => x.id === active) ?? null;
  const drawerOpen = !!openId || creating || !!applyShipment;
  const keysOn = view === "list" && !drawerOpen;
  useShortcut(keysOn ? { id: "tasks-next", keys: "j", group: "lists", label: t("keys.next"), run: () => move(1) } : null);
  useShortcut(keysOn ? { id: "tasks-prev", keys: "k", group: "lists", label: t("keys.prev"), run: () => move(-1) } : null);
  useShortcut(keysOn && canWrite ? { id: "tasks-complete", keys: "x", group: "lists", label: t("keys.complete"), run: () => activeTask && toggle(activeTask) } : null);
  useShortcut(keysOn ? { id: "tasks-open", keys: "e", group: "lists", label: t("keys.open"), run: () => activeTask && openTask(activeTask.id) } : null);
  useShortcut(keysOn && canWrite ? { id: "tasks-assign", keys: "a", group: "lists", label: t("keys.assign"), run: () => activeTask && openTask(activeTask.id, "assignee") } : null);
  useShortcut(keysOn && canWrite ? { id: "tasks-due", keys: "d", group: "lists", label: t("keys.due"), run: () => activeTask && openTask(activeTask.id, "due") } : null);
  useShortcut(keysOn && canWrite ? { id: "tasks-select", keys: "s", group: "lists", label: t("keys.select"), run: () => activeTask && pick(activeTask.id, !selected.has(activeTask.id), false) } : null);
  usePaletteAction(canWrite ? { id: "tasks-new", label: t("actions.new"), keywords: t("actions.newKw"), icon: "plus", run: () => setParams({ new: "1" }, "push") } : null);

  // Esc on the page clears the active row (drawers handle their own Esc).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isTyping(e) && !drawerOpen) setActive(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen]);

  /* ---------------------------------------------------------------- bulk */
  const runBulk = (rowsIn: Task[], patch: TaskUpdate, clear: () => void, label: (n: number) => string) =>
    bulk.mutate(
      { tasks: rowsIn, patch },
      {
        onSuccess: (out) => {
          clear();
          toast(out.failed.length ? t("toast.bulkPartial", { ok: out.ok.length, failed: out.failed.length }) : label(out.ok.length), { tone: out.failed.length ? "warn" : "ok" });
          if (out.failed.length) setSelected(new Set(out.failed.map((f) => f.id)));
        },
        onError: (e) => toast(errorText(e), { tone: "block" }),
      },
    );
  const bulkActions: BulkAction<Task>[] = canWrite
    ? [
        { id: "complete", label: t("bulk.complete"), icon: <IconCheck size={14} />, run: (r, clear) => { if (confirmCompletion(r)) runBulk(r, { status: "done" }, clear, (n) => t("toast.bulkCompleted", { count: n })); }, disabledReason: (r) => (r.every((x) => x.status === "done") ? t("bulk.allDone") : null) },
        { id: "assign", label: t("bulk.assign"), icon: <IconUser size={14} />, run: (r, clear) => setBulkDialog({ kind: "assign", rows: r, clear }) },
        { id: "due", label: t("bulk.reschedule"), icon: <IconCalendar size={14} />, run: (r, clear) => setBulkDialog({ kind: "due", rows: r, clear }) },
        { id: "priority", label: t("bulk.priority"), icon: <IconFlag size={14} />, run: (r, clear) => setBulkDialog({ kind: "priority", rows: r, clear }) },
        {
          id: "archive",
          label: t("bulk.archive"),
          icon: <IconArchive size={14} />,
          tone: "danger",
          run: async (r, clear) => {
            const results = await Promise.allSettled(r.map((x) => archive.mutateAsync({ id: x.id, version: x.version })));
            const ok = r.filter((_, i) => results[i].status === "fulfilled");
            clear();
            toast(t("toast.bulkArchived", { count: ok.length }), canArchived ? { undo: () => ok.forEach((x) => restore.mutate(x.id)) } : {});
          },
        },
      ]
    : [];
  const selectedRows = ordered.filter((x) => selected.has(x.id));

  /* ---------------------------------------------------------------- render */
  const counts = useScopeCounts(meId, minute);
  const scopeTabs = (
    <div className="flex flex-wrap gap-2">
    <Segmented
      label={t("scopes.label")}
      value={scope}
      onChange={(s) => setParams({ scope: s === "mine" ? null : s })}
      items={SCOPES.map((s) => ({
        key: s,
        label: (
          <>
            {t(`scopes.${s}`)}
            {s !== "done" && counts[s] !== undefined && <span className="tabular font-normal">{counts[s]}</span>}
          </>
        ),
      }))}
      className="mt-1 max-w-none flex-nowrap whitespace-nowrap"
    />
    {scope === "done" && (
      <Segmented
        label={t("scopes.done")}
        value={completedScope}
        onChange={(s) => setParams({ completed: s === "mine" ? "mine" : null })}
        items={[{ key: "team", label: t("scopes.team") }, { key: "mine", label: t("scopes.mine") }]}
        className="mt-1"
      />
    )}
    </div>
  );
  const emptyCopy = list.isFiltered ? null : { title: t(`empty.${scope}.title`), body: t(`empty.${scope}.body`) };

  return (
    <>
      <ListPage
        list={list}
        screen="TSK-01"
        title={t("title")}
        noun={t("noun")}
        count={ordered.length || null}
        meta={<div className="no-scrollbar -mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">{scopeTabs}</div>}
        views={["list", "board"]}
        primaryAction={canWrite ? { label: t("actions.new"), onClick: () => setParams({ new: "1" }, "push"), shortcut: "C" } : null}
        archivable={canArchived}
        savedViews={false}
        rememberView={false}
        groupOptions={[
          { id: "due", label: t("groupBy.due") },
          { id: "record", label: t("groupBy.record") },
          { id: "status", label: t("groupBy.status") },
        ]}
        sortOptions={[
          { id: "due", label: t("fields.due") },
          { id: "priority", label: t("fields.priority") },
        ]}
        searchPlaceholder={t("search")}
        loading={tasks.query.isLoading}
        error={tasks.query.error}
        onRetry={() => tasks.query.refetch()}
        isEmpty={ordered.length === 0}
        empty={emptyCopy ?? { title: t("empty.filtered") }}
      >
        {(v) =>
          v === "board" ? (
            <TaskBoard rows={rows} people={people.data} now={now} readOnly={!canWrite} onOpen={(id) => openTask(id)} onMove={async (task, status) => {
              if (status === "done" && !confirmCompletion([task])) throw new Error(t("drawer.reopen"));
              return update.mutateAsync({ id: task.id, version: task.version, patch: { status } });
            }} />
          ) : (
            <div aria-label={t("title")} className="flex flex-col gap-5" data-testid="task-list">
              {groups.map((g) => (
                <section key={g.key} aria-labelledby={`g-${g.key}`}>
                  {g.label && (
                    <h2 id={`g-${g.key}`} className={cn("eyebrow m-0 mb-1.5 flex items-center gap-2", g.key === "overdue" && "text-block-ink")}>
                      {g.label}
                      <span className="tabular font-normal normal-case tracking-normal text-ink-5">{g.tasks.length}</span>
                    </h2>
                  )}
                  <div className="overflow-hidden rounded-card border border-hairline bg-panel shadow-raise">
                    {g.tasks.map((task) => (
                      <TaskRow
                        key={task.id}
                        task={task}
                        people={people.data}
                        now={now}
                        readOnly={!canWrite || !!task.archived_at}
                        active={task.id === active}
                        selected={selected.has(task.id)}
                        selectable={canWrite}
                        selectionActive={selected.size > 0}
                        onSelect={(on, shift) => pick(task.id, on, shift)}
                        onToggle={() => toggle(task)}
                        onOpen={() => {
                          setActive(task.id);
                          openTask(task.id);
                        }}
                        hideRecord={list.group === "record"}
                        swipe={phone}
                      />
                    ))}
                  </div>
                </section>
              ))}
              {tasks.hasMore && (
                <div className="flex justify-center">
                  <Button variant="secondary" loading={tasks.isLoadingMore} onClick={() => tasks.loadMore()}>
                    {t("loadMore")}
                  </Button>
                </div>
              )}
              <KeyHints
                label={t("keys.label")}
                className="hidden pt-1 shell:flex"
                items={
                  canWrite
                    ? [
                        ["J K", t("keys.short.move")],
                        ["X", t("keys.short.complete")],
                        ["E", t("keys.short.open")],
                        ["A", t("keys.short.assign")],
                        ["D", t("keys.short.due")],
                        ["S", t("keys.short.select")],
                        ["C", t("keys.short.new")],
                      ]
                    : [
                        ["J K", t("keys.short.move")],
                        ["E", t("keys.short.open")],
                      ]
                }
              />
            </div>
          )
        }
      </ListPage>

      {canWrite && <BulkBar rows={selectedRows} actions={bulkActions} onClear={() => setSelected(new Set())} />}

      {canWrite && phone && !drawerOpen && selectedRows.length === 0 && (
        <button
          type="button"
          onClick={() => setParams({ new: "1" }, "push")}
          className="press fixed bottom-[calc(76px+env(safe-area-inset-bottom))] end-4 z-30 flex h-12 items-center gap-2 rounded-full bg-ink px-5 text-[14px] font-medium text-on-ink shadow-overlay"
        >
          <IconPlus size={16} />
          {t("actions.new")}
        </button>
      )}

      <TaskDrawer id={openId} focus={focus} onClose={() => setParams({ task: null, id: null, focus: null })} />
      {creating && (
      <CreateTaskDrawer
        key={`${params.get("subject_type") ?? ""}:${params.get("subject_id") ?? ""}`}
        open={creating}
        onClose={() => setParams({ new: null, subject_type: null, subject_id: null, title: null })}
        prefill={{ subject_type: params.get("subject_type"), subject_id: params.get("subject_id"), title: params.get("title") }}
        onCreated={(task) => setParams({ new: null, subject_type: null, subject_id: null, title: null, task: task.id })}
      />
      )}
      {applyShipment && <ApplyPlaybookDialog shipmentId={applyShipment} onClose={() => setParams({ apply: null, shipment: null })} />}
      {bulkDialog && (
        <BulkDialog
          kind={bulkDialog.kind}
          count={bulkDialog.rows.length}
          people={people.data ?? []}
          busy={bulk.isPending}
          onClose={() => setBulkDialog(null)}
          onApply={(patch) => {
            const d = bulkDialog;
            setBulkDialog(null);
            runBulk(d.rows, patch, d.clear, (n) => t(d.kind === "assign" ? "toast.bulkAssigned" : d.kind === "due" ? "toast.bulkRescheduled" : "toast.bulkPriority", { count: n }));
          }}
        />
      )}
    </>
  );
}

/** Counts on the scope tabs (each tab's own query; cached, so switching tabs is instant). */
function useScopeCounts(meId: string, minute: number): Partial<Record<TaskScope, number>> {
  const iso = new Date(minute * 60_000).toISOString();
  const mine = useTasks(taskQuery("mine"));
  const team = useTasks(taskQuery("team"));
  const unassigned = useTasks(taskQuery("unassigned"));
  const overdue = useTasks(useMemo(() => taskQuery("overdue", iso), [iso]));
  void meId;
  return { mine: mine.items.length, team: team.items.length, unassigned: unassigned.items.length, overdue: overdue.items.length };
}

/* ------------------------------------------------------------------ board */

function TaskBoard({ rows, people, now, readOnly, onOpen, onMove }: { rows: Task[]; people: ReturnType<typeof useWorkspacePeople>["data"]; now: number; readOnly: boolean; onOpen: (id: string) => void; onMove: (task: Task, status: Task["status"]) => Promise<unknown> }) {
  const t = useT("tasks");
  const groups = groupByStatus(rows);
  const columns = TASK_BOARD.map((s) => ({ key: s, label: t(`status.${s}`), items: groups.find((g) => g.key === s)?.tasks ?? [] }));
  return (
    <Board<Task>
      label={t("board.label")}
      columns={columns}
      getId={(x) => x.id}
      getLabel={(x) => `${x.title}${x.subject ? ` · ${x.subject.label}` : ""}`}
      onOpen={(x) => onOpen(x.id)}
      emptyText={t("board.empty")}
      lockedReason={readOnly ? t("board.readOnly") : undefined}
      move={readOnly ? undefined : { onMove: (task, _from, to) => onMove(task, to as Task["status"]) }}
      renderCard={(x) => {
        const tone = dueTone(x, now);
        const owner = personName(people, x.assignee_user_id);
        const href = x.subject ? recordHref(x.subject.type, x.subject.id) : null;
        return (
          <>
            <span className={cn("flex items-start gap-1.5 text-[13px] leading-[18px]", x.status === "done" && "text-ink-4 line-through")}>
              {x.source === "ai" && <AiMark size={12} className="mt-[3px]" />}
              {x.title}
            </span>
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-ink-4">
              {x.subject && (href ? <Link href={href} onClick={(e) => e.stopPropagation()} className="mono text-ink-3 hover:text-action">{x.subject.label}</Link> : <span className="mono">{x.subject.label}</span>)}
              {x.due_at && <span className={cn("tabular", tone === "block" ? "font-medium text-block-ink" : tone === "warn" ? "text-warn-ink" : "")} suppressHydrationWarning>{formatRelative(x.due_at, now)}</span>}
              {x.checklist_total > 0 && <span className="tabular">{x.checklist_done}/{x.checklist_total}</span>}
              {owner && <span className="ms-auto truncate">{owner}</span>}
            </span>
          </>
        );
      }}
    />
  );
}

/* ------------------------------------------------------------------ bulk dialogs */

function BulkDialog({ kind, count, people, busy, onClose, onApply }: { kind: "assign" | "due" | "priority"; count: number; people: { id: string; name: string; canTrade: boolean }[]; busy: boolean; onClose: () => void; onApply: (patch: TaskUpdate) => void }) {
  const t = useT("tasks");
  const tz = getLocaleContext().timeZone;
  const [assignee, setAssignee] = useState("");
  const [due, setDue] = useState<string | null>(null);
  const [priority, setPriority] = useState<TaskPriority>("high");
  const title = kind === "assign" ? t("bulk.assignTitle", { count }) : kind === "due" ? t("bulk.rescheduleTitle", { count }) : t("bulk.priorityTitle", { count });
  const apply = () => onApply(kind === "assign" ? { assignee_user_id: assignee || null } : kind === "due" ? { due_at: due } : { priority });
  return (
    <Dialog
      open
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("create.cancel")}
          </Button>
          <Button variant="primary" onClick={apply} loading={busy} disabled={kind === "due" && !due}>
            {kind === "assign" ? t("bulk.assignApply", { count }) : kind === "due" ? t("bulk.rescheduleApply", { count }) : t("bulk.priorityApply", { count })}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 px-5 py-4">
        {kind === "assign" && <Select label={t("fields.assignee")} value={assignee} onChange={setAssignee} options={[{ value: "", label: t("row.unassigned") }, ...people.filter((p) => p.canTrade).map((p) => ({ value: p.id, label: p.name }))]} />}
        {kind === "due" && <DateTimeInput label={t("fields.due")} value={due} onChange={setDue} timeZone={tz} />}
        {kind === "priority" && <Select label={t("fields.priority")} value={priority} onChange={(v) => setPriority(v as TaskPriority)} options={PRIORITIES.map((p) => ({ value: p, label: t(`priority.${p}`) }))} />}
      </div>
    </Dialog>
  );
}
