"use client";

// Key fields of a received document (DOC-05 manual entry, DOC-13 review): each value with where it came from —
// read by AI ("Suggested by AI · 93% confident", the quote and box on the page, why it was left for a person) or
// typed / confirmed by a person. Confirm (Enter), correct with a reason (E), next/previous (J/K or ↓/↑). Expected
// fields the reading didn't find are listed for a person to type.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { formatRelative } from "@/lib/format";
import { useShortcut } from "@/components/shell/shortcuts";
import { AiMark, Confidence, ExplainPopover } from "@/components/ai";
import { Button, Kbd, TextInput } from "@/components/ui";
import { IconCheck, IconEdit, IconPlus, IconUser } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { useConfirmField, useCorrectField, type DocumentField, type DocumentFields, type FieldSignals } from "@/lib/api/documents";
import { FIELD_GROUP_ORDER, allFields, fieldId, fieldOrigin, fieldTone, reviewQueue, sortedReasons } from "@/lib/api/documents/logic";
import { useDocT, useErrorCopy } from "./shared";

const MONO = new Set(["code", "number", "money", "date"]);
const TONE_BAR: Record<string, string> = { ok: "bg-ok", warn: "bg-warn", block: "bg-block", neutral: "bg-ink-6", info: "bg-action" };

function isTyping(e: KeyboardEvent) {
  const el = e.target as HTMLElement | null;
  return !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
}

export interface FieldReviewProps {
  documentId: string;
  fields: DocumentFields;
  /** Why the fields can't be changed (archived, finalised, role), or null when they can. */
  readOnlyReason: string | null;
  /** Show AI provenance (marks, confidence, Why?). Off when Document reading is off. */
  ai: boolean;
  /** "review" puts what needs a person first (DOC-13); "viewer" lists by group (DOC-05). */
  mode: "review" | "viewer";
  signals?: ReadonlyMap<string, FieldSignals>;
  activeId: string | null;
  onActive: (fieldId: string | null) => void;
  /** Called when the last field to check is settled. */
  onAllSettled?: () => void;
}

export function FieldReview({ documentId, fields: doc, readOnlyReason, ai, mode, signals, activeId, onActive, onAllSettled }: FieldReviewProps) {
  const t = useDocT();
  const toast = useToast();
  const errorText = useErrorCopy();
  const confirm = useConfirmField(documentId);
  const correct = useCorrectField(documentId);
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const readOnly = !!readOnlyReason;
  // Esc or Cancel closes the correction and gives focus back to the finding it was opened from.
  const cancelEdit = useCallback((id: string) => {
    setEditing(null);
    requestAnimationFrame(() => {
      const row = list.current?.querySelector<HTMLElement>(`[data-field="${CSS.escape(id)}"]`);
      row?.querySelector<HTMLElement>("button")?.focus();
    });
  }, []);

  const all = useMemo(() => allFields(doc), [doc]);
  const queue = useMemo(() => reviewQueue(all), [all]);
  const pending = queue.filter((f) => f.status === "needs_review");
  const order = useMemo(() => {
    if (mode === "review") return queue;
    const rank = (g: string) => FIELD_GROUP_ORDER.indexOf(g as (typeof FIELD_GROUP_ORDER)[number]);
    return [...all].sort((a, b) => rank(a.field_group) - rank(b.field_group) || (a.row_index ?? -1) - (b.row_index ?? -1));
  }, [mode, queue, all]);
  const ids = order.map(fieldId);

  const prevPending = useRef(pending.length);
  useEffect(() => {
    if (prevPending.current > 0 && pending.length === 0) onAllSettled?.();
    prevPending.current = pending.length;
  }, [pending.length, onAllSettled]);

  const move = useCallback(
    (step: 1 | -1) => {
      const i = activeId ? ids.indexOf(activeId) : -1;
      const next = ids[Math.max(0, Math.min(ids.length - 1, i + step))];
      if (next) onActive(next);
    },
    [activeId, ids, onActive],
  );

  const nextToCheck = useCallback(
    (after: string) => {
      const rest = pending.map(fieldId).filter((id) => id !== after);
      onActive(rest[0] ?? after);
    },
    [pending, onActive],
  );

  const doConfirm = useCallback(
    (f: DocumentField) => {
      if (readOnly) return;
      confirm.mutate(f, { onError: (e) => toast(errorText(e), { tone: "block" }) });
      if (mode === "review") nextToCheck(fieldId(f));
    },
    [confirm, readOnly, toast, errorText, mode, nextToCheck],
  );

  // Keys work anywhere on the screen outside text fields and dialogs.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (document.querySelector("dialog[open], [role=dialog], [role=menu]")) return;
      const k = e.key.toLowerCase();
      if (k === "j" || e.key === "ArrowDown") {
        if (e.key === "ArrowDown" && !list.current?.contains(document.activeElement)) return;
        e.preventDefault();
        move(1);
      } else if (k === "k" || e.key === "ArrowUp") {
        if (e.key === "ArrowUp" && !list.current?.contains(document.activeElement)) return;
        e.preventDefault();
        move(-1);
      } else if (k === "e" && activeId && !readOnly) {
        e.preventDefault();
        setEditing(activeId);
      } else if (e.key === "Enter" && activeId && !readOnly) {
        const focus = document.activeElement as HTMLElement | null;
        if (focus && focus !== document.body && !list.current?.contains(focus)) return;
        if (focus?.tagName === "BUTTON" || focus?.tagName === "A") return;
        const f = all.find((x) => fieldId(x) === activeId);
        if (f && (f.status === "needs_review" || f.status === "auto_accepted")) {
          e.preventDefault();
          doConfirm(f);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [move, activeId, readOnly, all, doConfirm]);

  useShortcut({ id: "documents-field-next", keys: "j", group: "records", label: t("fields.keys.next") });
  useShortcut({ id: "documents-field-prev", keys: "k", group: "records", label: t("fields.keys.prev") });
  useShortcut(readOnly ? null : { id: "documents-field-confirm", keys: "enter", group: "records", label: t("fields.keys.confirm") });
  useShortcut(readOnly ? null : { id: "documents-field-edit", keys: "e", group: "records", label: t("fields.keys.edit") });

  // Keep the active row visible.
  useEffect(() => {
    if (!activeId) return;
    list.current?.querySelector<HTMLElement>(`[data-field="${CSS.escape(activeId)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  const groups = useMemo(() => {
    if (mode === "review") {
      const rest = order.filter((f) => f.status !== "needs_review");
      return [
        ...(pending.length ? [{ key: "check", label: t("fields.toCheck", { count: pending.length }), fields: pending }] : []),
        ...(rest.length ? [{ key: "rest", label: pending.length ? t("fields.settled") : t("fields.allSettled"), fields: rest }] : []),
      ];
    }
    const out: { key: string; label: string; fields: DocumentField[] }[] = [];
    for (const f of order) {
      const last = out[out.length - 1];
      if (last?.key === f.field_group) last.fields.push(f);
      else out.push({ key: f.field_group, label: t(`fieldGroups.${f.field_group}`), fields: [f] });
    }
    return out;
  }, [mode, order, pending, t]);

  return (
    <div ref={list} className="flex min-w-0 flex-col" role="group" aria-label={t("fields.label")}>
      {readOnlyReason && <p className="m-0 border-b border-line-soft bg-subtle px-4 py-2 text-[12.5px] text-ink-3">{readOnlyReason}</p>}
      {all.length === 0 && doc.missing.length === 0 && <p className="m-0 px-4 py-6 text-center text-[13px] text-ink-4">{ai ? t("fields.none") : t("upload.noManualFields")}</p>}
      {groups.map((g) => (
        <div key={g.key} className="flex flex-col">
          <h3 id={`fields-${g.key}`} className="eyebrow sticky top-0 z-[1] m-0 border-b border-line-soft bg-panel/95 px-4 py-2 backdrop-blur">{g.label}</h3>
          <div role="list" aria-labelledby={`fields-${g.key}`} className="flex flex-col">
          {g.fields.map((f) => (
            <FieldRow
              key={fieldId(f)}
              field={f}
              active={activeId === fieldId(f)}
              editing={editing === fieldId(f)}
              ai={ai}
              readOnly={readOnly}
              signal={signals?.get(f.key)}
              onSelect={() => onActive(fieldId(f))}
              onConfirm={() => doConfirm(f)}
              onEdit={() => setEditing(fieldId(f))}
              onCancel={() => cancelEdit(fieldId(f))}
              onSave={(value, reason) =>
                correct.mutate(
                  { field: f, value, reason },
                  {
                    onSuccess: () => toast(t("fields.corrected", { field: f.label })),
                    onError: (e) => toast(errorText(e), { tone: "block" }),
                  },
                )
              }
              onSaved={() => {
                setEditing(null);
                if (mode === "review") nextToCheck(fieldId(f));
              }}
            />
          ))}
          </div>
        </div>
      ))}
      {doc.missing.length > 0 && (
        <div className="flex flex-col">
          <h3 className="eyebrow m-0 border-b border-line-soft bg-panel px-4 py-2">{t("fields.missing", { count: doc.missing.length })}</h3>
          {doc.missing.map((m) => (
            <div key={m.key} className="flex flex-col gap-2 border-b border-line-soft px-4 py-2.5 last:border-b-0">
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0">
                  <span className="block text-[12.5px] text-ink-3">{m.label}</span>
                  <span className="block text-[13px] text-ink-4">{t("fields.notFound")}</span>
                </span>
                {!readOnly && adding !== m.key && (
                  <Button size="sm" variant="ghost" icon={<IconPlus size={13} />} onClick={() => setAdding(m.key)}>
                    {t("fields.add")}
                  </Button>
                )}
              </div>
              {adding === m.key && (
                <ValueForm
                  label={m.label}
                  initial=""
                  busy={correct.isPending}
                  onCancel={() => setAdding(null)}
                  onSave={(value, reason) =>
                    correct.mutate(
                      { field: { key: m.key, row_index: null }, value, reason },
                      { onSuccess: () => (setAdding(null), toast(t("fields.added", { field: m.label }))), onError: (e) => toast(errorText(e), { tone: "block" }) },
                    )
                  }
                />
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function FieldRow({
  field: f,
  active,
  editing,
  ai,
  readOnly,
  signal,
  onSelect,
  onConfirm,
  onEdit,
  onCancel,
  onSave,
  onSaved,
}: {
  field: DocumentField;
  active: boolean;
  editing: boolean;
  ai: boolean;
  readOnly: boolean;
  signal?: FieldSignals;
  onSelect: () => void;
  onConfirm: () => void;
  onEdit: () => void;
  onCancel: () => void;
  onSave: (value: string | null, reason: string | null) => void;
  onSaved: () => void;
}) {
  const t = useDocT();
  const origin = fieldOrigin(f);
  const tone = fieldTone(f);
  const label = f.row_index === null || f.row_index === undefined ? f.label : t("fields.lineLabel", { label: f.label, line: f.row_index + 1 });
  const reasons = signal ? sortedReasons(signal.review_reasons) : [];
  const evidence = f.evidence[0];
  const canConfirm = !readOnly && (f.status === "needs_review" || f.status === "auto_accepted");

  return (
    <div
      role="listitem"
      data-field={fieldId(f)}
      aria-current={active || undefined}
      onClick={onSelect}
      className={cn(
        "group relative flex cursor-default flex-col gap-1.5 border-b border-line-soft px-4 py-2.5 transition-colors last:border-b-0",
        active ? "bg-action-tint/60" : "hover:bg-hover/50",
      )}
    >
      <span aria-hidden="true" className={cn("absolute inset-y-2 start-0 w-[3px] rounded-e-full", active ? "bg-action" : f.status === "needs_review" ? TONE_BAR[tone] : "bg-transparent")} />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[12.5px] text-ink-3">
            <span className="truncate">{label}</span>
            {f.is_high_stakes && <span className="shrink-0 rounded-[4px] bg-subtle px-1 text-[10.5px] font-medium uppercase tracking-[0.04em] text-ink-4 ring-1 ring-inset ring-hairline">{t("fields.highStakes")}</span>}
          </div>
          {editing ? null : (
            <button type="button" onClick={onSelect} className={cn("hit-y", "mt-0.5 block min-w-6 max-w-full text-start text-[14px] leading-5 text-ink [overflow-wrap:anywhere]", MONO.has(f.data_type) && "mono text-[13px]")}>
              {f.value ?? <span className="text-ink-4">{t("fields.empty")}</span>}
            </button>
          )}
        </div>
        {!editing && (
          <div className="flex shrink-0 items-center gap-1">
            {canConfirm && (
              <Button size="sm" variant={f.status === "needs_review" ? "secondary" : "ghost"} icon={<IconCheck size={13} />} onClick={(e) => (e.stopPropagation(), onConfirm())} aria-label={t("fields.confirmField", { field: label })}>
                <span className="max-md:sr-only">{t("fields.confirm")}</span>
              </Button>
            )}
            {!readOnly && (
              <Button size="sm" variant="ghost" icon={<IconEdit size={13} />} onClick={(e) => (e.stopPropagation(), onEdit())} aria-label={t("fields.editField", { field: label })}>
                <span className="sr-only">{t("fields.edit")}</span>
              </Button>
            )}
          </div>
        )}
      </div>

      {editing ? (
        <ValueForm
          label={label}
          initial={f.value ?? ""}
          mono={MONO.has(f.data_type)}
          onCancel={onCancel}
          onSave={(v, r) => {
            onSave(v, r);
            onSaved();
          }}
        />
      ) : (
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] text-ink-4">
          {origin === "person" ? (
            <span className="inline-flex items-center gap-1">
              <IconUser size={12} />
              {f.status === "corrected" ? t("fields.correctedBy", { when: f.reviewed_at ? formatRelative(f.reviewed_at) : "" }) : t("fields.typedBy", { when: f.reviewed_at ? formatRelative(f.reviewed_at) : "" })}
            </span>
          ) : origin === "ai_confirmed" ? (
            <span className="inline-flex items-center gap-1 text-ok-ink">
              <IconCheck size={12} />
              {ai ? t("fields.confirmedAi", { when: f.reviewed_at ? formatRelative(f.reviewed_at) : "" }) : t("fields.confirmed")}
            </span>
          ) : ai ? (
            <>
              <span className="inline-flex items-center gap-1">
                <AiMark size={12} />
                {t("fields.readByAi")}
              </span>
              {f.confidence !== null && f.confidence !== undefined && <Confidence value={f.confidence} threshold={signal?.threshold ?? 0.85} />}
            </>
          ) : (
            <span>{t("fieldStatus.needs_review")}</span>
          )}
          {ai && origin !== "person" && (f.ai_run_id || evidence) && (
            <span onClick={(e) => e.stopPropagation()}>
              <ExplainPopover
                label={t("fields.why", { field: label })}
                explanation={{
                  reasoning: reasons.length ? reasons.map((r) => t(`reasons.${r}`)).join(" · ") : f.status === "auto_accepted" ? t("fields.autoAccepted") : undefined,
                  confidence: f.confidence ?? undefined,
                  evidence: evidence ? [{ page: evidence.page_number, quote: evidence.quote, source_label: t("fields.evidenceSource", { page: evidence.page_number }) }] : undefined,
                  provenance: { model: f.model ?? undefined, prompt_version: f.prompt_version ?? undefined, run_id: f.ai_run_id ?? undefined },
                }}
              />
            </span>
          )}
        </div>
      )}
      {!editing && ai && reasons.length > 0 && f.status === "needs_review" && (
        <ul className="m-0 flex list-none flex-col gap-0.5 p-0 text-[12px] text-warn-ink">
          {reasons.slice(0, 2).map((r) => (
            <li key={r}>{t(`reasons.${r}`)}</li>
          ))}
        </ul>
      )}
      {!editing && ai && evidence?.quote && active && (
        <blockquote className="m-0 rounded-control border-s-2 border-action/60 bg-subtle px-2.5 py-1.5 text-[12.5px] leading-[18px] text-ink-3">
          <span className="sr-only">{t("fields.quote")}</span>“{evidence.quote}”
        </blockquote>
      )}
      {!editing && ai && signal?.second_opinion === "agree" && f.status === "needs_review" && active && <p className="m-0 text-[12px] text-ink-4">{t(`fields.secondOpinion.${signal.second_opinion}`)}</p>}
    </div>
  );
}

function ValueForm({ label, initial, mono, busy, onSave, onCancel }: { label: string; initial: string; mono?: boolean; busy?: boolean; onSave: (value: string | null, reason: string | null) => void; onCancel: () => void }) {
  const t = useDocT();
  const [value, setValue] = useState(initial);
  const [reason, setReason] = useState("");
  return (
    <form
      noValidate
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onCancel();
        }
      }}
      onSubmit={(e) => {
        e.preventDefault();
        onSave(value.trim() || null, reason.trim() || null);
      }}
      className="flex flex-col gap-2"
    >
      <TextInput label={t("fields.valueOf", { field: label })} labelHidden value={value} onChange={setValue} mono={mono} autoFocus />
      <TextInput label={t("fields.reason")} value={reason} onChange={setReason} placeholder={t("fields.reasonPlaceholder")} />
      <div className="flex items-center gap-2">
        <Button size="sm" variant="primary" type="submit" loading={busy}>
          {t("fields.save")}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          {t("common.cancel")}
        </Button>
        <span className="ms-auto flex items-center gap-1 text-[11.5px] text-ink-4 max-md:hidden">
          <Kbd keys="enter" /> {t("fields.keys.saveHint")} · <Kbd keys="esc" /> {t("fields.keys.cancelHint")}
        </span>
      </div>
    </form>
  );
}
