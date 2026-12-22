/**
 * Mock adapter for HS code suggestions, with synthetic answers for frozen shrimp: a species the product doesn't
 * state leads to a question, scampi to a second one, then options from the seven shrimp lines. It keeps the
 * backend's rules (product changed → 409, code not offered → 422, stale version → 412).
 */
import { mockResponse } from "@/lib/api/core/mock";
import { isApiError } from "@/lib/api/core/errors";
import { currentDemo, DEMO_IDENTITIES } from "@/lib/auth/demo";
import type { HsAnswer, HsDecision, HsFact, HsOption, HsOverview, HsReviewApi, HsRun } from "./hs-review";
import { SHRIMP_LINES } from "./hs-review-lines";
import { formatHs, normalizeHs } from "./logic";
import { mockProduct, mockProductsApi } from "./mock";
import { checkVersion, conflict, newId, notFound, nowIso, requirePermission, todayIso, unprocessable } from "./mock-kit";
import type { ClassificationRead, ProductDetail } from "./types";

const KIND = { run: 0x51, decision: 0x52 } as const;
const FACT_FIELDS = ["name", "description", "technical_name", "cas_number", "grade", "customs_description"] as const;

let enabled = true;
/** `fingerprint` is the product's facts at that moment: a different one now means the product changed. */
let runs: { fingerprint: string; read: HsRun }[] = [];
let decisions: { productId: string; fingerprint: string; read: HsDecision }[] = [];

export function resetHsReviewMock(): void {
  enabled = true;
  runs = [];
  decisions = [];
}

/** Off = every call answers 404, as in a deployment without the feature. */
export function setMockHsReview(on: boolean): void {
  enabled = on;
}

function requireProduct(id: string): ProductDetail {
  const p = enabled ? mockProduct(id) : null;
  if (!p) throw notFound(enabled ? "Product" : "Page");
  return p;
}

const statedFacts = (p: ProductDetail) => FACT_FIELDS.flatMap((fact) => (p[fact] ? [{ fact: fact as string, value: String(p[fact]) }] : []));
const fingerprint = (p: ProductDetail) => JSON.stringify(statedFacts(p)).toLowerCase();

const SPECIES = [
  { choice: "Scampi (Macrobrachium)", words: /scampi|macrobrachium/i, codes: ["03061711", "03061719"] },
  { choice: "Vannamei (whiteleg)", words: /vannamei|whiteleg/i, codes: ["03061720"] },
  { choice: "Indian white", words: /indian white|indicus/i, codes: ["03061730"] },
  { choice: "Black tiger", words: /black tiger|monodon/i, codes: ["03061740"] },
  { choice: "Flower", words: /flower|semisulcatus/i, codes: ["03061750"] },
  { choice: "Another species", words: /another species/i, codes: ["03061790"] },
];
const FREEZE_DRIED = "Accelerated freeze-dried";
const FROZEN_ONLY = "Frozen, not freeze-dried";

type Outcome = Pick<HsRun, "state" | "reason" | "message" | "options" | "question">;
const outcome = (o: Partial<Outcome> & Pick<Outcome, "state">): Outcome => ({ reason: null, message: null, options: [], question: null, ...o });

function suggest(facts: HsFact[]): Outcome {
  const text = facts.map((f) => f.value ?? "").join(" ");
  const answered = (fact: string) => facts.find((f) => f.source === "answer" && f.fact === fact);
  const goods = facts.find((f) => /shrimp|prawn|scampi/i.test(f.value ?? ""));
  if (!facts.some((f) => f.source === "product")) {
    return outcome({ state: "unresolved", reason: "no_product_facts", message: "The product states nothing to classify by. Add a description, or choose the code yourself." });
  }
  if (!goods || !/frozen/i.test(text)) {
    return outcome({ state: "unresolved", reason: "no_suitable_line", message: "None of the tariff lines we searched fits this product. Choose the code yourself, or add it on the Classification tab." });
  }
  const option = (code: string, o: Omit<HsOption, "line">): HsOption => ({ line: SHRIMP_LINES.find((l) => l.code === code)!, ...o });
  const species = SPECIES.find((s) => facts.some((f) => s.words.test(f.value ?? "")));
  if (!species) {
    const asked = answered("species");
    if (!asked) return outcome({ state: "question", question: { fact: "species", text: "Which species is the shrimp?", choices: SPECIES.map((s) => s.choice) } });
    const open = ["The species of the shrimp"];
    return outcome({
      state: "options",
      options: [
        option("03061790", { why: "Covers frozen warm-water shrimps and prawns that no other line names.", supporting: [goods.id], opposing: [], unresolved: open, confidence: 0.46 }),
        option("03061720", { why: "Vannamei is the shrimp India exports most, but the product doesn't name it.", supporting: [goods.id], opposing: [], unresolved: open, confidence: 0.38 }),
        option("03061740", { why: "Fits only if the shrimp is black tiger.", supporting: [goods.id], opposing: [], unresolved: open, confidence: 0.21 }),
      ],
    });
  }
  const named = facts.find((f) => species.words.test(f.value ?? ""))!;
  const supporting = [...new Set([goods.id, named.id])];
  if (species.codes.length === 1) {
    const code = species.codes[0];
    return outcome({
      state: "options",
      options: [
        option(code, { why: "The line names this shrimp in frozen form.", supporting, opposing: [], unresolved: [], confidence: 0.94 }),
        ...(code === "03061790" ? [] : [option("03061790", { why: "The line for frozen shrimps no other line names; the species has its own line.", supporting: [goods.id], opposing: [named.id], unresolved: [], confidence: 0.12 })]),
      ],
    });
  }
  const process = answered("process");
  if (!process) return outcome({ state: "question", question: { fact: "process", text: "How was the scampi processed?", choices: [FREEZE_DRIED, FROZEN_ONLY] } });
  const dried = process.value === FREEZE_DRIED;
  const unknown = process.value === null;
  const scampi = (code: string, fits: boolean) =>
    option(code, {
      why: code === "03061711" ? "Scampi that was accelerated freeze-dried." : "Scampi that was frozen but not freeze-dried.",
      supporting: fits && !unknown ? [...supporting, process.id] : supporting,
      opposing: fits || unknown ? [] : [process.id],
      unresolved: unknown ? ["Whether the scampi was freeze-dried"] : [],
      confidence: unknown ? 0.5 : fits ? 0.95 : 0.08,
    });
  return outcome({ state: "options", options: dried ? [scampi("03061711", true), scampi("03061719", false)] : [scampi("03061719", true), scampi("03061711", false)] });
}

async function saved(productId: string, country: string): Promise<ClassificationRead | null> {
  try {
    return await mockProductsApi.classification(productId, country);
  } catch (err) {
    if (isApiError(err, "not_found")) return null;
    throw err;
  }
}

export const mockHsReviewApi: HsReviewApi = {
  async overview(productId, country) {
    if (!enabled || !mockProduct(productId)) return null;
    requirePermission("trade:read");
    const p = requireProduct(productId);
    const classification = await saved(productId, country);
    const mine = decisions.filter((d) => d.productId === productId && d.read.country === country);
    const run = runs.find((r) => r.read.product_id === productId && r.read.country === country);
    const last = mine.find((d) => d.read.code);
    const current = !!last && classification?.export_tariff?.code === last.read.code;
    const overview: HsOverview = {
      country,
      classification,
      latest_run: run?.read ?? null,
      decisions: mine.slice(0, 50).map((d) => d.read),
      review_reasons: current && last.fingerprint !== fingerprint(p) ? ["facts_changed"] : [],
    };
    return mockResponse(overview);
  },

  async run(productId, body) {
    const p = requireProduct(productId);
    requirePermission("trade:write");
    const facts: HsFact[] = [
      ...statedFacts(p).map((f) => ({ ...f, source: "product" as const })),
      ...(body.answers ?? []).map((a: HsAnswer) => ({ fact: a.fact, value: a.value, source: "answer" as const })),
    ].map((f, i) => ({ id: `f${i + 1}`, ...f }));
    const on = body.on ?? todayIso();
    const result = SHRIMP_LINES.every((l) => l.valid_from > on)
      ? outcome({ state: "unresolved", reason: "country_not_loaded", message: "We hold no Indian tariff lines in force on this date. Choose another date, or add the code by hand." })
      : suggest(facts);
    const run: HsRun = { id: newId(KIND.run), product_id: productId, country: body.country, classified_on: on, facts, created_at: nowIso(), ...result };
    runs = [{ fingerprint: fingerprint(p), read: run }, ...runs];
    return mockResponse(run);
  },

  async decide(productId, body, version) {
    const p = requireProduct(productId);
    requirePermission("trade:write");
    const on = body.on ?? todayIso();
    const asked = body.run_id ? runs.find((r) => r.read.id === body.run_id && r.read.product_id === productId) : null;
    const run = asked?.read;
    if (body.run_id && !run) throw notFound("Suggestion");
    if (run && run.classified_on !== on) throw unprocessable("hs_run_date_mismatch", `This suggestion is for ${run.classified_on}. Decide it for the same date, or ask again.`);
    if (asked && asked.fingerprint !== fingerprint(p)) throw conflict("hs_run_stale", "The product changed after this suggestion was made. Ask for a new suggestion.");
    const before = await saved(productId, body.country);
    const code = body.code ? normalizeHs(body.code) : null;
    const line = SHRIMP_LINES.find((l) => l.code === code) ?? null;
    let classification = before;
    if (code) {
      if (!/^\d{8}$/.test(code)) throw unprocessable("hs_code_not_full", `${formatHs(code)} isn't a full ITC-HS export code: it needs 8 digits.`, { field: "code" });
      if (body.outcome === "approved" && !run?.options.some((o) => o.line.code === code)) {
        throw unprocessable("hs_code_not_offered", `${formatHs(code)} isn't one of the suggested codes. To use another code, correct the suggestion.`, { field: "code" });
      }
      // The demo holds one subheading in full; codes elsewhere are taken as they are.
      if (!line && code.startsWith("030617")) throw unprocessable("hs_code_not_in_force", `${formatHs(code)} isn't a tariff line of IN in force on ${on}.`, { field: "code" });
      if (before) checkVersion(before.version, version);
      classification = await mockProductsApi.saveClassification(productId, body.country, { export_code: code, import_code: before?.import_tariff?.code ?? null, notes: before?.notes ?? null }, version);
    }
    const decision: HsDecision = {
      id: newId(KIND.decision),
      run_id: body.run_id ?? null,
      country: body.country,
      classified_on: on,
      outcome: body.outcome,
      code,
      formatted: code ? formatHs(code) : null,
      previous_code: before?.export_tariff?.code ?? null,
      reason: body.reason ?? null,
      description: code ? (line?.description ?? classification?.export_tariff?.tariff_line?.description ?? null) : null,
      edition: line?.edition ?? null,
      decided_by: (currentDemo()?.identity ?? DEMO_IDENTITIES.demo_owner).userId,
      decided_at: nowIso(),
    };
    decisions = [{ productId, fingerprint: fingerprint(p), read: decision }, ...decisions];
    return mockResponse({ decision, classification });
  },
};
