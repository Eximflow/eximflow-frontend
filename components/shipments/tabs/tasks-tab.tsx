"use client";

// SHP-03k Tasks — the work on this shipment: open first (overdue on top), then done. Quick add (title, due,
// assignee), tick to complete (instant; rolled back if the server refuses), priority, where the task came from (AI,
// a timer, tracking), checklist progress. Another person's edit → 412 → reload. Playbooks live in the tasks module.
import { useConfirmCompletion } from "@/components/tasks/confirm-completion";
import Link from "next/link";
import { useId, useState } from "react";
import { cn } from "@/lib/cn";
import { Button, Checkbox, Countdown, DateInput, EmptyState, IconPlus, Pill, Select, TextInput, useToast } from "@/components/ui";
import { AiMark } from "@/components/ai";
import { isApiError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { useCreateShipmentTask, useShipmentPeople, useShipmentTasks, useUpdateShipmentTask, type Task } from "@/lib/api/shipments";
import { looseT, useShipT } from "../i18n";
import { useShipmentRecord } from "../record/context";
import { Section, SectionState, TabTitle } from "./section";

function TaskRow({ task }: { task: Task }) {
  const t = useShipT();
  const l = looseT(t);
  const toast = useToast();
  const errorText = useErrorText();
  const ctx = useShipmentRecord();
  const people = useShipmentPeople();
  const update = useUpdateShipmentTask(ctx.id);
  const done = task.status === "done";
  const confirmCompletion = useConfirmCompletion();
  const toggle = (on: boolean) =>
    (!on || confirmCompletion([task])) && update.mutate(
      { task, body: { status: on ? "done" : "open" } },
      {
        onSuccess: () => on && toast(t("tasks.done", { title: task.title }), { tone: "ok", undo: () => update.mutate({ task: { ...task, version: task.version + 1 }, body: { status: "open" } }) }),
        onError: (e) => toast(isApiError(e, "precondition_failed") ? t("tasks.changed") : errorText(e), { tone: "block" }),
      },
    );
  return (
    <li className={cn("flex items-start gap-3 py-2.5", done && "opacity-70")}>
      <span className="pt-0.5">
        <Checkbox checked={done} onChange={toggle} disabled={!ctx.canWrite || task.status === "cancelled"} ariaLabel={done ? t("tasks.reopen", { title: task.title }) : t("tasks.complete", { title: task.title })} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/tasks?id=${encodeURIComponent(task.id)}`} className={cn("text-[13.5px] hover:text-action", done ? "text-ink-4 line-through decoration-ink-5" : "text-ink")}>
            {task.title}
          </Link>
          {task.priority === "urgent" || task.priority === "high" ? <Pill tone={task.priority === "urgent" ? "block" : "warn"}>{l(`tasks.priority.${task.priority}`, task.priority)}</Pill> : null}
          {task.source === "ai" && (
            <span className="inline-flex items-center gap-1 text-[11.5px] text-ink-4">
              <AiMark size={11} />
              {t("tasks.fromAi")}
            </span>
          )}
          {(task.source === "timer" || task.source === "tracking") && <span className="text-[11.5px] text-ink-4">{l(`tasks.source.${task.source}`, task.source)}</span>}
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-ink-4">
          <span>{people.nameOf(task.assignee_user_id) ?? t("tasks.unassigned")}</span>
          {task.status !== "open" && task.status !== "done" && <span>{task.status_label}</span>}
          {task.checklist_total > 0 && <span className="tabular-nums">{t("tasks.checklist", { done: task.checklist_done, total: task.checklist_total })}</span>}
        </div>
      </div>
      {task.due_at && !done && <Countdown to={task.due_at} className="shrink-0 pt-0.5" />}
    </li>
  );
}

export function TasksTab() {
  const t = useShipT();
  const toast = useToast();
  const errorText = useErrorText();
  const formId = useId();
  const ctx = useShipmentRecord();
  const people = useShipmentPeople();
  const tasks = useShipmentTasks(ctx.id);
  const create = useCreateShipmentTask(ctx.id);
  const [title, setTitle] = useState("");
  const [due, setDue] = useState<string | null>(null);
  const [assignee, setAssignee] = useState(ctx.detail.owner_user_id ?? "");
  const [showDone, setShowDone] = useState(false);
  const items = tasks.items ?? [];
  const open = items.filter((x) => x.status !== "done" && x.status !== "cancelled").sort((a, b) => Number(b.overdue) - Number(a.overdue) || (Date.parse(a.due_at ?? "9999-12-31") || 0) - (Date.parse(b.due_at ?? "9999-12-31") || 0));
  const done = items.filter((x) => x.status === "done" || x.status === "cancelled");

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    create.mutate(
      { title: title.trim(), due_at: due ? `${due}T12:00:00Z` : null, assignee_user_id: assignee || null },
      { onSuccess: () => (setTitle(""), setDue(null), toast(t("tasks.added"), { tone: "ok" })), onError: (err) => toast(errorText(err), { tone: "block" }) },
    );
  };

  return (
    <div className="flex flex-col gap-4" data-screen="SHP-03k">
      <TabTitle screen="SHP-03k">{t("record.tabs.tasks")}</TabTitle>
      <Section
        title={t("tasks.title")}
        count={open.length}
        actions={
          <Link href="/settings/playbooks" className="hit-y text-[12.5px] font-medium text-action hover:underline">
            {t("tasks.playbook")}
          </Link>
        }
      >
        {ctx.canWrite && (
          <form id={formId} onSubmit={add} className="mb-3 grid gap-2 rounded-control border border-hairline bg-subtle/50 p-2.5 sm:grid-cols-[1fr_160px_180px_auto] sm:items-end">
            <TextInput label={t("tasks.newTitle")} labelHidden placeholder={t("tasks.newPlaceholder")} value={title} onChange={setTitle} maxLength={200} />
            <DateInput label={t("tasks.due")} labelHidden placeholder={t("tasks.due")} value={due} onChange={setDue} />
            <Select label={t("tasks.assignee")} labelHidden value={assignee} onChange={setAssignee} options={people.people.map((p) => ({ value: p.id, label: p.name }))} placeholder={t("tasks.assignee")} />
            <Button type="submit" variant="secondary" icon={<IconPlus size={13} />} loading={create.isPending} disabled={!title.trim()}>
              {t("tasks.add")}
            </Button>
          </form>
        )}
        <SectionState loading={tasks.query.isLoading} error={tasks.query.error} onRetry={() => tasks.query.refetch()} rows={4} />
        {!tasks.query.isLoading && items.length === 0 && <EmptyState compact drawing="inbox" title={t("tasks.empty")}>{t("tasks.emptyBody")}</EmptyState>}
        {open.length > 0 && (
          <ul className="m-0 flex list-none flex-col divide-y divide-hairline p-0">
            {open.map((x) => (
              <TaskRow key={x.id} task={x} />
            ))}
          </ul>
        )}
        {!tasks.query.isLoading && items.length > 0 && open.length === 0 && <p className="m-0 py-2 text-[13px] text-ok-ink">{t("tasks.allDone")}</p>}
        {done.length > 0 && (
          <div className="mt-2 border-t border-hairline pt-2">
            <button type="button" aria-expanded={showDone} onClick={() => setShowDone((s) => !s)} className="rounded-sm text-[12.5px] text-ink-4 hover:text-ink touch:min-h-11">
              {showDone ? t("tasks.hideDone") : t("tasks.showDone", { count: done.length })}
            </button>
            {showDone && (
              <ul className="m-0 flex list-none flex-col divide-y divide-hairline p-0">
                {done.map((x) => (
                  <TaskRow key={x.id} task={x} />
                ))}
              </ul>
            )}
          </div>
        )}
        {tasks.hasMore && (
          <Button size="sm" variant="ghost" onClick={() => tasks.loadMore()} loading={tasks.isLoadingMore} className="mt-2">
            {t("tasks.more")}
          </Button>
        )}
      </Section>
    </div>
  );
}
