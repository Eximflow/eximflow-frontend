"use client";

/**
 * Tax treatment and e-invoice reference on invoices (BM-132): the treatments that apply to one invoice, choosing one,
 * recording the reference the tenant got from its own e-invoicing provider, and reading the "can't issue yet" problems
 * from a refused finalise. The mock half (below the hooks) keeps the same typed shapes so both modes behave alike.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { callOp, opKey } from "@/lib/api/core/ops";
import { etagFor } from "@/lib/api/core/etag";
import { ApiError } from "@/lib/api/core/errors";
import { mockError } from "@/lib/api/core/mock";
import type { Schema } from "@/lib/api/core/typed";
import { useMoneyMutation } from "@/lib/api/payments/query";
import type { InvoiceDetail } from "./api";

export type InvoiceTaxTreatments = Schema<"InvoiceTaxTreatments">;
export type TaxTreatmentOption = Schema<"TaxTreatmentOption">;
export type TaxEffect = Schema<"TaxEffect">;
export type EInvoiceRecord = Schema<"EInvoiceRecord">;

const p = (invoice_id: string) => ({ path: { invoice_id } });

export const taxKeys = {
  treatments: (id: string) => opKey("list_invoice_tax_treatments", p(id)),
};

/** The treatments that could apply to this invoice, the default and why the others don't. */
export function useInvoiceTaxTreatments(id: string | null | undefined, opts: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: taxKeys.treatments(id ?? ""),
    queryFn: () => callOp("list_invoice_tax_treatments", p(id as string)),
    enabled: !!id && (opts.enabled ?? true),
  });
}

/** Pick the treatment of a draft (If-Match); the invoice and the preview refresh from the answer. */
export function useSetTaxTreatment() {
  const qc = useQueryClient();
  return useMoneyMutation<{ id: string; version: number; code: string | null }, InvoiceDetail>({
    mutationFn: ({ id, version, code }) => callOp("update_invoice", { path: { invoice_id: id }, body: { tax_treatment_code: code }, ifMatch: etagFor(version) }) as Promise<InvoiceDetail>,
    affects: ["invoice"],
    onSuccess: (_q, inv) => {
      qc.setQueryData(opKey("get_invoice", p(inv.id)), inv);
    },
  });
}

/** Record the e-invoice reference the tenant's provider issued (draft or open invoices). */
export function usePutEInvoice() {
  const qc = useQueryClient();
  return useMoneyMutation<{ id: string; version: number; body: EInvoiceRecord }, InvoiceDetail>({
    mutationFn: ({ id, version, body }) => callOp("put_invoice_e_invoice", { path: { invoice_id: id }, body, ifMatch: etagFor(version) }) as Promise<InvoiceDetail>,
    affects: ["invoice"],
    onSuccess: (_q, inv) => {
      qc.setQueryData(opKey("get_invoice", p(inv.id)), inv);
    },
  });
}

/** The proforma invoice of a sales order, when one has been created (the proforma screen shows its treatment). */
export function useProformaInvoiceId(customerId: string | null | undefined, salesOrderId: string | null | undefined) {
  return useQuery({
    queryKey: [...opKey("list_invoices", { query: { customer_id: customerId } }), "proforma", salesOrderId],
    queryFn: async () => {
      const page = (await callOp("list_invoices", { query: { customer_id: customerId, limit: 100 } })) as { items?: { id: string; kind: string; sales_order_id?: string | null; status: string }[] };
      const hit = (page.items ?? []).find((i) => i.kind === "proforma" && i.sales_order_id === salesOrderId && i.status !== "cancelled");
      return hit?.id ?? null;
    },
    enabled: !!customerId && !!salesOrderId,
  });
}

// ---------------------------------------------------------------- finalise problems

export type FinalizeProblemKind = "treatment_missing" | "registration_missing" | "registration_expired" | "buyer_id_missing" | "buyer_id_invalid" | "e_invoice_reference_missing";

/** One unmet requirement of `invoice_tax_requirements_unmet` (`details.problems[]`): the kind plus its own keys. */
export interface FinalizeProblem {
  kind: FinalizeProblemKind;
  registration?: string | null;
  valid_to?: string | null;
  buyer_id?: string | null;
  value?: string | null;
  scheme?: string | null;
  label?: string | null;
  fact_status?: string | null;
  verify?: string | null;
}

const KINDS: ReadonlySet<string> = new Set<FinalizeProblemKind>(["treatment_missing", "registration_missing", "registration_expired", "buyer_id_missing", "buyer_id_invalid", "e_invoice_reference_missing"]);

/** The problems of a refused finalise, or null when the error is something else. */
export function finalizeProblems(err: unknown): FinalizeProblem[] | null {
  if (!(err instanceof ApiError) || err.code !== "invoice_tax_requirements_unmet") return null;
  const list = err.problem.details?.problems;
  if (!Array.isArray(list)) return null;
  const out = list.filter((x): x is FinalizeProblem => !!x && typeof x === "object" && KINDS.has((x as { kind?: string }).kind ?? ""));
  return out.length ? out : null;
}

// ---------------------------------------------------------------- mock

/** The demo seller's LUT is live through the current Indian financial year (ends 31 March), like a real
 * exporter's; `setMockLutValidTo` lets a test expire it (registration_expired when it ended before today). */
function financialYearEnd(): string {
  const now = new Date();
  const y = now.getUTCMonth() < 3 ? now.getUTCFullYear() : now.getUTCFullYear() + 1;
  return `${y}-03-31`;
}
let mockLutValidTo: string | null = null;
/** Test hook: the date the mock seller's LUT ends (null = end of the current financial year). */
export function setMockLutValidTo(validTo: string | null): void {
  mockLutValidTo = validTo;
}
const MOCK_IRN = /^[0-9a-f]{64}$/i;

const MOCK_OPTIONS: TaxTreatmentOption[] = [
  {
    code: "export_lut",
    name: "Export under LUT, without payment of IGST",
    effect: "zero_rated",
    legal_basis: "Section 16(3)(a), IGST Act",
    legend: "SUPPLY MEANT FOR EXPORT UNDER LETTER OF UNDERTAKING WITHOUT PAYMENT OF IGST",
    required_registrations: ["LUT"],
    buyer_ids: [],
    e_invoice: "IRN",
    evidence: { any_of: [["BL"], ["AWB"]], documents: ["CUSTOMS_DEC"], due: "P3M", end_of_month: false, day_of_month: null, day_count: "calendar", rule: null },
    status: "verified",
    verify: null,
    applicable: true,
    why_not: null,
  },
  {
    code: "export_igst",
    name: "Export with IGST paid",
    effect: "taxed",
    legal_basis: "Section 16(3)(b), IGST Act",
    legend: "SUPPLY MEANT FOR EXPORT ON PAYMENT OF IGST",
    required_registrations: [],
    buyer_ids: [],
    e_invoice: "IRN",
    evidence: { any_of: [], documents: ["CUSTOMS_DEC", "PAYMENT_ADVICE"], due: "P3M", end_of_month: true, day_of_month: null, day_count: "calendar", rule: null },
    status: "to_verify",
    verify: "Refund timelines changed recently; confirm with your tax adviser.",
    applicable: true,
    why_not: null,
  },
  {
    code: "domestic_b2b",
    name: "Domestic supply to a registered buyer",
    effect: "taxed",
    legal_basis: "Section 9, CGST Act",
    legend: null,
    required_registrations: [],
    buyer_ids: ["GSTIN"],
    e_invoice: "IRN",
    evidence: null,
    status: "verified",
    verify: null,
    applicable: false,
    why_not: "destination",
  },
  {
    code: "reverse_charge_b2b",
    name: "Reverse charge, buyer accounts for the tax",
    effect: "reverse_charge",
    legal_basis: "Article 196, VAT Directive",
    legend: "REVERSE CHARGE: THE RECIPIENT ACCOUNTS FOR THE TAX",
    required_registrations: [],
    buyer_ids: ["VAT"],
    e_invoice: null,
    evidence: null,
    status: "verified",
    verify: null,
    applicable: false,
    why_not: "buyer_registration",
  },
];

const mockState = new Map<string, { code?: string | null; e?: { scheme: string; reference: string; qr: string | null; at: string } }>();

/** Forget stored treatments and references (tests). */
export function resetTaxMock(): void {
  mockState.clear();
  mockLutValidTo = null;
}

/** Show the stored treatment and e-invoice reference on an invoice read (mock mode). */
export function overlayTax<T extends InvoiceDetail>(d: T): T {
  const s = mockState.get(d.id);
  if (!s) return d;
  const opt = s.code ? MOCK_OPTIONS.find((o) => o.code === s.code) : undefined;
  return {
    ...d,
    ...(s.code !== undefined ? { tax_treatment_code: s.code } : {}),
    ...(opt && d.status !== "draft" ? { tax_treatment: { code: opt.code, name: opt.name, effect: opt.effect, legal_basis: opt.legal_basis, legend: opt.legend, legend_verbatim: false, sources: [], status: opt.status } } : {}),
    ...(s.e ? { e_invoice_scheme: s.e.scheme, e_invoice_reference: s.e.reference, e_invoice_qr: s.e.qr, e_invoice_recorded_at: s.e.at } : {}),
  };
}

export function mockTaxTreatments(): InvoiceTaxTreatments {
  return { seller_pack: "IN", destination: "abroad", buyer_registered: false, pack_states_treatments: true, treatment_required: true, default_code: "export_lut", options: MOCK_OPTIONS.map((o) => ({ ...o })) };
}

/** Remember the picked treatment (mock mode); an unknown or not-applicable code is refused like the API does. */
export function mockSetTaxCode(id: string, code: string | null | undefined): void {
  if (code === undefined) return;
  if (code !== null) {
    const opt = MOCK_OPTIONS.find((o) => o.code === code);
    if (!opt || !opt.applicable) throw mockError(422, `${code} isn't a tax treatment of the seller's country pack for this invoice's date and direction. Pick one of the treatments listed for the invoice.`, { code: "tax_treatment_unknown" }, "Unprocessable");
  }
  mockState.set(id, { ...mockState.get(id), code });
}

export function mockPutEInvoice(inv: InvoiceDetail, body: EInvoiceRecord): InvoiceDetail {
  if (inv.status === "cancelled" || (inv.status !== "draft" && inv.status !== "open" && inv.status !== "partially_paid")) {
    throw mockError(409, "An e-invoice reference can be recorded only on a draft or an open invoice.", { code: "e_invoice_locked" }, "Conflict");
  }
  const scheme = body.scheme.trim();
  if (!MOCK_OPTIONS.some((o) => o.e_invoice === scheme)) throw mockError(422, `${scheme} isn't an e-invoice scheme of the seller's country pack.`, { code: "e_invoice_scheme_unknown" }, "Unprocessable");
  if (!MOCK_IRN.test(body.reference.trim())) throw mockError(422, `That doesn't look like a ${scheme} reference. Copy it exactly as the portal or your provider issued it.`, { code: "e_invoice_reference_invalid" }, "Unprocessable");
  mockState.set(inv.id, { ...mockState.get(inv.id), e: { scheme, reference: body.reference.trim(), qr: body.qr?.trim() || null, at: new Date().toISOString() } });
  return overlayTax(inv);
}

/** Refuse issuing a commercial draft whose treatment isn't ready (mock mode); a proforma is never refused. The e-invoice reference never refuses an issue (it gates sending). */
export function mockFinalizeCheck(inv: InvoiceDetail): void {
  if (inv.status !== "draft" || inv.kind !== "commercial") return;
  const s = mockState.get(inv.id);
  const code = s?.code === undefined ? "export_lut" : s.code;
  const opt = MOCK_OPTIONS.find((o) => o.code === code);
  const problems: FinalizeProblem[] = [];
  if (!opt) problems.push({ kind: "treatment_missing" });
  else {
    const fact = { fact_status: opt.status, verify: opt.verify };
    // e2e sets window.__efMockLutValidTo (addInitScript) to run the expired-LUT path in the browser.
    const lutEnds = mockLutValidTo ?? (globalThis as { __efMockLutValidTo?: string }).__efMockLutValidTo ?? financialYearEnd();
    const today = new Date().toISOString().slice(0, 10);
    if (opt.required_registrations.includes("LUT") && lutEnds < today) problems.push({ kind: "registration_expired", registration: "LUT", valid_to: lutEnds, ...fact });
  }
  if (!problems.length) return;
  throw mockError(422, "This invoice can't be issued under its tax treatment yet. Fix each problem listed (the treatment, a registration or the buyer's tax id) and issue it again.", { code: "invoice_tax_requirements_unmet", problems }, "Unprocessable");
}
