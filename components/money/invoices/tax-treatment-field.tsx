"use client";

// Tax treatment of an invoice or proforma: pick one of the treatments that apply, see the legend that will print and
// the evidence it needs, and record the e-invoice reference the tenant's provider issued.
import { useState } from "react";
import { Button, Pill, Select, Tooltip, useToast } from "@/components/ui";
import { useInvoice, useInvoiceTaxTreatments, useProformaInvoiceId, useSetTaxTreatment, type InvoiceDetail, type TaxEffect, type TaxTreatmentOption } from "@/lib/api/invoices";
import type { Tone } from "@/lib/api/core/types";
import { useErrorText } from "@/lib/i18n/errors";
import { useMoneyT } from "../shared";
import { EInvoiceDialog } from "./e-invoice-dialog";

const EFFECT_TONE: Record<TaxEffect, Tone> = { zero_rated: "ok", exempt: "info", reverse_charge: "info", taxed: "neutral" };

export function TaxTreatmentField({ invoice, canWrite, onEditEInvoice, eInvoiceOpen, onEInvoiceClose, id = "tax-treatment" }: { invoice: InvoiceDetail; canWrite: boolean; onEditEInvoice?: () => void; eInvoiceOpen?: boolean; onEInvoiceClose?: () => void; id?: string }) {
  const t = useMoneyT();
  const toast = useToast();
  const errorText = useErrorText();
  const q = useInvoiceTaxTreatments(invoice.id);
  const set = useSetTaxTreatment();
  const [ownOpen, setOwnOpen] = useState(false);
  const open = eInvoiceOpen ?? ownOpen;
  const close = onEInvoiceClose ?? (() => setOwnOpen(false));
  const draft = invoice.status === "draft";
  const editable = canWrite && draft;
  const eInvoiceEditable = canWrite && invoice.kind === "commercial" && (draft || invoice.status === "open" || ((invoice.status === "partially_paid" || invoice.status === "paid") && !invoice.e_invoice_reference));

  if (q.isLoading) return <section aria-busy="true" aria-label={t("taxTreatment.loading")} className="h-24 animate-pulse rounded-card border border-line-soft bg-panel" />;
  if (q.error || !q.data)
    return (
      <section className="flex items-center justify-between gap-3 rounded-card border border-line-soft bg-panel p-4">
        <p className="m-0 text-[13px] text-ink-3">{t("taxTreatment.loadError")}</p>
        <Button variant="secondary" size="sm" onClick={() => void q.refetch()}>
          {t("taxTreatment.retry")}
        </Button>
      </section>
    );

  const data = q.data;
  const selectedCode = invoice.tax_treatment_code ?? data.default_code ?? "";
  const selected = data.options.find((o) => o.code === selectedCode) ?? null;
  const schemes = [...new Set([...data.options.map((o) => o.e_invoice).filter((s): s is string => !!s), ...(invoice.e_invoice_scheme ? [invoice.e_invoice_scheme] : [])])];
  const effectLabel = (e: TaxEffect) => t(`taxTreatment.effect.${e}`);

  async function pick(code: string) {
    try {
      await set.mutateAsync({ id: invoice.id, version: invoice.version, code });
    } catch (e) {
      toast(errorText(e), { tone: "block" });
    }
  }

  return (
    <section aria-labelledby={`${id}-h`} className="flex flex-col gap-3 rounded-card border border-line-soft bg-panel p-4">
      <h3 id={`${id}-h`} className="eyebrow m-0">
        {t("taxTreatment.title")}
      </h3>
      {!data.pack_states_treatments ? (
        <p className="m-0 text-[13px] text-ink-4">{t("taxTreatment.noPack")}</p>
      ) : (
        <>
          <Select
            id={id}
            label={t("taxTreatment.label")}
            value={selectedCode}
            onChange={(v) => void pick(v)}
            disabled={!editable || set.isPending}
            placeholder={t("taxTreatment.choose")}
            options={data.options.map((o) => ({
              value: o.code,
              label: o.name,
              hint: effectLabel(o.effect),
              disabled: !o.applicable,
              description: !o.applicable && o.why_not ? t(`taxTreatment.whyNot.${o.why_not}`) : undefined,
            }))}
          />
          {!draft && <p className="m-0 text-[12px] text-ink-4">{t("taxTreatment.locked")}</p>}
          {draft && !canWrite && <p className="m-0 text-[12px] text-ink-4">{t("taxTreatment.readOnly")}</p>}
          {selected && <Details option={selected} />}
        </>
      )}
      {invoice.kind === "commercial" && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-soft pt-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="text-[12.5px] font-medium text-ink-2">{t("taxTreatment.eInvoice.label")}</span>
            <span className="text-[13px] text-ink-3">
              {invoice.e_invoice_reference ? (
                <>
                  {invoice.e_invoice_scheme} · <span className="mono break-all">{invoice.e_invoice_reference}</span>
                </>
              ) : (
                t("taxTreatment.eInvoice.none")
              )}
            </span>
          </div>
          {eInvoiceEditable && (
            <Button variant="secondary" size="sm" onClick={onEditEInvoice ?? (() => setOwnOpen(true))}>
              {invoice.e_invoice_reference ? t("taxTreatment.eInvoice.change") : t("taxTreatment.eInvoice.add")}
            </Button>
          )}
        </div>
      )}
      {open && <EInvoiceDialog invoice={invoice} schemes={schemes} open onClose={close} />}
    </section>
  );
}

function Details({ option }: { option: TaxTreatmentOption }) {
  const t = useMoneyT();
  const needs = [...option.required_registrations, ...option.buyer_ids.map((b) => t("taxTreatment.buyerId", { id: b })), ...(option.e_invoice ? [option.e_invoice] : [])];
  const proof = evidenceText(t, option.evidence);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <Pill tone={EFFECT_TONE[option.effect]}>{t(`taxTreatment.effect.${option.effect}`)}</Pill>
        {option.status === "to_verify" && (
          <Tooltip content={option.verify ?? t("taxTreatment.toVerifyHint")}>
            <span tabIndex={0} className="inline-flex">
              <Pill tone="warn">{t("taxTreatment.toVerify")}</Pill>
            </span>
          </Tooltip>
        )}
        <span className="text-[12px] text-ink-4">{option.legal_basis}</span>
      </div>
      {option.legend && (
        <p className="m-0 text-[13px] text-ink-2">
          <span className="text-ink-4">{t("taxTreatment.legend")} </span>“{option.legend}”
        </p>
      )}
      {(needs.length > 0 || proof) && (
        <p className="m-0 text-[12.5px] text-ink-3">
          {needs.length > 0 && t("taxTreatment.needs", { items: needs.join(" · ") })}
          {needs.length > 0 && proof && " · "}
          {proof && t("taxTreatment.proof", { proof })}
        </p>
      )}
    </div>
  );
}

/** The same field on the proforma screen: found through the order's proforma invoice (nothing shows until one exists). */
export function ProformaTaxTreatment({ customerId, salesOrderId, canWrite }: { customerId: string; salesOrderId: string; canWrite: boolean }) {
  const idq = useProformaInvoiceId(customerId, salesOrderId);
  const inv = useInvoice(idq.data ?? null);
  if (!inv.data) return null;
  return <TaxTreatmentField invoice={inv.data} canWrite={canWrite} id="proforma-tax-treatment" />;
}

type MoneyT = ReturnType<typeof useMoneyT>;
const DOC_CODES = ["CI", "CUSTOMS_DEC", "BL", "SWB", "AWB", "CMR", "COO", "COO_PREF", "FREIGHT_INV", "PAYMENT_ADVICE"] as const;

/** A document code (CUSTOMS_DEC, BL…) in words; a code the catalogue doesn't know shows as it is. */
function docLabel(t: MoneyT, code: string): string {
  const c = code.toUpperCase() as (typeof DOC_CODES)[number];
  return DOC_CODES.includes(c) ? t(`taxTreatment.doc.${c}`) : code;
}

/** An ISO 8601 period ("P3M", "P10D", "P2W", "P1Y") in words; anything else comes back as written. */
function periodText(t: MoneyT, iso: string, working: boolean): string {
  const m = /^P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?$/.exec(iso);
  if (!m) return iso;
  const [, y, mo, w, d] = m;
  const parts: string[] = [];
  if (y) parts.push(t("taxTreatment.period.year", { count: Number(y) }));
  if (mo) parts.push(t("taxTreatment.period.month", { count: Number(mo) }));
  if (w) parts.push(t("taxTreatment.period.week", { count: Number(w) }));
  if (d) parts.push(t(working ? "taxTreatment.period.workingDay" : "taxTreatment.period.day", { count: Number(d) }));
  return parts.length ? parts.join(" ") : iso;
}

/** "Customs declaration, Payment advice, one of Bill of lading / Air waybill, within 3 months". */
export function evidenceText(t: MoneyT, ev: TaxTreatmentOption["evidence"]): string {
  if (!ev) return "";
  const parts = ev.documents.map((c) => docLabel(t, c));
  const choices = ev.any_of.filter((set) => set.length > 0);
  if (choices.length) parts.push(t("taxTreatment.anyOf", { sets: choices.map((set) => set.map((c) => docLabel(t, c)).join(" + ")).join(" / ") }));
  const out = [parts.join(", ")];
  if (ev.due) out.push(t("taxTreatment.within", { period: periodText(t, ev.due, ev.day_count === "working") }));
  if (ev.end_of_month) out.push(t("taxTreatment.endOfMonth"));
  else if (ev.day_of_month) out.push(t("taxTreatment.dayOfMonth", { day: ev.day_of_month }));
  return out.filter(Boolean).join(", ");
}
