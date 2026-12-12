"use client";

/**
 * "Draft with AI" (plan §6.3): `POST /ai/drafts {kind, subject}` returns a filled form payload and saves nothing.
 * The person reviews field by field; accepted values go into the same form people use.
 *
 *   const draft = useAiDraft("quotation");
 *   draft.mutate({ subject: { type: "requirement", id }, current: form.values });
 *
 * Mock mode: per-kind fixtures (synthetic, evidence-linked). Module agents add theirs with `registerDraftFixture`.
 */
import { useMutation } from "@tanstack/react-query";
import { ApiError, getApiMode, mockResponse } from "@/lib/api/core";
import type { Evidence } from "@/lib/api/core/types";

export interface DraftField {
  /** Form field path ("buyer_id", "lines.0.quantity"). */
  path: string;
  /** Label to show in the review ("Buyer"). */
  label: string;
  /** Suggested value as the form stores it (string for text/decimal fields, id for pickers). */
  value: string;
  /** Human-readable value when `value` is an id ("Demo Rheinfeld Chemie"). */
  display?: string;
  confidence: number;
  evidence: Evidence[];
  /** One or two sentences: why this value. */
  reasoning?: string;
  /** An amount read from the source (credit note, price list): shown highlighted, never pre-ticked, check it before saving. */
  from_source?: boolean;
  /** The record this value comes from (a credit note amount: the invoice it is outstanding on). */
  record?: { type: string; id: string };
}

export interface AiDraft {
  draft_id: string;
  kind: string;
  fields: DraftField[];
  /** Things the AI could not find (shown as "Not stated"). */
  missing: { path: string; label: string; reason?: string }[];
  run: { id: string; model: string; prompt_version: string };
}

export interface DraftRequest {
  subject?: { type: string; id: string };
  /** Current form values, so the draft fills only what's empty or wrong. */
  current?: Record<string, unknown>;
  /** Free-text instruction ("Use last order's prices"). */
  instruction?: string;
}

type Fixture = (req: DraftRequest) => Omit<AiDraft, "draft_id" | "kind" | "run">;

const fixtures = new Map<string, Fixture>();

/** Mock adapter: register the draft a form kind returns in mock mode. */
export function registerDraftFixture(kind: string, fixture: Fixture): void {
  fixtures.set(kind, fixture);
}

const ev = (source_label: string, quote: string, page = 1, bbox?: [number, number, number, number], document_id = "doc_rfq_rheinfeld"): Evidence => ({ document_id, page, bbox, quote, source_label });

registerDraftFixture("quotation", () => ({
  fields: [
    { path: "buyer_id", label: "Buyer", value: "pty_rheinfeld", display: "Demo Rheinfeld Chemie GmbH", confidence: 0.98, evidence: [ev("RFQ email, 28 Nov", "Demo Rheinfeld Chemie GmbH, Mannheim")], reasoning: "The enquiry came from rheinfeld.example, which belongs to this customer." },
    { path: "incoterm", label: "Incoterm", value: "CIF", display: "CIF — Cost, Insurance and Freight", confidence: 0.94, evidence: [ev("RFQ email, 28 Nov", "please quote CIF Hamburg", 1, [0.12, 0.41, 0.58, 0.45])], reasoning: "The buyer asked for CIF Hamburg in the second paragraph." },
    { path: "pod", label: "Port of discharge", value: "DEHAM", display: "Hamburg (DEHAM)", confidence: 0.96, evidence: [ev("RFQ email, 28 Nov", "CIF Hamburg", 1, [0.42, 0.41, 0.58, 0.45])] },
    { path: "quantity", label: "Quantity", value: "18.4", display: "18.400 MT", confidence: 0.91, evidence: [ev("RFQ email, 28 Nov", "1 × 20' FCL, approx. 18.4 MT net", 1, [0.12, 0.47, 0.7, 0.51])] },
    { path: "currency", label: "Currency", value: "EUR", display: "EUR", confidence: 0.82, evidence: [ev("Last order SO-26-0098", "Invoice currency EUR", 1, undefined, "doc_so_0098")], reasoning: "Not stated in the enquiry; the last two orders from this buyer were in EUR. Check this." },
    { path: "valid_until", label: "Valid until", value: "2026-12-16", display: "16 Dec 2026", confidence: 0.88, evidence: [ev("Workspace default", "Quotations valid 14 days")] },
  ],
  missing: [{ path: "payment_term_id", label: "Payment terms" }],
}));

registerDraftFixture("party", () => ({
  fields: [
    { path: "legal_name", label: "Legal name", value: "Demo Harbor Imports Inc.", confidence: 0.99, evidence: [ev("Email signature, 30 Nov", "Demo Harbor Imports Inc. · Long Beach, CA", 1, undefined, "msg_harbor")] },
    { path: "country", label: "Country", value: "US", display: "United States", confidence: 0.97, evidence: [ev("Email signature, 30 Nov", "Long Beach, CA 90802", 1, undefined, "msg_harbor")] },
    { path: "tax_id", label: "Tax ID (EIN)", value: "84-2219031", confidence: 0.86, evidence: [ev("Purchase order PDF", "EIN 84-2219031", 1, [0.08, 0.12, 0.34, 0.15], "doc_po_harbor")] },
    { path: "email", label: "Email", value: "dana@demo-harbor.example", confidence: 0.99, evidence: [ev("Email header", "From: Dana Whitfield <dana@demo-harbor.example>", 1, undefined, "msg_harbor")] },
  ],
  missing: [{ path: "payment_terms", label: "Payment terms" }],
}));

registerDraftFixture("shipment", () => ({
  fields: [
    { path: "pol", label: "Port of loading", value: "INNSA", display: "Nhava Sheva (INNSA)", confidence: 0.97, evidence: [ev("Booking confirmation", "POL: NHAVA SHEVA", 1, [0.1, 0.22, 0.4, 0.25], "doc_booking")] },
    { path: "pod", label: "Port of discharge", value: "AEJEA", display: "Jebel Ali (AEJEA)", confidence: 0.97, evidence: [ev("Booking confirmation", "POD: JEBEL ALI", 1, [0.1, 0.26, 0.4, 0.29], "doc_booking")] },
    { path: "container_type", label: "Container type", value: "45G1", display: "40 ft high cube", confidence: 0.9, evidence: [ev("Booking confirmation", "1 × 40'HC", 1, [0.1, 0.31, 0.3, 0.34], "doc_booking")] },
    { path: "cutoff", label: "Cut-off", value: new Date(Date.now() + 30 * 3600_000).toISOString(), display: "in 30 h", confidence: 0.79, evidence: [ev("Booking confirmation", "CY cut-off 04 Dec 14:00", 1, [0.5, 0.31, 0.8, 0.34], "doc_booking")], reasoning: "Read from a low-resolution scan. Check this." },
  ],
  missing: [],
}));

function genericFixture(req: DraftRequest): ReturnType<Fixture> {
  const keys = Object.keys(req.current ?? {}).filter((k) => !req.current?.[k]);
  return {
    fields: keys.slice(0, 4).map((k) => ({ path: k, label: k.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()), value: `Suggested ${k.replace(/_/g, " ")}`, confidence: 0.8, evidence: [ev("Related records", "Based on similar records")] })),
    missing: [],
  };
}

async function mockDraft(kind: string, req: DraftRequest): Promise<AiDraft> {
  const f = fixtures.get(kind) ?? genericFixture;
  const body = f(req);
  // Fill only what's empty or different from the form.
  const current = req.current ?? {};
  const fields = body.fields.filter((x) => current[x.path] === undefined || current[x.path] === "" || current[x.path] === null || String(current[x.path]) !== x.value);
  return mockResponse({ draft_id: `drf_${Date.now().toString(36)}`, kind, fields, missing: body.missing, run: { id: `run_${Math.random().toString(36).slice(2, 8)}`, model: "eximflow-drafts", prompt_version: `${kind}@3` } }, 900);
}

/** POST /ai/drafts. Saves nothing; the caller applies accepted fields to its form. */
export async function createAiDraft(kind: string, req: DraftRequest): Promise<AiDraft> {
  if (getApiMode() === "mock") return mockDraft(kind, req);
  // The real kinds (quotation, party, contact) use `useFormDraft`; every other kind has no backend draft yet.
  throw draftKindUnavailable();
}

/** The client-side refusal for fixture-only kinds in http mode: no request is made. */
export function draftKindUnavailable(): ApiError {
  return new ApiError({ title: "Not available", status: 501, detail: "Drafting this form with AI isn't available yet.", details: { code: "draft_kind_unavailable" } });
}

/** Draft a form of `formKind` ("quotation", "party", "shipment", …). */
export function useAiDraft(formKind: string) {
  return useMutation({ mutationKey: ["ai", "drafts", formKind], mutationFn: (req: DraftRequest = {}) => createAiDraft(formKind, req) });
}
