"use client";

// CUS-03 the findings of the backend's field-by-field check: filter chips, a table (cards on a phone), the
// decision choices with their note (both inline: a portal menu sits under a modal dialog, and a nested modal unmounts it), the round chips and the typed value for a field the reading missed.
// `checklist_value` comes from an outside file: it is only ever rendered as plain text.
import { useRef, useState, type KeyboardEvent } from "react";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { cn } from "@/lib/cn";
import type { Tone } from "@/lib/api/core/types";
import { Button, EmptyState, Pill, Textarea } from "@/components/ui";
import { AiLabel } from "@/components/ai";
import { useCorrectField, useDocumentFields } from "@/lib/api/documents/hooks";
import { useDecideFinding, type ChecklistComparison, type ChecklistFinding, type CheckResult, type FindingDecision, type RoundStatus } from "@/lib/api/customs";
import { errorCode } from "./shared";

export type FindingFilter = "needs" | "all" | "changes" | CheckResult;

const RESULT_TONE: Record<CheckResult, Tone> = { blocking: "block", check: "warn", match: "ok", not_read: "neutral", no_reference: "neutral" };
const ROUND_TONE: Record<RoundStatus, Tone> = { fixed: "ok", still_open: "warn", changed_unasked: "block" };
const RESULT_FILTERS: CheckResult[] = ["blocking", "check", "not_read", "no_reference", "match"];
const DECISIONS: FindingDecision[] = ["ask_broker", "broker_right", "dismissed"];

/** Blocking and worth-a-check findings nobody has decided yet. */
export const needsDecision = (f: ChecklistFinding) => (f.result === "blocking" || f.result === "check") && f.decision === null;

export function visibleFindings(findings: readonly ChecklistFinding[], filter: FindingFilter): ChecklistFinding[] {
  if (filter === "all") return [...findings];
  if (filter === "needs") return findings.filter(needsDecision);
  if (filter === "changes") return findings.filter((f) => f.round_status !== null);
  return findings.filter((f) => f.result === filter);
}

const chipClass = (on: boolean) =>
  cn(
    "inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-medium touch:min-h-11 max-md:min-h-11",
    on ? "border-action bg-action-tint text-action" : "border-control bg-panel text-ink-3 hover:bg-subtle",
  );

export function ChecklistFindings({
  comparison,
  shipmentId,
  filter,
  onFilter,
  readOnly,
  aiOn,
  highlight,
  busy,
  onTyped,
}: {
  comparison: ChecklistComparison;
  shipmentId: string;
  filter: FindingFilter;
  onFilter: (f: FindingFilter) => void;
  /** No compare/decide/type controls: a viewer, or a version that is decided or superseded. */
  readOnly: boolean;
  aiOn: boolean;
  /** Findings the backend named in a 409 `checklist_blocking_differences`. */
  highlight: ReadonlySet<string>;
  busy: boolean;
  /** A typed value was saved (200): the comparison runs again. */
  onTyped: () => void;
}) {
  const t = useT("customs");
  const errorText = useErrorText();
  const decide = useDecideFinding(shipmentId, comparison.version_no);
  const correct = useCorrectField(comparison.document_id);
  const fields = useDocumentFields(comparison.document_id);
  const [choosing, setChoosing] = useState<string | null>(null);
  const [pick, setPick] = useState<{ finding: ChecklistFinding; decision: FindingDecision } | null>(null);
  const [note, setNote] = useState("");
  const [rowError, setRowError] = useState<{ id: string; text: string } | null>(null);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);

  const { summary, findings } = comparison;
  const rows = visibleFindings(findings, filter);
  const activeIdx = Math.min(active, Math.max(0, rows.length - 1));
  const count: Record<FindingFilter, number> = {
    needs: findings.filter(needsDecision).length,
    all: findings.length,
    changes: findings.filter((f) => f.round_status !== null).length,
    ...summary,
  };

  const rowEls = () => Array.from(root.current?.querySelectorAll<HTMLElement>("[data-finding-row]") ?? []);
  const onKey = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement;
    if (el.closest("input,textarea,[role=menu]") || e.metaKey || e.ctrlKey) return;
    const rowsEls = rowEls();
    const move = (to: number) => {
      const n = Math.max(0, Math.min(rowsEls.length - 1, to));
      setActive(n);
      rowsEls[n]?.focus();
    };
    if (e.key === "j" || e.key === "ArrowDown") {
      e.preventDefault();
      move(activeIdx + 1);
    } else if (e.key === "k" || e.key === "ArrowUp") {
      e.preventDefault();
      move(activeIdx - 1);
    } else if (e.key === " " && el.hasAttribute("data-finding-row")) {
      const trigger = el.querySelector<HTMLElement>("[data-decide]");
      if (trigger) {
        e.preventDefault();
        trigger.click();
      }
    }
  };

  const submitDecision = async () => {
    if (!pick) return;
    const { finding, decision } = pick;
    setRowError(null);
    try {
      await decide.mutateAsync({ finding, body: { decision, note: note.trim() || null } });
      setPick(null);
      setNote("");
    } catch (err) {
      setPick(null);
      setNote("");
      const code = errorCode(err);
      const status = (err as { status?: number }).status;
      setRowError({ id: finding.id, text: status === 412 ? t("checklist.check.changed") : code === "finding_not_decidable" || code === "checklist_decided" ? t(`checklist.check.errors.${code}`) : errorText(err) });
    }
  };

  const save = async (f: ChecklistFinding) => {
    const value = (typed[f.id] ?? "").trim();
    if (!value) return;
    setRowError(null);
    setSaving(f.id);
    try {
      // A field row that already exists (value null) is versioned: send its version so the API does not answer 428.
      const existing = fields.data?.groups.flatMap((g) => g.fields).find((x) => x.key === f.field_key && (x.row_index ?? null) === null);
      await correct.mutateAsync({ field: { key: f.field_key, row_index: null, ...(existing?.version ? { version: existing.version } : {}) }, value });
      setSaved((s) => ({ ...s, [f.id]: true }));
      onTyped();
    } catch (err) {
      setRowError({ id: f.id, text: errorText(err) });
    } finally {
      setSaving(null);
    }
  };

  const sourceOf = (src: string | null) => {
    if (!src) return null;
    if (src === "CI") return t("checklist.check.sources.CI");
    if (src === "PL") return t("checklist.check.sources.PL");
    if (src === "MASTER") return t("checklist.check.sources.MASTER");
    if (src === "declaration") return t("checklist.check.sources.declaration");
    if (src === "rule") return t("checklist.check.sources.rule");
    if (src.startsWith("incentive:")) return t("checklist.check.sources.incentive", { name: src.slice("incentive:".length).replace(/_/g, " ") });
    if (src.startsWith("registration:")) return t("checklist.check.sources.registration", { name: src.slice("registration:".length).replace(/_/g, " ") });
    return src;
  };

  const chips: { key: FindingFilter; label: string }[] = [
    { key: "needs", label: t("checklist.check.filters.needs") },
    { key: "all", label: t("checklist.check.filters.all") },
    ...RESULT_FILTERS.filter((r) => summary[r] > 0).map((r) => ({ key: r as FindingFilter, label: t(`checklist.check.results.${r}`) })),
    ...(comparison.previous_version_no !== null ? [{ key: "changes" as FindingFilter, label: t("checklist.check.filters.changes", { n: comparison.previous_version_no }) }] : []),
  ];

  return (
    <div ref={root} className="flex min-w-0 flex-col gap-3" onKeyDown={onKey}>
      {comparison.previous_version_no !== null && (
        <div className="flex flex-wrap items-center gap-2 rounded-card border border-hairline bg-subtle px-3 py-2 text-[12.5px] text-ink-3" aria-label={t("checklist.check.since", { n: comparison.previous_version_no })} role="group">
          <span className="font-medium text-ink-2">{t("checklist.check.since", { n: comparison.previous_version_no })}</span>
          {(["fixed", "still_open", "changed_unasked"] as const).map((r) => (
            <Pill key={r} tone={ROUND_TONE[r]}>{`${t(`checklist.check.rounds.${r}`)} · ${summary[r]}`}</Pill>
          ))}
        </div>
      )}
      <div role="group" aria-label={t("checklist.check.filterLabel")} className="flex flex-wrap gap-1.5">
        {chips.map((c) => (
          <button key={c.key} type="button" aria-pressed={filter === c.key} onClick={() => onFilter(c.key)} className={chipClass(filter === c.key)}>
            {c.label}
            <span className="tabular-nums text-ink-4">{count[c.key]}</span>
          </button>
        ))}
      </div>
      {findings.length === 0 ? (
        <EmptyState compact title={t("checklist.check.empty.title")}>
          {t("checklist.check.empty.body")}
        </EmptyState>
      ) : rows.length === 0 ? (
        <p className="m-0 rounded-card border border-hairline px-3 py-4 text-[13px] text-ink-4">{t("checklist.check.filterEmpty")}</p>
      ) : (
        <div className="rounded-card md:border md:border-hairline">
          <div aria-hidden="true" className="hidden grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)_7.5rem] gap-3 rounded-t-card bg-subtle px-3 py-2 text-[12px] font-medium text-ink-4 md:grid">
            <span>{t("checklist.field")}</span>
            <span>{t("checklist.found")}</span>
            <span>{t("checklist.expected")}</span>
            <span />
          </div>
          <ul aria-label={t("checklist.compare")} className="m-0 flex list-none flex-col gap-2 p-0 md:gap-0">
            {rows.map((f, i) => {
              const decidable = f.result === "blocking" || f.result === "check";
              const typable = f.result === "not_read" && f.row_ref === null && !readOnly;
              const hot = highlight.has(f.id);
              return (
                <li
                  key={f.id}
                  data-finding-row
                  tabIndex={activeIdx === i ? 0 : -1}
                  onFocus={() => setActive(i)}
                  className={cn(
                    "grid gap-2 border-hairline p-3 outline-none focus-visible:bg-action-tint max-md:rounded-card max-md:border md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)_7.5rem] md:items-start md:gap-3 md:border-t md:first:border-t-0",
                    hot ? "bg-block-tint ring-2 ring-block" : f.result === "blocking" && "bg-block-tint/40",
                  )}
                >
                  <div className="flex min-w-0 flex-col gap-1.5">
                    <span className="break-words text-[13px] font-medium text-ink-2">{f.label}</span>
                    <span className="flex flex-wrap items-center gap-1.5">
                      <Pill tone={RESULT_TONE[f.result]}>{t(`checklist.check.results.${f.result}`)}</Pill>
                      {f.round_status && <Pill tone={ROUND_TONE[f.round_status]}>{t(`checklist.check.rounds.${f.round_status}`)}</Pill>}
                      {f.decision && <Pill tone="info">{t(`checklist.check.decisions.${f.decision}`)}</Pill>}
                    </span>
                    {f.decision_note && <span className="break-words text-[12px] text-ink-4">{f.decision_note}</span>}
                  </div>
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="text-[11.5px] text-ink-4 md:hidden">{t("checklist.found")}</span>
                    {typable && f.checklist_value === null ? (
                      <span className="flex flex-col gap-1">
                        <span className="text-[12.5px] text-ink-4">{t("checklist.check.results.not_read")}</span>
                        <span className="flex items-center gap-1.5">
                          <input
                            type="text"
                            aria-label={t("checklist.foundField", { field: f.label })}
                            value={typed[f.id] ?? ""}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) e.stopPropagation();
                            }}
                            onChange={(e) => {
                              setTyped((x) => ({ ...x, [f.id]: e.target.value }));
                              setSaved((x) => ({ ...x, [f.id]: false }));
                            }}
                            className="mono h-8 w-full min-w-0 rounded-control border border-control bg-panel px-2 text-[13px] outline-none focus:border-action touch:h-11"
                          />
                          <Button size="sm" variant="secondary" className="touch:h-11" loading={saving === f.id} disabled={!(typed[f.id] ?? "").trim() || busy} onClick={() => void save(f)}>
                            {t("checklist.check.save")}
                          </Button>
                        </span>
                        {saved[f.id] && <span className="text-[12px] text-ok-ink">{t("checklist.check.saved")}</span>}
                      </span>
                    ) : (
                      <span className={cn("mono break-words text-[13px]", f.checklist_value === null ? "text-ink-4" : "text-ink")}>{f.checklist_value ?? (f.result === "not_read" ? t("checklist.check.results.not_read") : "—")}</span>
                    )}
                    {aiOn && !f.checklist_confirmed && f.checklist_value !== null && <AiLabel size="xs">{t("checklist.check.aiUnchecked")}</AiLabel>}
                  </div>
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="text-[11.5px] text-ink-4 md:hidden">{t("checklist.expected")}</span>
                    {f.our_value === null ? (
                      <span className="text-[13px] text-ink-4">{t("checklist.check.results.no_reference")}</span>
                    ) : (
                      <>
                        <span className="mono break-words text-[13px] text-ink">{f.our_value}</span>
                        {f.our_source && <span className="text-[11.5px] text-ink-4">{sourceOf(f.our_source)}</span>}
                      </>
                    )}
                  </div>
                  <div className="flex min-w-0 flex-col items-start gap-1 md:items-end">
                    {decidable && !readOnly && (
                      <Button
                        size="sm"
                        variant="secondary"
                        data-decide
                        aria-expanded={choosing === f.id}
                        aria-label={t("checklist.check.decideFor", { field: f.label })}
                        className="max-md:h-11 max-md:w-full max-md:justify-center touch:h-11"
                        loading={decide.isPending && pick?.finding.id === f.id}
                        onClick={() => setChoosing((c) => (c === f.id ? null : f.id))}
                      >
                        {t("checklist.check.decide")}
                      </Button>
                    )}
                  </div>
                  {choosing === f.id && (
                    <div role="group" aria-label={t("checklist.check.decideFor", { field: f.label })} className="flex flex-wrap gap-2 md:col-span-4 md:justify-end">
                      {DECISIONS.map((d) => (
                        <Button
                          key={d}
                          size="sm"
                          variant={f.decision === d ? "primary" : "secondary"}
                          className="max-md:h-11 max-md:w-full max-md:justify-center touch:h-11"
                          onClick={() => {
                            setChoosing(null);
                            setNote(f.decision_note ?? "");
                            setPick({ finding: f, decision: d });
                          }}
                        >
                          {t(`checklist.check.actions.${d}`)}
                        </Button>
                      ))}
                    </div>
                  )}
                  {pick?.finding.id === f.id && (
                    <div
                      role="group"
                      aria-label={t(`checklist.check.actions.${pick.decision}`)}
                      className="flex flex-col gap-2 rounded-card border border-hairline bg-subtle p-3 md:col-span-4"
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                          e.preventDefault();
                          e.stopPropagation();
                          if (!decide.isPending) void submitDecision();
                        }
                      }}
                    >
                      <Textarea label={t("checklist.check.decisionNote")} value={note} onChange={setNote} rows={2} maxLength={2000} optional autoFocus />
                      <div className="flex flex-wrap justify-end gap-2 max-md:flex-col-reverse max-md:[&>*]:h-11">
                        <Button variant="ghost" onClick={() => setPick(null)} disabled={decide.isPending}>
                          {t("form.cancel")}
                        </Button>
                        <Button variant="primary" onClick={() => void submitDecision()} loading={decide.isPending}>
                          {t("checklist.check.saveDecision")}
                        </Button>
                      </div>
                    </div>
                  )}
                  {rowError?.id === f.id && (
                    <p role="alert" className="m-0 text-[12.5px] text-block-ink md:col-span-4">
                      {rowError.text}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
