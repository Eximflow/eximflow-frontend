"use client";

// RCP-01 › receipt: what came in, how it converted, what it settled; match (RCP-03) and undo a match.
import Link from "next/link";
import { useState } from "react";
import { AiLabel } from "@/components/ai";
import { Button, ConfirmDialog, KeyValueList, RefChip, Skeleton, Textarea, useToast } from "@/components/ui";
import { ErrorPanel, DateText } from "@/components/patterns";
import { useReceipt, useUndoAllocation, type Allocation, type PaymentDetail } from "@/lib/api/receipts";
import * as D from "@/lib/api/payments/decimal";
import { useErrorText } from "@/lib/i18n/errors";
import { formatDate, formatMoney } from "@/lib/format";
import { Drawer, Amount, Meter, StatusPill, useMoneyAccess, useMoneyT } from "../shared";
// --- #87 forward utilisations
import { formatRate, type ReceiptForwardUtilisation } from "@/lib/api/payments";
import { GainLoss } from "../forwards/gain-loss";
// --- end #87
import { RealisedFxSummary } from "../realised-fx/line-summary"; // #169
import { AllocateDialog } from "./allocate-dialog";
import { useCreditNoteDraft } from "./credit-note-draft"; // draft with AI part 2
import { OrderAdvance } from "./order-advance";
import { ChargeDisputeSection } from "./charge-dispute"; // #364

export const receiptTone = (s: string) => (s === "allocated" ? "ok" : s === "partially_allocated" ? "warn" : "info");

/** Everything the drawer holds (the match and undo dialogs, a Draft credit note in progress) starts over for another receipt. */
export function ReceiptDrawer(props: { id: string | null; onClose: () => void }) {
  return <ReceiptDrawerFor key={props.id ?? "none"} {...props} />;
}

function ReceiptDrawerFor({ id, onClose }: { id: string | null; onClose: () => void }) {
  const t = useMoneyT();
  const q = useReceipt(id);
  const p = q.data;
  const { canWrite } = useMoneyAccess();
  const [matching, setMatching] = useState(false);
  const [undoing, setUndoing] = useState<Allocation | null>(null);
  // draft with AI part 2: its dialogs sit beside the drawer, not inside it
  const creditNote = useCreditNoteDraft(p?.id ?? null, () => setMatching(true));

  return (
    <>
      <Drawer
        open={!!id}
        onClose={onClose}
        modal={!matching && !undoing && !creditNote.active}
        size="md"
        title={p ? p.payer_name ?? p.remitter_text ?? t("receipt.unknownPayer") : t("receipt.one")}
        description={p ? <span className="mono">{p.bank_reference ?? t("receipt.noReference")}</span> : undefined}
        footer={
          p && canWrite && D.isPositive(p.unallocated_amount) ? (
            <div className="flex w-full justify-end max-md:flex-col">
              <Button variant="primary" onClick={() => setMatching(true)}>
                {t("receipt.matchLeft", { amount: formatMoney({ amount: p.unallocated_amount, currency: p.currency }, { display: "code" }) })}
              </Button>
            </div>
          ) : undefined
        }
      >
        {q.isLoading ? (
          <div className="flex flex-col gap-3">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : q.error ? (
          <ErrorPanel error={q.error} onRetry={() => q.refetch()} compact />
        ) : p ? (
          <ReceiptBody p={p} canWrite={canWrite} onUndo={setUndoing} draftSlot={creditNote.button} />
        ) : null}
      </Drawer>
      {p && <AllocateDialog payment={p} open={matching} onClose={() => setMatching(false)} />}
      {creditNote.element /* draft with AI part 2 */}
      {p && undoing && <UndoDialog payment={p} allocation={undoing} onClose={() => setUndoing(null)} />}
    </>
  );
}

function ReceiptBody({ p, canWrite, onUndo, draftSlot }: { p: PaymentDetail; canWrite: boolean; onUndo: (a: Allocation) => void; draftSlot?: React.ReactNode }) {
  const t = useMoneyT();
  const pct = D.isPositive(p.amount) ? Number(D.share(p.allocated_amount, p.amount, 1)) : 0;
  return (
    <div className="flex flex-col gap-5">
      <div className="rounded-card border border-line-soft bg-subtle/60 p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-[12px] font-medium text-ink-4">{t("receipt.amount")}</div>
            <Amount
              amount={p.amount}
              currency={p.currency}
              size="xl"
              base={p.converted_amount && p.converted_currency ? { amount: p.converted_amount, currency: p.converted_currency, rate: p.fx_rate ?? undefined, date: p.fx_rate_date ? formatDate(p.fx_rate_date) : undefined } : undefined}
              baseInline
            />
          </div>
          <StatusPill tone={receiptTone(p.status)}>{t(`receipt.status.${p.status}`)}</StatusPill>
        </div>
        <Meter className="mt-3" pct={pct} tone={pct >= 100 ? "ok" : "info"} label={t("receipt.matchedShare")} />
        <div className="mt-2 flex justify-between text-[12.5px] text-ink-4">
          <span>
            {t("receipt.matched")} <Amount amount={p.allocated_amount} currency={p.currency} className="text-[12.5px]" />
          </span>
          <span>
            {t("receipt.left")} <Amount amount={p.unallocated_amount} currency={p.currency} className="text-[12.5px]" />
          </span>
        </div>
      </div>

      <KeyValueList
        items={[
          { key: "value", label: t("receipt.valueDate"), value: <DateText value={p.value_date} /> },
          { key: "source", label: t("receipt.sourceLabel"), value: t(`receipt.source.${p.source}`) },
          { key: "ref", label: t("receipt.bankReference"), value: p.bank_reference ?? <span className="text-ink-4">{t("common.notStated")}</span>, mono: true },
          { key: "charges", label: t("receipt.bankCharges"), value: <Amount amount={p.bank_charges} currency={p.currency} /> },
          { key: "remitter", label: t("receipt.remitter"), value: p.remitter_text ?? <span className="text-ink-4">{t("common.notStated")}</span>, wide: true },
        ]}
      />

      <OrderAdvance key={p.version} payment={p} />
      <ChargeDisputeSection payment={p} /> {/* #364 */}

      {/* --- #169 realised fx */}
      <RealisedFxSummary by="payment" id={p.id} currency={p.currency} customerId={p.payer_party_id} from={p.value_date} to={p.value_date} />
      {/* --- end #169 */}

      {/* --- #87 forward utilisations */}
      <ForwardUtilisations p={p} />
      {/* --- end #87 */}

      <section aria-labelledby="rcpt-allocs">
        <h3 id="rcpt-allocs" className="eyebrow m-0 mb-2">
          {t("receipt.allocations")}
        </h3>
        {p.allocations.length === 0 && !(p.reversed_allocations ?? []).length ? (
          <p className="m-0 text-[13px] text-ink-4">{t("receipt.noAllocations")}</p>
        ) : (
          <ul className="m-0 flex list-none flex-col divide-y divide-line-soft rounded-card border border-line-soft p-0">
            {p.allocations.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="flex items-center gap-2">
                    <RefChip value={a.invoice_ref ?? a.invoice_id} href={`/payments/invoices/${a.invoice_id}`} />
                    {a.method === "auto" && <AiLabel size="xs">{t("receipt.matchedForYou")}</AiLabel>}
                  </span>
                  <span className="text-[12px] text-ink-4">
                    {t("receipt.settles")} <Amount amount={a.invoice_amount} currency={a.invoice_currency ?? a.currency} className="text-[12px]" />
                    {!D.isZero(a.bank_charges) && (
                      <>
                        {" · "}
                        {t("receipt.chargesShort")} <Amount amount={a.bank_charges} currency={a.invoice_currency ?? a.currency} className="text-[12px]" />
                      </>
                    )}
                    {a.fx_rate && ` · ${t("receipt.atRate", { rate: a.fx_rate })}`}
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  <Amount amount={a.amount} currency={a.currency} className="font-medium" />
                  {canWrite && (
                    <Button size="sm" variant="ghost" onClick={() => onUndo(a)}>
                      {t("receipt.undo")}
                    </Button>
                  )}
                </span>
              </li>
            ))}
            {(p.reversed_allocations ?? []).map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-ink-4">
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="mono text-[12.5px] line-through">{a.invoice_ref}</span>
                  <span className="text-[12px]">{t("receipt.undone", { reason: a.reversal_reason ?? t("common.notStated") })}</span>
                </span>
                <span className="line-through">
                  <Amount amount={a.amount} currency={a.currency} className="text-ink-4" />
                </span>
              </li>
            ))}
          </ul>
        )}
        {draftSlot /* draft with AI part 2 */ && <div className="mt-3">{draftSlot}</div>}
        <p className="m-0 mt-3 text-[12.5px] text-ink-4">
          <Link href={`/payments/realisation/irm?payment=${p.id}`} className="hit-y text-action hover:underline">
            {t("receipt.seeRemittances")}
          </Link>
        </p>
      </section>
    </div>
  );
}

// --- #87 forward utilisations
/** FX-02 cover used against this receipt (hidden when there is none). */
function ForwardUtilisations({ p }: { p: PaymentDetail }) {
  const t = useMoneyT();
  const rows = p.forward_utilisations ?? [];
  if (rows.length === 0) return null;
  return (
    <section aria-labelledby="rcpt-forwards">
      <h3 id="rcpt-forwards" className="eyebrow m-0 mb-2">
        {t("receipt.forwardTitle")}
      </h3>
      <ul className="m-0 flex list-none flex-col divide-y divide-line-soft rounded-card border border-line-soft p-0">
        {rows.map((u, i) => (
          <ForwardUtilisationRow key={`${u.fx_contract_id}-${i}`} u={u} currency={p.currency} />
        ))}
      </ul>
    </section>
  );
}

/** The gain or loss is in the utilisation's `quote` currency (the contract's). */
function ForwardUtilisationRow({ u, currency }: { u: ReceiptForwardUtilisation; currency: string }) {
  const t = useMoneyT();
  const rate = `${currency}/${u.quote} ${formatRate(u.rate)}`;
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
      <span className="flex min-w-0 flex-col gap-0.5">
        <RefChip value={u.ref} href={`/payments/forwards?id=${u.fx_contract_id}`} />
        <span className="text-[12px] text-ink-4">{t("receipt.forwardAtRate", { rate })}</span>
      </span>
      <span className="flex flex-col items-end">
        <Amount amount={u.amount} currency={currency} className="font-medium" />
        <GainLoss amount={u.gain_loss} currency={u.quote} className="text-[12px]" />
      </span>
    </li>
  );
}
// --- end #87

function UndoDialog({ payment, allocation, onClose }: { payment: PaymentDetail; allocation: Allocation; onClose: () => void }) {
  const t = useMoneyT();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const undo = useUndoAllocation();
  const toast = useToast();
  const errorText = useErrorText();
  return (
    <ConfirmDialog
      open
      onClose={onClose}
      tone="danger"
      title={t("receipt.undoTitle", { invoice: allocation.invoice_ref ?? "" })}
      confirmLabel={t("receipt.undoConfirm")}
      busy={undo.isPending}
      onConfirm={async () => {
        setError(null);
        try {
          await undo.mutateAsync({ id: payment.id, allocationId: allocation.id, version: payment.version, reason: reason.trim() || null });
          toast(t("receipt.undoneToast", { invoice: allocation.invoice_ref ?? "" }), { tone: "ok" });
          onClose();
        } catch (e) {
          setError(errorText(e));
        }
      }}
    >
      <p className="m-0 mb-3 text-[13px] text-ink-3">{t("receipt.undoBody")}</p>
      <Textarea label={t("receipt.undoReason")} value={reason} onChange={setReason} maxLength={300} />
      {error && (
        <p role="alert" className="m-0 mt-2 text-[12.5px] text-block-ink">
          {error}
        </p>
      )}
    </ConfirmDialog>
  );
}
