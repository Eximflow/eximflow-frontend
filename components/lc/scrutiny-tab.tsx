"use client";

// LC-03c Scrutiny: clause by clause — OK, ask to amend (with the wording), or accept the risk (with why).
// LC-04 Request amendment: the clauses marked "amend" as a request to the buyer, opened in the messages composer
// (sending goes through its approval and undo window; nothing is sent from here).
import { Composer } from "@/components/messages/composer";
import { useEffect, useMemo, useRef, useState } from "react";
import { isConflictError } from "@/lib/api/core/errors";
import { useT, type T } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { useAiFeature } from "@/lib/api/me";
import { cn } from "@/lib/cn";
import { formatDate, formatMoney } from "@/lib/format";
import { Button, ButtonLink, Callout, Kbd, Pill, Segmented, Textarea, useToast } from "@/components/ui";
import { AiLabel } from "@/components/ai";
import { IconCopy } from "@/components/ui/icons";
import { amendmentRequest, isEnded, scrutinyIssues, scrutinyPutBody, scrutinySummary, useLcScrutiny, useSaveLcScrutiny, type LetterOfCredit, type ScrutinyDecision, type ScrutinyItem } from "@/lib/api/lc";
import { PaddedDialog, UsageBar, usePersonName } from "@/components/customs/shared";

type Edit = { decision: ScrutinyDecision | null; comment?: string | null; proposed_text?: string | null };
type View = "all" | "flagged" | "undecided" | "stale";
const DECISIONS: ScrutinyDecision[] = ["ok", "amend", "accept_risk"];
type Flag = "soft_clause" | "presentation_period_short" | "presentation_window_short" | "expiry_passed" | "latest_shipment_passed" | "transhipment_prohibited";
const FLAGS = new Set<string>(["soft_clause", "presentation_period_short", "presentation_window_short", "expiry_passed", "latest_shipment_passed", "transhipment_prohibited"]);

const dateOnly = (d: string) => formatDate(d, { day: "numeric", month: "short", year: "numeric" }, "UTC");

/** The clause as a person reads it: amounts and dates formatted, shipment terms named; free wording stays verbatim. */
export function clauseText(item: Pick<ScrutinyItem, "clause_key" | "text">, lc: LetterOfCredit, t: T<"lc">): string {
  const term = (v: LetterOfCredit["transhipment"], wording: string | null) => [v ? t(`terms.shipmentTerm.${v}`) : null, wording && wording.toLowerCase() !== (v ?? "").replace("_", " ") ? wording : null].filter(Boolean).join(" — ") || item.text;
  switch (item.clause_key) {
    case "32B":
      return formatMoney({ amount: lc.amount, currency: lc.currency }, { display: "code" });
    case "31D":
      return [dateOnly(lc.expiry_date), lc.expiry_place].filter(Boolean).join(" · ");
    case "44C":
      return lc.latest_shipment_date ? dateOnly(lc.latest_shipment_date) : item.text;
    case "43P":
      return term(lc.partial_shipments, lc.partial_shipments_text);
    case "43T":
      return term(lc.transhipment, lc.transhipment_text);
    default:
      return item.text;
  }
}

/** What the Document check would suggest for a flagged clause (deterministic flags, AI wording). */
function suggestionFor(item: ScrutinyItem, t: T<"lc">): { decision: ScrutinyDecision; proposed: string | null; why: string } | null {
  if (item.flags.includes("soft_clause")) return { decision: "amend", proposed: t("scrutiny.ai.softWording"), why: t("scrutiny.ai.softWhy") };
  if (item.flags.includes("presentation_period_short") || item.flags.includes("presentation_window_short")) return { decision: "amend", proposed: t("scrutiny.ai.periodWording"), why: t("scrutiny.ai.periodWhy") };
  if (item.flags.includes("transhipment_prohibited")) return { decision: "accept_risk", proposed: null, why: t("scrutiny.ai.transhipWhy") };
  if (item.flags.includes("latest_shipment_passed") || item.flags.includes("expiry_passed")) return { decision: "amend", proposed: t("scrutiny.ai.extendWording"), why: t("scrutiny.ai.extendWhy") };
  return null;
}

export function ScrutinyTab({ lc, readOnly, onRequestAmendment }: { lc: LetterOfCredit; readOnly: boolean; onRequestAmendment: () => void }) {
  const t = useT("lc");
  const errorText = useErrorText();
  const toast = useToast();
  const ai = useAiFeature("document_check");
  const personName = usePersonName();
  const q = useLcScrutiny(lc.id);
  const save = useSaveLcScrutiny(lc.id);
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [view, setView] = useState<View>("all");
  const [active, setActive] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [attempted, setAttempted] = useState(false);
  const refs = useRef<(HTMLLIElement | null)[]>([]);
  const ro = readOnly || isEnded(lc.status);

  const items = useMemo(() => q.data?.items ?? [], [q.data]);
  const merged = useMemo(() => items.map((i) => (edits[i.clause_key] ? { ...i, ...edits[i.clause_key], stale: false } : i)) as ScrutinyItem[], [items, edits]);
  const summary = scrutinySummary(merged);
  const body = scrutinyPutBody(items, edits);
  const issues = scrutinyIssues(body.items, items.map((i) => i.clause_key));
  const issueOf = (key: string) => issues.find((i) => i.clause_key === key);
  const dirty = Object.keys(edits).length > 0;
  // Filter on the saved state, so a clause you are deciding stays in view until you save.
  const shown = merged.filter((_, k) => {
    const i = items[k];
    return view === "flagged" ? i.flags.length > 0 : view === "undecided" ? i.decision === null || i.stale : view === "stale" ? i.stale : true;
  });
  const savedAmend = (q.data?.items ?? []).filter((i) => i.decision === "amend" && !i.stale).length;

  const setEdit = (key: string, patch: Partial<Edit>) => setEdits((e) => {
    const prior = e[key] ?? items.find((item) => item.clause_key === key) ?? { decision: null };
    // A risk justification must not become the reason in a buyer's amendment request.
    const base = patch.decision && patch.decision !== prior.decision
      ? { decision: patch.decision, comment: null, proposed_text: null }
      : prior;
    return { ...e, [key]: { ...base, ...patch } };
  });

  const submit = async () => {
    setAttempted(true);
    setError(null);
    if (issues.length || !q.data) return;
    const editsAtSave = edits;
    try {
      await save.mutateAsync({ body, version: q.data.version });
      // mutateAsync settles after the post-save refetch: a clause decided or changed meanwhile stays unsaved.
      setEdits((cur) => Object.fromEntries(Object.entries(cur).filter(([key, e]) => e !== editsAtSave[key])));
      setAttempted(false);
      toast(t("scrutiny.saved"), { tone: "ok" });
    } catch (err) {
      setError(isConflictError(err) ? t("scrutiny.conflict") : errorText(err));
    }
  };

  // Keyboard: J/K move between clauses, 1/2/3 decide, ⌘S saves.
  useEffect(() => {
    if (ro) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void submit();
        return;
      }
      if (el.closest("input,textarea,select,[contenteditable=true]") || document.querySelector("dialog[open]")) return;
      if (!el.closest("[data-scrutiny]")) return;
      const move = (n: number) => {
        const i = Math.max(0, Math.min(shown.length - 1, n));
        setActive(i);
        refs.current[i]?.focus();
      };
      if (e.key === "j") move(active + 1);
      else if (e.key === "k") move(active - 1);
      else if (["1", "2", "3"].includes(e.key) && shown[active]) setEdit(shown[active].clause_key, { decision: DECISIONS[Number(e.key) - 1] });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (q.isLoading) return <div className="skeleton h-64 w-full rounded-card" />;
  if (q.error) return <Callout tone="block">{errorText(q.error)}</Callout>;

  const sheet = q.data?.terms_sheet;
  const differences = [...(q.data?.items ?? []).flatMap((item) => item.deviations ?? []), ...(q.data?.other_deviations ?? [])];
  const done = summary.total - summary.pending;
  return (
    <div className="flex flex-col gap-4 pb-20" data-scrutiny>
      {sheet && (
        <section className="grid gap-3 rounded-card border border-hairline bg-panel p-4 text-sm" aria-label={t("scrutiny.comparison.differences")}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <ButtonLink href={`/sales/orders/${sheet.sales_order_id}?tab=documents`} variant="link">
              {t("scrutiny.comparison.sheet")} · {sheet.ref} · v{sheet.revision_no}
            </ButtonLink>
            <strong>{t("scrutiny.comparison.differences")} · {differences.length}</strong>
          </div>
          {differences.map((d, index) => (
            <div key={index} data-deviation={d.clause_key} className="grid min-w-0 gap-1 break-words border-t border-line-soft pt-2">
              <strong className={d.severity === "blocking" ? "text-block-ink" : d.severity === "warning" ? "text-warn-ink" : "text-ink"}>
                {d.clause_key} · {t(`scrutiny.comparison.${d.severity}`)}
              </strong>
              <p>{d.message}</p>
              <dl className="grid gap-2 md:grid-cols-2">
                <div><dt className="text-xs text-ink-3">{t("scrutiny.comparison.sheet")}</dt><dd>{d.expected ?? "—"}</dd></div>
                <div><dt className="text-xs text-ink-3">{t("scrutiny.comparison.received")}</dt><dd>{d.found ?? "—"}</dd></div>
              </dl>
            </div>
          ))}
        </section>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-hairline bg-panel px-4 py-3 shadow-raise md:px-5">
        <div className="flex min-w-[220px] flex-1 flex-col gap-1.5">
          <span className="text-[13px] font-medium text-ink">{t("scrutiny.progress", { done, total: summary.total })}</span>
          <UsageBar kind="progress" pct={summary.total ? (done / summary.total) * 100 : 0} label={t("scrutiny.progress", { done, total: summary.total })} className="max-w-[360px]" />
          <span className="text-[12px] text-ink-4">{t("scrutiny.counts", { ok: summary.ok, amend: summary.amend, risk: summary.accept_risk, stale: summary.stale })}</span>
        </div>
        <Segmented<View>
          label={t("scrutiny.filter")}
          value={view}
          onChange={setView}
          size="sm"
          items={[
            { key: "all", label: `${t("scrutiny.views.all")} ${merged.length}` },
            { key: "flagged", label: `${t("scrutiny.views.flagged")} ${merged.filter((i) => i.flags.length).length}` },
            { key: "undecided", label: `${t("scrutiny.views.undecided")} ${summary.pending}` },
            { key: "stale", label: `${t("scrutiny.views.stale")} ${summary.stale}` },
          ]}
        />
      </div>
      {!ro && (
        <p className="m-0 flex flex-wrap items-center gap-1.5 text-[12px] text-ink-4 max-md:hidden">
          <span className="sr-only">{t("scrutiny.keys.spoken")}</span>
          <span aria-hidden="true" className="contents">
          <Kbd keys="j" /> <Kbd keys="k" /> {t("scrutiny.keys.move")} · <Kbd keys="1" /> <Kbd keys="2" /> <Kbd keys="3" /> {t("scrutiny.keys.decide")} · <Kbd keys="mod+s" /> {t("scrutiny.keys.save")}
          </span>
        </p>
      )}
      {shown.length === 0 ? (
        <Callout tone="ok">{t("scrutiny.nothingHere")}</Callout>
      ) : (
        <ol className="m-0 flex list-none flex-col gap-3 p-0">
          {shown.map((item, i) => {
            const issue = attempted ? issueOf(item.clause_key) : undefined;
            const suggestion = ai.enabled && !ro && item.decision === null ? suggestionFor(item, t) : null;
            return (
              <li
                key={item.clause_key}
                ref={(el) => {
                  refs.current[i] = el;
                }}
                tabIndex={active === i ? 0 : -1}
                onFocus={() => setActive(i)}
                aria-label={`${item.tag} ${item.label}`}
                className={cn(
                  "flex flex-col gap-3 rounded-card border bg-panel p-4 shadow-raise outline-none transition-[border-color,box-shadow] focus-visible:border-action focus-visible:shadow-[0_0_0_3px_var(--color-action-tint)] md:p-5",
                  item.flags.length ? "border-warn-line" : "border-hairline",
                  edits[item.clause_key] && "ring-1 ring-action/30",
                )}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="mono shrink-0 rounded-chip bg-subtle px-1.5 py-0.5 text-[11.5px] text-ink-3">{item.clause_key}</span>
                    <span className="min-w-0 break-words text-[13.5px] font-semibold text-ink">{item.label}</span>
                    {item.stale && <Pill tone="warn">{t("scrutiny.stale")}</Pill>}
                  </div>
                  <Segmented<ScrutinyDecision | "none">
                    label={t("scrutiny.decisionFor", { clause: item.clause_key })}
                    size="sm"
                    value={item.decision ?? "none"}
                    onChange={(d) => !ro && d !== "none" && setEdit(item.clause_key, { decision: d })}
                    items={DECISIONS.map((d) => ({ key: d, label: t(`scrutiny.decision.${d}`), disabled: ro }))}
                  />
                </div>
                <p className="mono m-0 whitespace-pre-wrap break-words rounded-control bg-subtle px-3 py-2 text-[12px] leading-[1.55] text-ink-2" dir="ltr">
                  {clauseText(item, lc, t)}
                </p>
                {item.flags.length > 0 && (
                  <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
                    {item.flags.map((f, k) => (
                      <li key={f}>
                        <span className={cn("inline-block rounded-chip px-2 py-0.5 text-[11.5px] font-medium leading-4", f === "expiry_passed" || f === "latest_shipment_passed" ? "bg-block-tint text-block-ink" : "bg-warn-tint text-warn-ink")}>{FLAGS.has(f) ? t(`scrutiny.flags.${f as Flag}`) : (item.flag_labels[k] ?? f)}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {suggestion && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-ai-blue/25 bg-subtle px-3 py-2.5">
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <AiLabel>{t("scrutiny.aiSuggested")}</AiLabel>
                      <span className="text-[12.5px] text-ink-2">
                        {t(`scrutiny.decision.${suggestion.decision}`)}
                        {suggestion.proposed ? ` — “${suggestion.proposed}”` : ""}
                      </span>
                      <span className="text-[12px] text-ink-4">{suggestion.why}</span>
                    </div>
                    <Button size="sm" variant="secondary" onClick={() => setEdit(item.clause_key, { decision: suggestion.decision, proposed_text: suggestion.proposed, comment: suggestion.why })}>
                      {t("scrutiny.useSuggestion")}
                    </Button>
                  </div>
                )}
                {(item.decision === "amend" || item.decision === "accept_risk") && (
                  <div className="grid gap-3 md:grid-cols-2">
                    {item.decision === "amend" && (
                      <Textarea label={t("scrutiny.proposed")} value={item.proposed_text ?? ""} onChange={(v) => setEdit(item.clause_key, { proposed_text: v || null })} rows={2} disabled={ro} error={issue?.code === "amend_needs_wording" ? t("scrutiny.issues.amend_needs_wording") : undefined} />
                    )}
                    <Textarea
                      label={t("scrutiny.comment")}
                      value={item.comment ?? ""}
                      onChange={(v) => setEdit(item.clause_key, { comment: v || null })}
                      rows={2}
                      disabled={ro}
                      required={item.decision === "accept_risk"}
                      error={issue?.code === "risk_needs_comment" ? t("scrutiny.issues.risk_needs_comment") : undefined}
                      className={item.decision === "accept_risk" ? "md:col-span-2" : undefined}
                    />
                  </div>
                )}
                {item.decided_at && !edits[item.clause_key] && <p className="m-0 text-[11.5px] text-ink-4">{t("scrutiny.decidedBy", { who: personName(item.decided_by) ?? t("shared.someone") })} · {formatDate(item.decided_at)}</p>}
              </li>
            );
          })}
        </ol>
      )}
      {error && <Callout tone="block">{error}</Callout>}
      {!ro && (dirty || savedAmend > 0) && (
        <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center justify-between gap-3 border-t border-hairline bg-panel/90 px-4 py-3 backdrop-blur md:-mx-6 md:px-6">
          <span className="text-[12.5px] text-ink-4">{dirty ? t("scrutiny.unsaved", { count: Object.keys(edits).length }) : t("scrutiny.allSaved")}</span>
          <div className="flex flex-wrap gap-2">
            {dirty && (
              <Button variant="ghost" onClick={() => setEdits({})} disabled={save.isPending}>
                {t("shared.discard")}
              </Button>
            )}
            {!dirty && savedAmend > 0 && (
              <Button variant="secondary" onClick={onRequestAmendment}>
                {t("scrutiny.requestAmendment", { count: savedAmend })}
              </Button>
            )}
            {dirty && (
              <Button variant="primary" onClick={() => void submit()} loading={save.isPending}>
                {t("scrutiny.save")}
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function RequestAmendmentDialog({ open, onClose, lc, onMarkRequested }: { open: boolean; onClose: () => void; lc: LetterOfCredit; onMarkRequested?: () => Promise<unknown> }) {
  const t = useT("lc");
  const toast = useToast();
  const [draft, setDraft] = useState<{ title: string; body: string } | null>(null);
  const q = useLcScrutiny(open ? lc.id : null);
  const raw = amendmentRequest(lc.lc_number ?? t("shared.notStated"), q.data?.items ?? []);
  const req = { ...raw, clauses: raw.clauses.map((c) => ({ ...c, current: clauseText({ clause_key: c.key, text: c.current }, lc, t) })) };
  const text = [
    t("request.greeting", { number: req.lcNumber }),
    "",
    ...req.clauses.flatMap((c, i) => [`${i + 1}. ${c.key} ${c.label}`, `   ${t("request.current")}: ${c.current}`, `   ${t("request.asked")}: ${c.proposed ?? "—"}`, ...(c.comment ? [`   ${t("request.why")}: ${c.comment}`] : []), ""]),
    t("request.closing"),
  ].join("\n");
  const [busy, setBusy] = useState(false);
  if (open && draft) return <Composer mode={{ kind: "record", subject: { type: "letter_of_credit", id: lc.id }, amendment: { ...draft, orderId: lc.sales_order_id ?? null } }} onClose={() => setDraft(null)} />;
  const canMark = lc.status === "under_review" || lc.status === "received";
  return (
    <PaddedDialog
      open={open}
      onClose={onClose}
      size="lg"
      title={t("request.title")}
      description={t("request.description")}
      footer={
        <>
          {canMark && onMarkRequested && (
            <Button
              variant="ghost"
              loading={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await onMarkRequested();
                  onClose();
                } finally {
                  setBusy(false);
                }
              }}
            >
              {t("request.markRequested")}
            </Button>
          )}
          <Button
            variant="secondary"
            icon={<IconCopy size={14} />}
            onClick={() => {
              void navigator.clipboard?.writeText(text);
              toast(t("request.copied"), { tone: "ok" });
            }}
          >
            {t("request.copy")}
          </Button>
          <Button variant="primary" disabled={!req.clauses.length} onClick={() => setDraft({ title: t("request.subject", { number: req.lcNumber }), body: text })}>
            {t("request.openComposer")}
          </Button>
        </>
      }
    >
      {req.clauses.length === 0 ? (
        <Callout tone="info">{t("request.none")}</Callout>
      ) : (
        <div className="flex flex-col gap-4">
          <ol className="m-0 flex list-none flex-col gap-3 p-0">
            {req.clauses.map((c) => (
              <li key={c.key} className="flex flex-col gap-2 rounded-card border border-hairline p-3.5">
                <span className="text-[13px] font-semibold text-ink">
                  <span className="mono me-1.5 text-ink-4">{c.key}</span>
                  {c.label}
                </span>
                <div className="grid gap-2 md:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <span className="text-[11.5px] font-medium text-ink-4">{t("request.current")}</span>
                    <p className="mono m-0 whitespace-pre-wrap rounded-control bg-subtle px-2.5 py-1.5 text-[12px] text-ink-3 line-through decoration-block/50" dir="ltr">
                      {c.current}
                    </p>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="text-[11.5px] font-medium text-ink-4">{t("request.asked")}</span>
                    <p className="mono m-0 whitespace-pre-wrap rounded-control bg-ok-tint px-2.5 py-1.5 text-[12px] text-ink" dir="ltr">
                      {c.proposed ?? "—"}
                    </p>
                  </div>
                </div>
                {c.comment && <p className="m-0 text-[12.5px] text-ink-3">{c.comment}</p>}
              </li>
            ))}
          </ol>
          <p className="m-0 flex items-center gap-2 text-[12.5px] text-ink-4">
            {t("request.approvalNote")}
          </p>
        </div>
      )}
    </PaddedDialog>
  );
}
