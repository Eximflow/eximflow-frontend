"use client";

/**
 * QUO-05 Revise · QUO-06 Version compare · QUO-07 Margin approval · QUO-08 Buyer response. Each dialog takes the
 * loaded quotation, mirrors the server's rules before calling it, and says the server's words when it refuses.
 */
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { useErrorText } from "@/lib/i18n/errors";
import { useQueries } from "@tanstack/react-query";
import { Button, DateInput, Dialog, DialogBody, Drawer, NumberInput, Segmented, Select, Textarea, useToast } from "@/components/ui";
import { DateText } from "@/components/patterns";
import { opKey } from "@/lib/api/core/ops";
import { SALES_ROUTES, type Quotation, type QuotationResponse } from "@/lib/api/sales";
import {
  compareVersions,
  counterOfferPreview,
  emptyResponseForm,
  previewOutcome,
  responseBody,
  validateResponse,
  type ResponseFormLine,
} from "@/lib/api/quotations/logic";
import { quotationsApi, useDecideMargin, useQuotationVersions, useRecordResponse, useReviseQuotation } from "@/lib/api/quotations";
import { Amount, useSalesT, useSalesTx, useToday, ScrollX } from "../shared";
// --- draft with AI part 2
import { useFormDraft } from "@/components/ai";
import { useUiT } from "@/components/ui/i18n";
import { useDraftOutcome } from "@/lib/api/ai-drafts/form-drafts";
import { applyResponseDraft, responseCurrent } from "./response-draft";
// --- end draft with AI part 2

/* ------------------------------------------------------------------ QUO-05 Revise */

// QUO-05 Revise quotation — the next revision as a draft; this one stays read-only (superseded).
export function ReviseDialog({ open, onClose, q }: { open: boolean; onClose: () => void; q: Quotation }) {
  const t = useSalesT();
  const router = useRouter();
  const toast = useToast();
  const errorText = useErrorText();
  const revise = useReviseQuotation();
  const responses = (q.responses ?? []).filter((r) => r.outcome === "countered" || r.outcome === "mixed");
  const [reason, setReason] = useState("");
  const [responseId, setResponseId] = useState<string>(responses[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const response = responses.find((r) => r.id === responseId) ?? null;
  const preview = response ? counterOfferPreview(q, response) : null;

  const submit = async () => {
    if (!reason.trim()) {
      setError(t("reason.required"));
      return;
    }
    setError(null);
    try {
      const next = await revise.mutateAsync({ id: q.id, body: { reason: reason.trim(), response_id: responseId || null }, version: q.version });
      toast(t("revise.created", { ref: next.ref, n: next.revision }), { tone: "ok" });
      onClose();
      router.push(SALES_ROUTES.quotation(next.id));
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="md"
      title={t("revise.title", { ref: q.ref, n: q.revision + 1 })}
      description={t("revise.description", { n: q.revision })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={() => void submit()} loading={revise.isPending}>
            {t("revise.create", { n: q.revision + 1 })}
          </Button>
        </>
      }
    >
      <DialogBody className="flex flex-col gap-4">
        <Textarea label={t("fields.reason")} required value={reason} onChange={setReason} rows={2} maxLength={500} placeholder={t("revise.reasonHint")} />
        {responses.length > 0 && (
          <Select
            label={t("revise.fromCounter")}
            value={responseId}
            onChange={setResponseId}
            options={[{ value: "", label: t("revise.noCounter") }, ...responses.map((r) => ({ value: r.id, label: `${r.outcome_label} · ${r.received_at.slice(0, 10)}` }))]}
          />
        )}
        {preview && (
          <ScrollX label={t("revise.fromCounter")} className="rounded-control border border-hairline">
            <table className="table-stack w-full min-w-[420px] border-collapse text-[12.5px]">
              <thead>
                <tr className="text-ink-4">
                  <th className="px-3 py-2 text-start font-medium">{t("fields.description")}</th>
                  <th className="px-3 py-2 text-end font-medium">{t("fields.quantity")}</th>
                  <th className="px-3 py-2 text-end font-medium">{t("fields.unitPrice")}</th>
                </tr>
              </thead>
              <tbody>
                {preview.lines.map((l) => (
                  <tr key={l.line_no} className="border-t border-line-soft">
                    <td data-stack="title" className="px-3 py-2">{l.description}</td>
                    <td data-label={t("fields.quantity")} className="mono px-3 py-2 text-end">{l.from.quantity === l.to.quantity ? l.to.quantity : `${l.from.quantity} → ${l.to.quantity}`}</td>
                    <td data-label={t("fields.unitPrice")} className="mono px-3 py-2 text-end">{l.from.unit_price === l.to.unit_price ? (l.to.unit_price ?? "—") : `${l.from.unit_price ?? "—"} → ${l.to.unit_price ?? "—"}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollX>
        )}
        {error && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {error}
          </p>
        )}
      </DialogBody>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ QUO-06 Compare */

// QUO-06 Version compare — two revisions side by side: header terms, lines added/removed/changed, totals.
export function CompareDrawer({ open, onClose, q }: { open: boolean; onClose: () => void; q: Quotation }) {
  const t = useSalesT();
  const versions = useQuotationVersions(open ? q.id : null);
  const list = useMemo(() => [...(versions.data?.versions ?? [])].sort((a, b) => a.revision - b.revision), [versions.data]);
  const [older, setOlder] = useState<string>("");
  const [newer, setNewer] = useState<string>("");
  const olderId = older || list[list.length - 2]?.id || "";
  const newerId = newer || list[list.length - 1]?.id || "";
  const reads = useQueries({
    queries: (open && olderId && newerId && olderId !== newerId ? [olderId, newerId] : []).map((vid) => ({ queryKey: opKey("get_quotation", { path: { quotation_id: vid } }), queryFn: () => quotationsApi.get(vid), enabled: open && !!vid })),
  });
  const [a, b] = [reads[0]?.data, reads[1]?.data];
  const diff = a && b && a.id !== b.id ? compareVersions(a, b) : null;
  const options = list.map((v) => ({ value: v.id, label: `${t("quotation.revision", { n: v.revision })} · ${v.status_label}` }));

  return (
    <Drawer open={open} onClose={onClose} size="md" title={t("compare.title", { ref: q.ref })} description={t("compare.description")}>
      <div className="flex flex-col gap-5 p-5">
        {list.length < 2 ? (
          <p className="m-0 text-[13px] text-ink-3">{t("compare.onlyOne")}</p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Select label={t("compare.from")} value={olderId} onChange={setOlder} options={options} />
              <Select label={t("compare.to")} value={newerId} onChange={setNewer} options={options} />
            </div>
            {!diff ? (
              <p className="m-0 text-[13px] text-ink-4">{reads.some((r) => r.isLoading) ? t("common.loading") : t("compare.pickTwo")}</p>
            ) : (
              <>
                <section className="flex flex-col gap-2">
                  <h3 className="m-0 text-[13px] font-semibold">{t("compare.terms")}</h3>
                  {diff.header.length ? (
                    <table className="w-full border-collapse text-[12.5px]">
                      <tbody>
                        {diff.header.map((c) => (
                          <tr key={c.field} className="border-t border-line-soft">
                            <th scope="row" className="w-1/3 py-2 pe-3 text-start font-normal text-ink-4">
                              {c.label}
                            </th>
                            <td className="py-2 text-ink-3 line-through decoration-ink-5">{String(c.from ?? "—")}</td>
                            <td className="py-2 font-medium text-ink">{String(c.to ?? "—")}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <p className="m-0 text-[12.5px] text-ink-4">{t("compare.noChange")}</p>
                  )}
                </section>
                <section className="flex flex-col gap-2">
                  <h3 className="m-0 text-[13px] font-semibold">{t("fields.lines")}</h3>
                  {diff.lines.length ? (
                    <ul className="m-0 flex list-none flex-col gap-2 p-0">
                      {diff.lines.map((l, i) => (
                        <li key={i} className={cn("rounded-control border px-3 py-2 text-[12.5px]", l.kind === "added" ? "border-ok-line bg-ok-tint" : l.kind === "removed" ? "border-block-line bg-block-tint" : "border-hairline")}>
                          <span className="font-medium">{l.description}</span>
                          <span className="ms-2 text-ink-4">{t(`compare.${l.kind}` as "compare.added")}</span>
                          {l.changes.map((c) => (
                            <span key={c.field} className="mt-0.5 block text-ink-3">
                              {c.label}: <span className="line-through decoration-ink-5">{String(c.from ?? "—")}</span> → <span className="font-medium text-ink">{String(c.to ?? "—")}</span>
                            </span>
                          ))}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="m-0 text-[12.5px] text-ink-4">{t("compare.noChange")}</p>
                  )}
                </section>
                <section className="flex items-center justify-between rounded-control bg-subtle px-3 py-2.5 text-[13px]">
                  <span className="text-ink-3">{t("fields.total")}</span>
                  <span className="flex items-center gap-2">
                    <Amount amount={a?.total_amount} currency={a?.currency} size="sm" />
                    <span className="text-ink-4">→</span>
                    <Amount amount={b?.total_amount} currency={b?.currency} size="sm" />
                  </span>
                </section>
              </>
            )}
          </>
        )}
      </div>
    </Drawer>
  );
}

/* ------------------------------------------------------------------ QUO-07 Margin approval */

// QUO-07 Request margin approval — a margin below the floor goes to an approver before sending or accepting.
export function MarginDialog({ open, onClose, q, mode }: { open: boolean; onClose: () => void; q: Quotation; mode: "request" | "decide" }) {
  const t = useSalesT();
  const toast = useToast();
  const errorText = useErrorText();
  const decide = useDecideMargin();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const a = q.margin_approval;

  const run = async (decision: "requested" | "approved" | "rejected") => {
    setError(null);
    try {
      await decide.mutateAsync({ id: q.id, body: { decision, note: note.trim() || null }, version: q.version });
      toast(t(`marginDialog.done.${decision}` as "marginDialog.done.requested", { ref: q.ref }), { tone: decision === "rejected" ? "info" : "ok" });
      setNote("");
      onClose();
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      title={mode === "request" ? t("marginDialog.requestTitle", { ref: q.ref }) : t("marginDialog.decideTitle", { ref: q.ref })}
      footer={
        mode === "request" ? (
          <>
            <Button variant="ghost" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button variant="primary" loading={decide.isPending} onClick={() => void run("requested")}>
              {t("actions.requestMarginApproval")}
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button variant="danger" loading={decide.isPending} onClick={() => void run("rejected")}>
              {t("actions.rejectMargin")}
            </Button>
            <Button variant="primary" loading={decide.isPending} onClick={() => void run("approved")}>
              {t("actions.approveMargin")}
            </Button>
          </>
        )
      }
    >
      <DialogBody className="flex flex-col gap-4">
        <dl className="m-0 grid grid-cols-3 gap-3 rounded-control bg-subtle p-3 text-[13px]">
          <div>
            <dt className="text-[12px] text-ink-4">{t("fields.margin")}</dt>
            <dd className="mono m-0 font-semibold text-block-ink">{q.margin_pct ? `${q.margin_pct}%` : "—"}</dd>
          </div>
          <div>
            <dt className="text-[12px] text-ink-4">{t("quotation.floor")}</dt>
            <dd className="mono m-0 font-semibold">{a?.floor_pct ? `${a.floor_pct}%` : "—"}</dd>
          </div>
          <div>
            <dt className="text-[12px] text-ink-4">{t("fields.total")}</dt>
            <dd className="m-0">
              <Amount amount={q.total_amount} currency={q.currency} size="sm" />
            </dd>
          </div>
        </dl>
        {mode === "decide" && a?.note && <p className="m-0 text-[13px] text-ink-2">{t("marginDialog.requesterNote", { note: a.note })}</p>}
        <Textarea label={mode === "request" ? t("marginDialog.noteToApprover") : t("fields.note")} optional value={note} onChange={setNote} rows={3} maxLength={500} />
        {error && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {error}
          </p>
        )}
      </DialogBody>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ QUO-08 Buyer response */

// QUO-08 Record buyer response — what the buyer said per line: accepted, rejected or a counter-offer.
export function ResponseDialog({ open, onClose, q }: { open: boolean; onClose: () => void; q: Quotation }) {
  const t = useSalesT();
  const tx = useSalesTx();
  const toast = useToast();
  const errorText = useErrorText();
  const today = useToday();
  const record = useRecordResponse();
  const [lines, setLines] = useState<ResponseFormLine[]>(() => emptyResponseForm(q));
  const [channel, setChannel] = useState<"email" | "whatsapp" | "phone" | "meeting" | "portal">("email");
  const [receivedOn, setReceivedOn] = useState<string | null>(today);
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const outcome = previewOutcome(lines.map((l) => l.decision));
  const setLine = (i: number, patch: Partial<ResponseFormLine>) => {
    setPick((p) => p.filter((x) => x !== i)); // draft with AI part 2: the person has handled this row
    setLines((ls) => ls.map((l, n) => (n === i ? { ...l, ...patch } : l)));
  };

  // --- draft with AI part 2
  const ui = useUiT();
  const draftOutcome = useDraftOutcome();
  // Counter prices and quantities read from the buyer's email stay marked until the person types over them.
  const [sourced, setSourced] = useState<readonly string[]>([]);
  // Rows the draft could not match to a quotation line: the person checks which line they are for.
  const [pick, setPick] = useState<readonly number[]>([]);
  const draft = useFormDraft({
    kind: "counter_offer",
    subject: { type: "quotation", id: q.id },
    outcome: draftOutcome,
    // The description is context for the review: the dialog has no field for it.
    only: (path) => !/^lines\.\d+\.description$/.test(path),
    current: () => responseCurrent({ lines, note }),
    apply: (fields, d) => {
      const r = applyResponseDraft({ lines, note }, fields, d);
      if (r.applied.length) {
        setLines(r.state.lines);
        setNote(r.state.note);
        setSourced((p) => [...new Set([...p, ...r.fromSource])]);
        setPick((p) => [...new Set([...p, ...r.pick])]);
      }
      return r.applied;
    },
  });
  const close = () => {
    draftOutcome.discarded();
    onClose();
  };
  const unmark = (key: string) => setSourced((p) => p.filter((x) => x !== key));
  const fromSource = (key: string) => (sourced.includes(key) ? <span className="text-warn-ink">{ui("ai.draft.fromSourceNote")}</span> : undefined);
  // --- end draft with AI part 2

  const submit = async () => {
    const e = validateResponse(lines);
    setErrors(e);
    if (Object.keys(e).length) return;
    setError(null);
    try {
      const body = responseBody(lines, { channel: channel as never, note: note.trim() || null, received_at: receivedOn ? new Date(`${receivedOn}T12:00:00Z`).toISOString() : undefined });
      await record.mutateAsync({ id: q.id, body });
      draftOutcome.saved(body); // draft with AI part 2
      toast(t("response.recorded", { outcome: tx(`response.outcomes.${outcome}`) }), { tone: "ok" });
      onClose();
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <>
    <Dialog
      open={open}
      onClose={close}
      size="lg"
      title={t("response.title", { ref: q.ref })}
      description={
        <span className="flex flex-col items-start gap-2 max-md:items-stretch">
          {t("response.description")}
          {/* draft with AI part 2: in the dialog header */}
          {draft.available && (
            <Button variant="ai" size="sm" className="max-md:min-h-11" onClick={draft.open} loading={draft.pending}>
              {ui("ai.draft.button")}
            </Button>
          )}
        </span>
      }
      footer={
        <>
          <span className="me-auto text-[13px] text-ink-3 max-md:me-0">
            {t("response.outcome")}: <strong className="font-semibold text-ink">{tx(`response.outcomes.${outcome}`)}</strong>
          </span>
          <Button variant="ghost" onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={() => void submit()} loading={record.isPending}>
            {t("response.save")}
          </Button>
        </>
      }
    >
      <DialogBody className="flex flex-col gap-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select label={t("send.channel")} value={channel} onChange={(v) => setChannel(v as typeof channel)} options={(["email", "whatsapp", "phone", "meeting", "portal"] as const).map((c) => ({ value: c, label: tx(`response.channels.${c}`) }))} />
          <DateInput label={t("response.receivedOn")} value={receivedOn} onChange={setReceivedOn} max={today} />
        </div>
        <ol className="m-0 flex list-none flex-col gap-3 p-0">
          {lines.map((l, i) => {
            const ql = q.lines.find((x) => x.id === l.line_id);
            return (
              <li key={l.line_id} className="flex flex-col gap-2.5 rounded-control border border-hairline p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[13px] font-medium">
                    {ql?.line_no}. {ql?.description}
                    <span className="ms-2 text-[12px] font-normal text-ink-4">
                      {ql?.quantity} {ql?.unit} · {ql?.unit_price ?? "—"} {q.currency}
                    </span>
                  </span>
                  <Segmented
                    size="sm"
                    label={t("response.decisionFor", { n: ql?.line_no ?? i + 1 })}
                    value={l.decision}
                    onChange={(d) => setLine(i, { decision: d })}
                    items={(["accepted", "rejected", "counter"] as const).map((d) => ({ key: d, label: tx(`response.decisions.${d}`) }))}
                  />
                </div>
                {pick.includes(i) && (
                  <p role="note" className="m-0 text-[12.5px] text-warn-ink">
                    {t("costing.draft.pickLine")}
                  </p>
                )}
                {l.decision === "counter" && (
                  <div className="grid grid-cols-2 gap-3">
                    <NumberInput label={t("response.counterPrice", { currency: q.currency })} value={l.counter_unit_price} onChange={(v) => { unmark(`${i}.counter_unit_price`); setLine(i, { counter_unit_price: v }); }} scale={4} min="0" error={errors[`lines.${i}.counter_unit_price`] ?? errors[`lines.${i}`]} hint={fromSource(`${i}.counter_unit_price`)} />
                    <NumberInput label={t("response.counterQty", { unit: ql?.unit ?? "" })} value={l.counter_quantity} onChange={(v) => { unmark(`${i}.counter_quantity`); setLine(i, { counter_quantity: v }); }} scale={3} min="0" error={errors[`lines.${i}.counter_quantity`]} hint={fromSource(`${i}.counter_quantity`)} />
                  </div>
                )}
              </li>
            );
          })}
        </ol>
        <Textarea label={t("fields.note")} optional value={note} onChange={setNote} rows={2} maxLength={1000} />
        {error && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {error}
          </p>
        )}
      </DialogBody>
    </Dialog>
    {draft.element /* draft with AI part 2 */}
    </>
  );
}

/** Responses tab body: each recorded answer with its per-line decisions. */
export function ResponsesList({ q }: { q: Quotation }) {
  const t = useSalesT();
  const tx = useSalesTx();
  const list = [...(q.responses ?? [])].sort((a, b) => b.received_at.localeCompare(a.received_at));
  if (!list.length) return <p className="m-0 text-[13px] text-ink-4">{t("empty.responses")}</p>;
  return (
    <ol className="m-0 flex list-none flex-col gap-3 p-0">
      {list.map((r: QuotationResponse) => (
        <li key={r.id} className="rounded-control border border-hairline p-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
            <span className="font-medium">{r.outcome_label}</span>
            <span className="text-[12px] text-ink-4">
              {r.channel ? tx(`response.channels.${r.channel}`) : ""} · <DateText value={r.received_at} />
            </span>
          </div>
          <ul className="m-0 mt-2 flex list-none flex-col gap-1 p-0 text-[12.5px]">
            {r.lines.map((l) => {
              const ql = q.lines.find((x) => x.id === l.line_id || x.line_no === l.line_no);
              return (
                <li key={l.line_no} className="flex flex-wrap justify-between gap-2">
                  <span className="text-ink-2">
                    {ql?.line_no}. {ql?.description}
                  </span>
                  <span className={l.decision === "accepted" ? "text-ok-ink" : l.decision === "rejected" ? "text-block-ink" : "text-warn-ink"}>
                    {tx(`response.decisions.${l.decision}`)}
                    {l.decision === "counter" && ` · ${[l.counter_unit_price ? `${l.counter_unit_price} ${q.currency}` : null, l.counter_quantity ? `${l.counter_quantity} ${ql?.unit ?? ""}` : null].filter(Boolean).join(" · ")}`}
                  </span>
                </li>
              );
            })}
          </ul>
          {r.note && <p className="m-0 mt-2 text-[12.5px] text-ink-3">{r.note}</p>}
        </li>
      ))}
    </ol>
  );
}
