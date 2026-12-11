// TSK-03 Playbooks: task templates with due dates relative to shipment dates ("ETD − 7 days: VGM").
"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { ApiError } from "@/lib/api/core/errors";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n";
import { formatRelative } from "@/lib/format";
import { usePermission } from "@/lib/permissions";
import { useErrorText } from "@/lib/i18n/errors";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { Button, ConfirmDialog, Drawer, DropdownMenu, EmptyState, ErrorState, IconButton, NumberInput, Select, Switch, TextInput, Textarea, useToast, type MenuEntry } from "@/components/ui";
import { IconArchive, IconMore, IconPlay, IconPlus, IconTrash } from "@/components/ui/icons";
import { sortSteps, stepIssues, type Playbook, type PlaybookAnchor, type PlaybookCreate, type PlaybookStep, type PlaybookUpdate, type TaskPriority } from "@/lib/api/operations";
import { useArchivePlaybook, useCreatePlaybook, usePlaybooks, useUpdatePlaybook, useWorkspacePeople } from "@/lib/api/operations/hooks";
import { ApplyPlaybookDialog } from "./apply-playbook-dialog";

const ANCHORS: PlaybookAnchor[] = ["booking_confirmed", "si_cutoff", "vgm_cutoff", "cy_cutoff", "etd", "eta", "delivered"];
const PRIORITIES: TaskPriority[] = ["urgent", "high", "normal", "low"];

type DraftStep = Omit<PlaybookStep, "id" | "offset_days" | "at_hour" | "assignee" | "checklist"> & { key: string; id?: string; offset: string; hour: string; assignee: string | null; checklist: string[] };
interface Draft {
  name: string;
  description: string;
  applies_to: string;
  steps: DraftStep[];
}

let keySeq = 0;
const newStep = (): DraftStep => ({ key: `s${++keySeq}`, title: "", anchor: "etd", offset: "-1", hour: "10", priority: "normal", assignee: "owner", checklist: [] });
const parsed = (s: DraftStep): Omit<PlaybookStep, "id"> => ({ title: s.title, anchor: s.anchor, offset_days: s.offset.trim() === "" ? Number.NaN : Number(s.offset), at_hour: s.hour.trim() === "" ? Number.NaN : Number(s.hour), priority: s.priority, assignee: s.assignee, checklist: s.checklist });
const draftOf = (p: Playbook | null): Draft =>
  p ? { name: p.name, description: p.description ?? "", applies_to: p.applies_to ?? "", steps: sortSteps(p.steps).map(({ offset_days, at_hour, assignee, checklist, ...s }) => ({ ...s, assignee: assignee ?? null, checklist: checklist ?? [], key: s.id, offset: String(offset_days), hour: String(at_hour) })) } : { name: "", description: "", applies_to: "", steps: [newStep()] };

export function PlaybooksScreen() {
  const t = useT("tasks");
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const toast = useToast();
  const errorText = useErrorText();
  const canManage = usePermission("settings:manage");
  const [showArchived, setShowArchived] = useState(false);
  const list = usePlaybooks(showArchived);
  const people = useWorkspacePeople();
  const archive = useArchivePlaybook();
  const editing = params.get("playbook");
  const [archiving, setArchiving] = useState<Playbook | null>(null);
  const [applying, setApplying] = useState<Playbook | null>(null);
  const set = (k: string, v: string | null) => {
    const next = new URLSearchParams(params.toString());
    if (v === null) next.delete(k);
    else next.set(k, v);
    const qs = next.toString();
    router.replace(`${pathname}${qs ? `?${qs}` : ""}`, { scroll: false });
  };
  const [reloadKey, setReloadKey] = useState(0);
  const items = list.data?.items ?? [];
  const current = editing && editing !== "new" ? (items.find((p) => p.id === editing) ?? null) : null;

  return (
    <div data-screen="TSK-03" className="flex min-w-0 flex-col">
      <PageHeader
        title={t("playbooks.title")}
        meta={t("playbooks.meta")}
        actions={
          canManage ? (
            <Button variant="primary" icon={<IconPlus size={14} />} onClick={() => set("playbook", "new")}>
              {t("playbooks.new")}
            </Button>
          ) : null
        }
      />
      <PageBody width="narrow">
        <div className="flex items-center justify-between gap-3">
          <p className="m-0 max-w-[640px] text-[13px] text-ink-3">{t("playbooks.intro")}</p>
          <Switch checked={showArchived} onChange={setShowArchived} label={t("playbooks.showArchived")} size="sm" />
        </div>
        {list.isLoading ? (
          <div className="flex flex-col gap-2" aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <span key={i} className="skeleton h-[84px] w-full rounded-card" />
            ))}
          </div>
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => list.refetch()} />
        ) : items.length === 0 ? (
          <div className="rounded-card border border-hairline bg-panel shadow-raise">
            <EmptyState drawing="check" title={t("playbooks.empty")} action={canManage ? <Button variant="primary" onClick={() => set("playbook", "new")}>{t("playbooks.new")}</Button> : undefined}>
              {t("playbooks.emptyBody")}
            </EmptyState>
          </div>
        ) : (
          <ul className="m-0 flex list-none flex-col overflow-hidden rounded-card border border-hairline bg-panel p-0 shadow-raise">
            {items.map((p, i) => {
              const menu: MenuEntry[] = [
                { key: "apply", label: t("playbooks.apply"), icon: <IconPlay size={14} />, onSelect: () => setApplying(p), disabled: !!p.archived_at },
                ...(canManage && !p.archived_at ? [{ kind: "separator" as const, key: "s" }, { key: "archive", label: t("playbooks.archive"), icon: <IconArchive size={14} />, tone: "danger" as const, onSelect: () => setArchiving(p) }] : []),
              ];
              return (
                <li key={p.id} className={cn("stagger flex items-center gap-4 border-b border-line-soft px-4 py-3.5 last:border-b-0 hover:bg-subtle", p.archived_at && "opacity-60")} style={{ ["--i" as string]: i }}>
                  <button type="button" onClick={() => set("playbook", p.id)} className="flex min-w-0 flex-1 flex-col items-start gap-1 text-start max-md:min-h-11 pointer-coarse:min-h-11">
                    <span className="flex items-center gap-2 text-[14px] font-medium text-ink">
                      {p.name}
                      {p.archived_at && <span className="rounded-full bg-canvas px-2 py-0.5 text-[11px] font-medium text-ink-4">{t("playbooks.archived")}</span>}
                    </span>
                    <span className="flex flex-wrap gap-x-3 text-[12.5px] text-ink-4">
                      {p.applies_to && <span>{p.applies_to}</span>}
                      <span className="tabular">{t("playbooks.steps", { count: p.steps.length })}</span>
                      <span suppressHydrationWarning>{t("playbooks.updated", { when: formatRelative(p.updated_at) })}</span>
                    </span>
                    <StepStrip steps={p.steps} />
                  </button>
                  <DropdownMenu label={t("playbooks.actions", { name: p.name })} items={menu} trigger={<IconButton label={t("playbooks.actions", { name: p.name })} icon={<IconMore size={16} />} />} />
                </li>
              );
            })}
          </ul>
        )}
      </PageBody>

      {editing && (editing === "new" || current) && (
        <PlaybookEditor
          key={`${editing}:${reloadKey}`}
          playbook={current}
          readOnly={!canManage || !!current?.archived_at}
          takenNames={items.filter((p) => p.id !== current?.id && !p.archived_at).map((p) => p.name)}
          people={people.data ?? []}
          onClose={() => set("playbook", null)}
          onReload={async () => {
            const fresh = await list.refetch();
            if (editing !== "new" && !fresh.data?.items.some((p) => p.id === editing)) {
              toast(t("playbooks.errors.gone"), { tone: "warn" });
              set("playbook", null);
              return;
            }
            setReloadKey((k) => k + 1);
          }}
        />
      )}
      <ConfirmDialog
        open={!!archiving}
        onClose={() => setArchiving(null)}
        title={t("playbooks.archiveTitle", { name: archiving?.name ?? "" })}
        confirmLabel={t("playbooks.archiveConfirm")}
        tone="danger"
        busy={archive.isPending}
        onConfirm={() => {
          if (!archiving) return;
          archive.mutate(
            { id: archiving.id, version: archiving.version },
            {
              onSuccess: () => {
                toast(t("playbooks.archivedToast", { name: archiving.name }), { tone: "ok" });
                setArchiving(null);
              },
              onError: (e) => toast(errorText(e), { tone: "block" }),
            },
          );
        }}
      >
        {t("playbooks.archiveBody")}
      </ConfirmDialog>
      {applying && <ApplyPlaybookDialog playbookId={applying.id} onClose={() => setApplying(null)} />}
    </div>
  );
}

/** A compact timeline of the steps around the shipment dates. */
function StepStrip({ steps }: { steps: Pick<PlaybookStep, "anchor" | "offset_days" | "title">[] }) {
  const t = useT("tasks");
  const sorted = sortSteps(steps as PlaybookStep[]);
  return (
    <span className="mt-1 flex flex-wrap items-center gap-1" aria-label={t("playbooks.timeline")}>
      {sorted.map((s, i) => (
        <span key={i} className="inline-flex h-5 items-center gap-1 rounded-chip border border-line bg-subtle px-1.5 text-[11px] text-ink-3" title={s.title}>
          <span className="mono">{t("playbooks.offsetChip", { anchor: t(`anchorsShort.${s.anchor}`), direction: s.offset_days < 0 ? "before" : "after", count: Math.abs(s.offset_days) })}</span>
        </span>
      ))}
    </span>
  );
}

function PlaybookEditor({ playbook, readOnly, takenNames, people, onClose, onReload }: { playbook: Playbook | null; readOnly: boolean; takenNames: string[]; people: { id: string; name: string; canTrade: boolean }[]; onClose: () => void; onReload: () => Promise<void> }) {
  const t = useT("tasks");
  const toast = useToast();
  const errorText = useErrorText();
  const create = useCreatePlaybook();
  const update = useUpdatePlaybook();
  const [draft, setDraft] = useState<Draft>(() => draftOf(playbook));
  const [tried, setTried] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  // The version the person started from. The list refetches while they edit; sending the live version would let a second Save overwrite someone else's change.
  const [baseVersion] = useState(() => playbook?.version);
  const [stale, setStale] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [serverNameTaken, setServerNameTaken] = useState<string | null>(null);
  const [assigneeErrors, setAssigneeErrors] = useState<Record<string, string>>({});

  const nameError = !draft.name.trim() ? t("playbooks.errors.name") : takenNames.some((n) => n.trim().toLowerCase() === draft.name.trim().toLowerCase()) || serverNameTaken === draft.name.trim().toLowerCase() ? t("playbooks.errors.nameTaken") : null;
  const issues = useMemo(() => draft.steps.map((s) => stepIssues(parsed(s))), [draft.steps]);
  const invalid = !!nameError || draft.steps.length === 0 || issues.some((x) => x.length > 0);
  const setStep = (key: string, patch: Partial<DraftStep>) => setDraft((d) => ({ ...d, steps: d.steps.map((s) => (s.key === key ? { ...s, ...patch } : s)) }));
  const assigneeOptions = [{ value: "", label: t("row.unassigned") }, { value: "owner", label: t("playbooks.shipmentOwner") }, ...people.filter((p) => p.canTrade).map((p) => ({ value: p.id, label: p.name }))];

  const save = () => {
    if (stale) return;
    setTried(true);
    setServerError(null);
    setStale(false);
    setAssigneeErrors({});
    if (invalid) return;
    const stepBody = (s: DraftStep) => ({ ...parsed(s), title: s.title.trim(), checklist: s.checklist.map((c) => c.trim()).filter(Boolean) });
    const body: PlaybookCreate = {
      name: draft.name.trim(),
      description: draft.description.trim() || null,
      applies_to: draft.applies_to.trim() || null,
      steps: draft.steps.map(stepBody),
    };
    // An edit sends each kept step's id, so the server keeps its identity (applied tasks stay matched to their steps).
    const patch: PlaybookUpdate = { ...body, steps: draft.steps.map((s) => ({ ...stepBody(s), id: s.id ?? null })) };
    const done = () => {
      toast(playbook ? t("playbooks.saved", { name: body.name }) : t("playbooks.created", { name: body.name }), { tone: "ok" });
      onClose();
    };
    const fail = (e: unknown) => {
      if (e instanceof ApiError) {
        if (e.kind === "precondition_failed") return setStale(true);
        if (e.kind === "conflict" && e.code === "playbook_name_taken") return setServerNameTaken(body.name.toLowerCase());
        if (e.kind === "validation" && e.code === "assignee_not_member") {
          // The server names no step: mark every step whose assignee is no longer a member who can take tasks.
          const bad = draft.steps.filter((x) => notAMember(x.assignee, people));
          if (bad.length) return setAssigneeErrors(Object.fromEntries(bad.map((x) => [x.key, t("playbooks.errors.assigneeNotMember")])));
        }
      }
      setServerError(errorText(e));
    };
    if (playbook && baseVersion !== undefined) update.mutate({ id: playbook.id, version: baseVersion, body: patch }, { onSuccess: done, onError: fail });
    else create.mutate(body, { onSuccess: done, onError: fail });
  };

  return (
    <Drawer
      open
      onClose={onClose}
      size="lg"
      title={playbook ? playbook.name : t("playbooks.new")}
      description={t("playbooks.editorHint")}
      footer={
        readOnly ? undefined : (
          <div className="flex w-full items-center justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              {t("create.cancel")}
            </Button>
            <Button variant="primary" onClick={save} loading={create.isPending || update.isPending} disabled={stale}>
              {playbook ? t("playbooks.save") : t("playbooks.create")}
            </Button>
          </div>
        )
      }
    >
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            save();
          }
        }}
        className="flex flex-col gap-5 px-5 py-4"
      >
        {stale && (
          <div role="alert" className="flex items-center justify-between gap-3 rounded-control border border-warn-line bg-warn-tint px-3 py-2 text-[13px] text-warn-ink">
            <span>{t("playbooks.errors.stale")}</span>
            <Button
              variant="secondary"
              size="sm"
              loading={reloading}
              onClick={async () => {
                setReloading(true);
                try {
                  await onReload();
                } finally {
                  setReloading(false);
                }
              }}
            >
              {t("playbooks.errors.reload")}
            </Button>
          </div>
        )}
        {serverError && <p role="alert" className="m-0 rounded-control border border-block-line bg-block-tint px-3 py-2 text-[13px] text-block-ink">{serverError}</p>}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextInput label={t("playbooks.name")} required value={draft.name} onChange={(v) => setDraft((d) => ({ ...d, name: v }))} error={tried ? (nameError ?? undefined) : undefined} disabled={readOnly} />
          <TextInput label={t("playbooks.appliesTo")} optional value={draft.applies_to} onChange={(v) => setDraft((d) => ({ ...d, applies_to: v }))} placeholder={t("playbooks.appliesToPlaceholder")} disabled={readOnly} />
        </div>
        <Textarea label={t("playbooks.description")} optional value={draft.description} onChange={(v) => setDraft((d) => ({ ...d, description: v }))} rows={2} disabled={readOnly} />

        <section aria-labelledby="steps-h" className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h3 id="steps-h" className="m-0 text-[13.5px] font-semibold">
              {t("playbooks.stepsTitle")}
            </h3>
            {tried && draft.steps.length === 0 && <span className="text-[12.5px] text-block-ink">{t("playbooks.errors.noSteps")}</span>}
          </div>
          <ol className="m-0 flex list-none flex-col gap-2.5 p-0">
            {draft.steps.map((s, i) => {
              const errs = tried ? issues[i] : [];
              return (
                <li key={s.key} className="rounded-card border border-hairline bg-subtle/60 p-3">
                  <div className="flex items-start gap-2">
                    <span className="mt-2 flex size-5 shrink-0 items-center justify-center rounded-full bg-panel text-[11px] font-semibold text-ink-3 tabular">{i + 1}</span>
                    <div className="grid min-w-0 flex-1 grid-cols-2 gap-2.5 md:grid-cols-[1.6fr_1fr_88px_72px]">
                      <TextInput label={t("playbooks.stepTitle")} value={s.title} onChange={(v) => setStep(s.key, { title: v })} error={errs.includes("title_required") ? t("playbooks.errors.stepTitle") : undefined} disabled={readOnly} className="col-span-2 md:col-span-1" />
                      <Select label={t("playbooks.anchor")} value={s.anchor} onChange={(v) => setStep(s.key, { anchor: v as PlaybookAnchor })} options={ANCHORS.map((a) => ({ value: a, label: t(`anchors.${a}`) }))} disabled={readOnly} />
                      <NumberInput label={t("playbooks.offset")} value={s.offset} onChange={(v) => setStep(s.key, { offset: v })} min="-365" max="365" error={errs.includes("offset_range") ? t("playbooks.errors.offset") : undefined} disabled={readOnly} />
                      <NumberInput label={t("playbooks.hour")} value={s.hour} onChange={(v) => setStep(s.key, { hour: v })} min="0" max="23" error={errs.includes("hour_range") ? t("playbooks.errors.hour") : undefined} disabled={readOnly} />
                      <Select label={t("fields.priority")} value={s.priority} onChange={(v) => setStep(s.key, { priority: v as TaskPriority })} options={PRIORITIES.map((p) => ({ value: p, label: t(`priority.${p}`) }))} disabled={readOnly} />
                      <Select label={t("fields.assignee")} value={s.assignee ?? ""} onChange={(v) => setStep(s.key, { assignee: v || null })} options={assigneeOptions} error={assigneeErrors[s.key]} disabled={readOnly} className="md:col-span-1" />
                      <Textarea label={t("checklist.title")} optional value={s.checklist.join("\n")} onChange={(v) => setStep(s.key, { checklist: v.split("\n") })} rows={1} hint={t("create.checklistHint")} disabled={readOnly} className="col-span-2" />
                    </div>
                    {!readOnly && (
                      <IconButton label={t("playbooks.removeStep", { n: i + 1 })} icon={<IconTrash size={14} />} size="sm" className="mt-6" onClick={() => setDraft((d) => ({ ...d, steps: d.steps.filter((x) => x.key !== s.key) }))} />
                    )}
                  </div>
                  <p className="m-0 mt-2 ps-7 text-[12px] text-ink-4">{t("playbooks.stepSummary", { anchor: t(`anchors.${s.anchor}`), direction: (Number(s.offset) || 0) < 0 ? "before" : "after", count: Math.abs(Number(s.offset) || 0), hour: String(Number(s.hour) || 0).padStart(2, "0") })}</p>
                </li>
              );
            })}
          </ol>
          {!readOnly && (
            <Button variant="dashed" icon={<IconPlus size={14} />} onClick={() => setDraft((d) => ({ ...d, steps: [...d.steps, newStep()] }))}>
              {t("playbooks.addStep")}
            </Button>
          )}
        </section>
        {draft.steps.length > 0 && (
          <section className="flex flex-col gap-1.5">
            <h3 className="eyebrow m-0">{t("playbooks.timeline")}</h3>
            <StepStrip steps={draft.steps.map((x) => ({ ...parsed(x), offset_days: Number(x.offset) || 0 }))} />
          </section>
        )}
        <button type="submit" hidden />
      </form>
    </Drawer>
  );
}

/** A named assignee who isn't (any longer) a workspace member who can take tasks. */
function notAMember(assignee: string | null, people: { id: string; canTrade: boolean }[]): boolean {
  return !!assignee && assignee !== "owner" && !people.some((p) => p.id === assignee && p.canTrade);
}
