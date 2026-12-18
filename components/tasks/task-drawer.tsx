// TSK-02 Task (drawer): read and edit one task, or create one (from My tasks or any record's Tasks tab via URL).
"use client";

import { useConfirmCompletion } from "@/components/tasks/confirm-completion";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { afterDeadline } from "./reminder";
import { useT } from "@/lib/i18n";
import { formatDateTime } from "@/lib/format";
import { getLocaleContext } from "@/lib/locale-context";
import { usePermission } from "@/lib/permissions";
import { versionOf, type ApiError, type SubjectType } from "@/lib/api/core";
import { useErrorText } from "@/lib/i18n/errors";
import { CommentsPanel, HistoryList, useRecordWrite } from "@/components/patterns";
import { Banner, Button, Checkbox, DateTimeInput, Drawer, DropdownMenu, IconButton, RecordPicker, Segmented, Select, TextInput, Textarea, useToast, type MenuEntry } from "@/components/ui";
import { AiMark } from "@/components/ai";
import { IconArchive, IconCopy, IconMore, IconPlus, IconRestore, IconTrash } from "@/components/ui/icons";
import { MAX_CHECKLIST_ITEMS, TASK_BOARD, checklistProgress, recordHref, taskUpdateRefusal, type Task, type TaskPriority, type TaskStatus, type TaskUpdate } from "@/lib/api/operations";
import {
  useAddChecklistItem,
  useArchiveTask,
  useCreateTask,
  useRemoveChecklistItem,
  useRestoreTask,
  useTask,
  useUpdateChecklistItem,
  useUpdateTask,
  useWorkspacePeople,
} from "@/lib/api/operations/hooks";

const PRIORITIES: TaskPriority[] = ["urgent", "high", "normal", "low"];
export const TASK_RECORD_TYPES: SubjectType[] = ["shipment", "sales_order", "purchase_order", "quotation", "invoice", "party", "letter_of_credit", "document"];

export type TaskDrawerFocus = "assignee" | "due" | null;

export function TaskDrawer({ id, onClose, focus }: { id: string | null; onClose: () => void; focus?: TaskDrawerFocus }) {
  const t = useT("tasks");
  const task = useTask(id);
  return (
    <Drawer open={!!id} onClose={onClose} size="md" title={t("drawer.title")} actions={task.data ? <TaskMenu task={task.data} onClose={onClose} /> : null}>
      {task.isLoading ? (
        <DrawerSkeleton />
      ) : task.isError ? (
        <div className="p-5">
          <Banner tone="block">{(task.error as ApiError)?.status === 404 ? t("drawer.notFound") : t("drawer.loadFailed")}</Banner>
        </div>
      ) : task.data ? (
        <TaskBody task={task.data} focus={focus ?? null} onClose={onClose} />
      ) : null}
    </Drawer>
  );
}

function DrawerSkeleton() {
  return (
    <div className="flex flex-col gap-4 p-5" aria-hidden="true">
      <span className="skeleton h-7 w-3/4" />
      <span className="skeleton h-5 w-32" />
      <span className="skeleton h-8 w-full" />
      <div className="grid grid-cols-2 gap-3">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="skeleton h-14" />
        ))}
      </div>
      <span className="skeleton h-24 w-full" />
    </div>
  );
}

function TaskMenu({ task, onClose }: { task: Task; onClose: () => void }) {
  const t = useT("tasks");
  const toast = useToast();
  const canWrite = usePermission("trade:write");
  const canRestore = usePermission("records:archived");
  const archive = useArchiveTask();
  const restore = useRestoreTask();
  const errorText = useErrorText();
  const items: MenuEntry[] = [
    {
      key: "copy",
      label: t("drawer.copyLink"),
      icon: <IconCopy size={14} />,
      onSelect: () => {
        void navigator.clipboard?.writeText(`${window.location.origin}/tasks?task=${task.id}`).catch(() => undefined);
        toast(t("drawer.linkCopied"), { tone: "info" });
      },
    },
  ];
  if (canWrite && !task.archived_at)
    items.push({ kind: "separator", key: "sep" }, {
      key: "archive",
      label: t("drawer.archive"),
      icon: <IconArchive size={14} />,
      tone: "danger",
      onSelect: () =>
        archive.mutate(
          { id: task.id, version: task.version },
          {
            onSuccess: () => {
              toast(t("drawer.archived", { title: task.title }), canRestore ? { undo: () => restore.mutate(task.id) } : {});
              onClose();
            },
            onError: (e) => toast(errorText(e), { tone: "block" }),
          },
        ),
    });
  if (task.archived_at && canRestore)
    items.push({ key: "restore", label: t("drawer.restore"), icon: <IconRestore size={14} />, onSelect: () => restore.mutate(task.id, { onError: (e) => toast(errorText(e), { tone: "block" }) }) });
  return <DropdownMenu label={t("drawer.more")} items={items} trigger={<IconButton label={t("drawer.more")} icon={<IconMore size={16} />} />} />;
}

function Prop({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <span className="text-[12px] font-medium text-ink-4">{label}</span>
      {children}
    </div>
  );
}

function TaskBody({ task, focus, onClose }: { task: Task; focus: TaskDrawerFocus; onClose: () => void }) {
  const t = useT("tasks");
  const toast = useToast();
  const errorText = useErrorText();
  const people = useWorkspacePeople();
  const canWrite = usePermission("trade:write");
  const canRestore = usePermission("records:archived");
  const readOnly = !canWrite || !!task.archived_at;
  const update = useUpdateTask();
  const restore = useRestoreTask();
  const addItem = useAddChecklistItem();
  const tick = useUpdateChecklistItem();
  const removeItem = useRemoveChecklistItem();
  const [title, setTitle] = useState(task.title);
  const [detail, setDetail] = useState(task.detail ?? "");
  const [newItem, setNewItem] = useState("");
  const [remindError, setRemindError] = useState<string | null>(null);
  const [tab, setTab] = useState<"comments" | "history">("comments");
  const assigneeRef = useRef<HTMLDivElement>(null);
  const dueRef = useRef<HTMLDivElement>(null);
  const tz = getLocaleContext().timeZone;

  // Keep the editable copies in step with the server (another tab, a conflict resolution) without an effect.
  const [synced, setSynced] = useState({ title: task.title, detail: task.detail });
  if (synced.title !== task.title || synced.detail !== task.detail) {
    setSynced({ title: task.title, detail: task.detail });
    if (synced.title !== task.title) setTitle(task.title);
    if (synced.detail !== task.detail) setDetail(task.detail ?? "");
  }
  useEffect(() => {
    const el = focus === "assignee" ? assigneeRef.current : focus === "due" ? dueRef.current : null;
    el?.querySelector<HTMLElement>("button, input")?.focus();
  }, [focus]);

  const write = useRecordWrite<Task>({
    record: task,
    noun: t("drawer.noun"),
    fields: [
      { key: "title", label: t("fields.title") },
      { key: "status", label: t("fields.status") },
      { key: "priority", label: t("fields.priority") },
      { key: "assignee_user_id", label: t("fields.assignee"), format: (v) => people.data?.find((p) => p.id === v)?.name ?? t("row.unassigned") },
      { key: "due_at", label: t("fields.due"), format: (v) => (typeof v === "string" ? formatDateTime(v, { zone: true }) : t("fields.noDate")) },
      { key: "remind_at", label: t("fields.remind"), format: (v) => (typeof v === "string" ? formatDateTime(v, { zone: true }) : t("fields.noDate")) },
      { key: "detail", label: t("fields.detail") },
    ],
    save: (patch, ifMatch) => update.mutateAsync({ id: task.id, version: versionOf(ifMatch) ?? task.version, patch: patch as TaskUpdate }),
    reload: () => import("@/lib/api/operations").then((m) => m.tasksApi.get(task.id)),
  });

  const confirmCompletion = useConfirmCompletion();
  const save = async (patch: TaskUpdate) => {
    if (patch.status === "done" && !confirmCompletion([task])) return;
    const refusal = taskUpdateRefusal(task, patch);
    if (refusal === "remind_in_past") {
      setRemindError(t("errors.remindPast"));
      return;
    }
    if (refusal === "title_required") {
      setTitle(task.title);
      toast(t("errors.titleRequired"), { tone: "warn" });
      return;
    }
    setRemindError(null);
    try {
      await write.save(patch as Partial<Task>);
    } catch (e) {
      toast(errorText(e), { tone: "block" });
    }
  };

  const progress = checklistProgress(task);
  const href = task.subject ? recordHref(task.subject.type, task.subject.id) : recordHref(task.subject_type, task.subject_id);
  const assigneeOptions = useMemo(() => [{ value: "", label: t("row.unassigned") }, ...(people.data ?? []).filter((p) => p.canTrade).map((p) => ({ value: p.id, label: p.name }))], [people.data, t]);
  const done = task.status === "done";

  const addChecklist = () => {
    const label = newItem.trim();
    if (!label) return;
    if (task.checklist.length >= MAX_CHECKLIST_ITEMS) {
      toast(t("errors.checklistFull", { max: MAX_CHECKLIST_ITEMS }), { tone: "warn" });
      return;
    }
    addItem.mutate({ id: task.id, version: task.version, label }, { onSuccess: () => setNewItem(""), onError: (e) => toast(errorText(e), { tone: "block" }) });
  };

  return (
    <div className="flex min-h-full flex-col" data-screen="TSK-02">
      {task.archived_at && (
        <div className="px-5 pt-4">
          <Banner
            tone="warn"
            action={
              canRestore ? (
                <Button size="sm" variant="secondary" icon={<IconRestore size={13} />} onClick={() => restore.mutate(task.id, { onError: (e) => toast(errorText(e), { tone: "block" }) })} loading={restore.isPending}>
                  {t("drawer.restore")}
                </Button>
              ) : undefined
            }
          >
            {t("drawer.archivedBanner", { when: formatDateTime(task.archived_at) })}
          </Banner>
        </div>
      )}
      <div className="flex flex-col gap-5 px-5 py-4">
        <div className="flex flex-col gap-2">
          <label htmlFor="task-title" className="sr-only">
            {t("fields.title")}
          </label>
          <textarea
            id="task-title"
            value={title}
            readOnly={readOnly}
            rows={1}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => title.trim() !== task.title && void save({ title: title.trim() })}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                (e.target as HTMLTextAreaElement).blur();
              }
              if (e.key === "Escape") setTitle(task.title);
            }}
            className={cn("field-sizing-content w-full resize-none rounded-control border border-transparent bg-transparent px-1.5 py-1 text-title text-ink outline-none", !readOnly && "hover:border-line focus:border-action focus:bg-panel", done && "text-ink-3 line-through decoration-ink-6")}
          />
          <div className="flex flex-wrap items-center gap-2 px-1.5 text-[12.5px] text-ink-4">
            {task.subject &&
              (href ? (
                <Link href={href} className="mono inline-flex h-6 items-center rounded-[6px] border border-line bg-subtle px-2 text-[12px] text-action hover:text-action-hover">
                  {task.subject.label}
                </Link>
              ) : (
                <span className="mono">{task.subject.label}</span>
              ))}
            {task.subject && <span>{task.subject.type_label}</span>}
            {task.source === "ai" && (
              <span className="inline-flex items-center gap-1">
                <AiMark size={12} />
                {t("source.aiCreated")}
              </span>
            )}
            {task.source === "timer" && <span>{t("source.timer")}</span>}
            {task.source === "tracking" && <span>{t("source.tracking")}</span>}
          </div>
        </div>

        <Segmented
          label={t("fields.status")}
          value={task.status === "cancelled" ? "open" : task.status}
          onChange={(s: TaskStatus) => !readOnly && s !== task.status && void save({ status: s })}
          items={TASK_BOARD.map((s) => ({ key: s, label: t(`status.${s}`), disabled: readOnly }))}
          className="max-md:w-full"
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div ref={assigneeRef}>
            <Prop label={t("fields.assignee")}>
              <Select label={t("fields.assignee")} labelHidden value={task.assignee_user_id ?? ""} options={assigneeOptions} disabled={readOnly} onChange={(v) => void save({ assignee_user_id: v || null })} />
            </Prop>
          </div>
          <Prop label={t("fields.priority")}>
            <Select label={t("fields.priority")} labelHidden value={task.priority} options={PRIORITIES.map((p) => ({ value: p, label: t(`priority.${p}`) }))} disabled={readOnly} onChange={(v) => void save({ priority: v as TaskPriority })} />
          </Prop>
          <div ref={dueRef}>
            <DateTimeInput label={t("fields.due")} value={task.due_at} timeZone={tz} disabled={readOnly} onChange={(v) => void save({ due_at: v })} />
          </div>
          <DateTimeInput label={t("fields.remind")} value={task.remind_at} timeZone={tz} disabled={readOnly || task.status === "done"} error={remindError ?? undefined} hint={task.status === "done" ? t("fields.remindDone") : afterDeadline(task.due_at, task.remind_at) ? t("fields.lateReminder") : undefined} onChange={(v) => void save({ remind_at: v })} />
        </div>

        <Textarea
          label={t("fields.detail")}
          value={detail}
          onChange={setDetail}
          onBlur={() => (detail.trim() || null) !== (task.detail ?? null) && void save({ detail: detail.trim() || null })}
          disabled={readOnly}
          rows={3}
          placeholder={t("fields.detailPlaceholder")}
        />

        <section aria-labelledby="checklist-h" className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h3 id="checklist-h" className="m-0 text-[13px] font-semibold">
              {t("checklist.title")}
            </h3>
            {task.checklist_total > 0 && (
              <span className="tabular text-[12px] text-ink-4">
                {t("checklist.progress", { done: task.checklist_done, total: task.checklist_total })}
              </span>
            )}
          </div>
          {progress !== null && (
            <div className="h-1 overflow-hidden rounded-full bg-line-soft" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)} aria-label={t("checklist.title")}>
              <div className="h-full rounded-full bg-ok transition-[width] duration-300" style={{ width: `${progress * 100}%` }} />
            </div>
          )}
          <ul className="m-0 flex list-none flex-col p-0">
            {[...task.checklist]
              .sort((a, b) => a.position - b.position)
              .map((item) => (
                <li key={item.id} className="group/ci flex min-h-9 items-center gap-2 rounded-control px-1 hover:bg-subtle max-md:min-h-11 pointer-coarse:min-h-11">
                  <Checkbox
                    checked={item.done}
                    disabled={readOnly}
                    label={<span className={cn("text-[13.5px]", item.done ? "text-ink-4 line-through decoration-ink-6" : "text-ink")}>{item.label}</span>}
                    onChange={(v) => tick.mutate({ id: task.id, version: task.version, itemId: item.id, patch: { done: v } }, { onError: (e) => toast(errorText(e), { tone: "block" }) })}
                    className="flex-1"
                  />
                  {!readOnly && (
                    <IconButton
                      label={t("checklist.remove", { label: item.label })}
                      icon={<IconTrash size={13} />}
                      size="sm"
                      className="opacity-0 transition-opacity focus-visible:opacity-100 group-hover/ci:opacity-100 max-md:opacity-100"
                      onClick={() => removeItem.mutate({ id: task.id, version: task.version, itemId: item.id }, { onError: (e) => toast(errorText(e), { tone: "block" }) })}
                    />
                  )}
                </li>
              ))}
          </ul>
          {!readOnly && (
            <div className="flex items-center gap-2">
              <TextInput
                label={t("checklist.add")}
                labelHidden
                value={newItem}
                onChange={setNewItem}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addChecklist();
                  }
                }}
                placeholder={t("checklist.addPlaceholder")}
                className="flex-1"
              />
              <Button variant="secondary" icon={<IconPlus size={14} />} onClick={addChecklist} disabled={!newItem.trim()} loading={addItem.isPending}>
                {t("checklist.addButton")}
              </Button>
            </div>
          )}
        </section>

        <section className="flex flex-col gap-3 border-t border-line-soft pt-4">
          <Segmented
            label={t("drawer.tabsLabel")}
            value={tab}
            onChange={setTab}
            items={[
              { key: "comments", label: t("drawer.comments") },
              { key: "history", label: t("drawer.history") },
            ]}
          />
          {tab === "comments" ? <CommentsPanel subject={{ type: "task", id: task.id }} readOnly={readOnly} compact /> : <HistoryList subject={{ type: "task", id: task.id }} />}
        </section>
        <p className="m-0 text-[11.5px] text-ink-4">
          {t("drawer.created", { when: formatDateTime(task.created_at) })}
          {task.completed_at && ` · ${t("drawer.completedAt", { when: formatDateTime(task.completed_at) })}`}
          {task.overdue && !done && <span className="text-block-ink"> · {t("drawer.overdue")}</span>}
        </p>
      </div>
      {!readOnly && (
        <div className="sticky bottom-0 mt-auto flex items-center justify-between gap-2 border-t border-line-soft bg-panel px-5 py-3 max-md:pb-[calc(12px+env(safe-area-inset-bottom))]">
          <Button variant="ghost" onClick={onClose}>
            {t("drawer.close")}
          </Button>
          <Button variant={done ? "secondary" : "primary"} onClick={() => void save({ status: done ? "open" : "done" })} loading={update.isPending}>
            {done ? t("drawer.reopen") : t("drawer.complete")}
          </Button>
        </div>
      )}
      {write.dialog}
    </div>
  );
}

/* ------------------------------------------------------------------ create */

export interface TaskCreatePrefill {
  subject_type?: string | null;
  subject_id?: string | null;
  title?: string | null;
}

export function CreateTaskDrawer({ open, onClose, prefill, onCreated }: { open: boolean; onClose: () => void; prefill: TaskCreatePrefill; onCreated: (task: Task) => void }) {
  const t = useT("tasks");
  const toast = useToast();
  const errorText = useErrorText();
  const people = useWorkspacePeople();
  const create = useCreateTask();
  const tz = getLocaleContext().timeZone;
  const initialRecord = prefill.subject_type && prefill.subject_id ? `${prefill.subject_type}:${prefill.subject_id}` : "";
  const [title, setTitle] = useState(prefill.title ?? "");
  const [record, setRecord] = useState(initialRecord);
  const [assignee, setAssignee] = useState<string>("");
  const [priority, setPriority] = useState<TaskPriority>("normal");
  const [due, setDue] = useState<string | null>(null);
  const [remind, setRemind] = useState<string | null>(null);
  const [detail, setDetail] = useState("");
  const [checklist, setChecklist] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [another, setAnother] = useState(false);

  const reset = (keepRecord: boolean) => {
    setTitle("");
    if (!keepRecord) setRecord("");
    setDue(null);
    setRemind(null);
    setDetail("");
    setChecklist("");
    setPriority("normal");
    setErrors({});
  };

  const submit = () => {
    const errs: Record<string, string> = {};
    if (!title.trim()) errs.title = t("errors.titleRequired");
    if (!record) errs.record = t("errors.recordRequired");
    if (remind && Date.parse(remind) <= Date.now()) errs.remind_at = t("errors.remindPast");
    const lines = checklist.split("\n").map((l) => l.trim()).filter(Boolean);
    if (lines.length > MAX_CHECKLIST_ITEMS) errs.checklist = t("errors.checklistFull", { max: MAX_CHECKLIST_ITEMS });
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const [subject_type, subject_id] = [record.slice(0, record.indexOf(":")), record.slice(record.indexOf(":") + 1)];
    create.mutate(
      { title: title.trim(), subject_type: subject_type as SubjectType, subject_id, assignee_user_id: assignee || null, priority, due_at: due, remind_at: remind, detail: detail.trim() || null, checklist: lines, about_id: null, about_type: null },
      {
        onSuccess: (task) => {
          toast(t("create.created", { title: task.title }), { tone: "ok" });
          if (another) reset(true);
          else {
            reset(false);
            onCreated(task);
          }
        },
        onError: (e) => {
          const fe = (e as ApiError).fieldErrors ?? {};
          if (Object.keys(fe).length) setErrors(fe);
          else toast(errorText(e), { tone: "block" });
        },
      },
    );
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      size="sm"
      title={t("create.title")}
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <Checkbox checked={another} onChange={setAnother} label={t("create.another")} />
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose}>
              {t("create.cancel")}
            </Button>
            <Button variant="primary" onClick={submit} loading={create.isPending}>
              {t("create.submit")}
            </Button>
          </div>
        </div>
      }
    >
      <form
        noValidate
        data-screen="TSK-02"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            submit();
          }
        }}
        className="flex flex-col gap-4 px-5 py-4"
      >
        <TextInput label={t("fields.title")} required value={title} onChange={setTitle} error={errors.title} autoFocus placeholder={t("create.titlePlaceholder")} />
        <RecordPicker label={t("fields.record")} required value={record} onChange={(v) => setRecord(v)} types={TASK_RECORD_TYPES} error={errors.record ?? errors.subject_id} placeholder={t("create.recordPlaceholder")} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select label={t("fields.assignee")} value={assignee} onChange={setAssignee} options={[{ value: "", label: t("row.unassigned") }, ...(people.data ?? []).filter((p) => p.canTrade).map((p) => ({ value: p.id, label: p.name }))]} error={errors.assignee_user_id} />
          <Select label={t("fields.priority")} value={priority} onChange={(v) => setPriority(v as TaskPriority)} options={PRIORITIES.map((p) => ({ value: p, label: t(`priority.${p}`) }))} />
          <DateTimeInput label={t("fields.due")} value={due} onChange={setDue} timeZone={tz} error={errors.due_at} />
          <DateTimeInput label={t("fields.remind")} value={remind} onChange={setRemind} timeZone={tz} error={errors.remind_at} hint={afterDeadline(due, remind) ? t("fields.lateReminder") : undefined} />
        </div>
        <Textarea label={t("fields.detail")} value={detail} onChange={setDetail} rows={3} optional placeholder={t("fields.detailPlaceholder")} />
        <Textarea label={t("checklist.title")} value={checklist} onChange={setChecklist} rows={3} optional hint={t("create.checklistHint")} error={errors.checklist} />
        <button type="submit" hidden />
      </form>
    </Drawer>
  );
}
