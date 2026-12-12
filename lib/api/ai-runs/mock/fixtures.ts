/**
 * Synthetic AI runs: one behind every AI-proposed approval, desk turns that used a model, document reading,
 * intake, tracking, Purser, shadow-mode runs, and runs that needed review, were deferred or failed.
 * Calls and costs are invented but shaped like `AIRunDetailRead` / `LLMCallSummaryRead`. The seeds still describe
 * steps, tools and evidence: they set the run's timing but are not part of the API, so they are not returned.
 */
import { HOUR, MIN } from "@/lib/api/core/mock";
import type { AutomationKey, DeskKey } from "@/lib/api/autonomy/catalogue";
import { AUTOMATION_NAMES, DESK_NAMES } from "@/lib/api/autonomy/labels";
import { fixtureId } from "@/lib/api/autonomy/mock/actor";
import { approvalFixtures, SHIPMENT_IDS } from "@/lib/api/approvals/mock/fixtures";
import { caseFixtures, turnFixtures } from "@/lib/api/desks/mock/fixtures";
import type { AiRunDetail, AiRunStatus, LlmCall, ModelTier, RunJob, RunOutcome, RunSubject } from "../types";

type StepKind = "read" | "check" | "decide" | "tool" | "propose" | "write" | "wait";
type StepStatus = "ok" | "warning" | "failed" | "skipped";
type Evidence = { source_label: string; page?: number; quote?: string };

const MODELS: Record<ModelTier, [string, string]> = {
  decide: ["claude-haiku-5-5", "anthropic"],
  fast: ["claude-sonnet-5-5", "anthropic"],
  frontier: ["claude-opus-5-5", "anthropic"],
};
const PRICE_PER_MTOK: Record<ModelTier, [number, number]> = { decide: [1, 5], fast: [3, 15], frontier: [5, 25] };

export function jobLabel(job: RunJob): string {
  return job.endsWith("_desk") ? DESK_NAMES[job.slice(0, -5) as DeskKey] : AUTOMATION_NAMES[job as AutomationKey];
}

let callSeq = 0;

function cost(tier: ModelTier, input: number, cached: number, output: number): string {
  const [pin, pout] = PRICE_PER_MTOK[tier];
  // Integer micro-dollars so the fixture stays exact: tokens × $/Mtok = µ$.
  const micro = (input - cached) * pin + cached * pin * 0.1 + output * pout;
  return (Math.round(micro) / 1_000_000).toFixed(6);
}

interface RunSeed {
  id: string;
  job: RunJob;
  desk: DeskKey | null;
  summary: string;
  createdAgo: number;
  tier?: ModelTier;
  status?: AiRunStatus;
  outcome: RunOutcome;
  mode?: "on" | "shadow";
  subject?: RunSubject | null;
  approvalId?: string | null;
  caseId?: string | null;
  confidence?: string | null;
  steps: [StepKind, string, StepStatus?, string?][];
  tools?: string[];
  evidence?: Evidence[];
  output?: string | null;
  reason?: string | null;
  error?: string | null;
  fallback?: boolean;
}

function build(s: RunSeed): AiRunDetail {
  const tier = s.tier ?? "fast";
  const [model, provider] = MODELS[tier];
  const start = Date.now() - s.createdAgo;
  const input = 2_400 + ((s.id.charCodeAt(s.id.length - 1) * 37) % 3_000);
  const cached = Math.round(input * 0.6);
  const output = s.status === "failed" || s.status === "deferred" ? 0 : 180 + ((s.id.charCodeAt(s.id.length - 2) * 11) % 400);
  let t = start;
  for (const [kind] of s.steps) t += kind === "read" ? 1_400 : kind === "tool" ? 300 : kind === "decide" ? 2_100 : 400;
  const calls: LlmCall[] = [];
  let callEnd = start;
  if (output > 0 || s.status === "failed" || s.status === "deferred") {
    const attempts = s.fallback ? 2 : 1;
    for (let a = 1; a <= attempts; a++) {
      callSeq += 1;
      const failed = (s.fallback && a === 1) || s.status === "failed" || s.status === "deferred";
      const latency = failed ? 30_000 : 1_800 + (callSeq % 7) * 230;
      callEnd += latency; // a call's row is written when it ends
      calls.push({
        id: fixtureId(0xea, callSeq),
        created_at: new Date(callEnd).toISOString(),
        attempt: a,
        purpose: a === 1 ? "primary" : "fallback",
        status: failed ? "failed" : "succeeded",
        model: a === 1 ? model : "gpt-6.1-terra",
        provider: a === 1 ? provider : "openai",
        input_tokens: failed ? 0 : input,
        output_tokens: failed ? 0 : output,
        cost_usd: failed ? "0.000000" : cost(tier, input, cached, output),
        latency_ms: latency,
      });
    }
  }
  t = Math.max(t, callEnd);
  const total = calls.reduce((sum, c) => sum + Number(c.cost_usd) * 1_000_000, 0);
  return {
    id: s.id,
    created_at: new Date(start).toISOString(),
    finished_at: s.status === "running" ? null : new Date(t).toISOString(),
    job: s.job,
    job_label: jobLabel(s.job),
    desk: s.desk,
    summary: s.summary,
    task: s.job.endsWith("_desk") ? `desk_plan_${s.desk}` : `${s.job}_main`,
    tier,
    status: s.status ?? "succeeded",
    outcome: s.outcome,
    mode: s.mode ?? "on",
    model: calls.length ? calls[calls.length - 1].model : null,
    provider: calls.length ? calls[calls.length - 1].provider : null,
    prompt_id: s.job.endsWith("_desk") ? `desk_plan_${s.desk}` : s.job,
    prompt_version: "v3",
    attempts: calls.length,
    subject: s.subject ?? null,
    approval_id: s.approvalId ?? null,
    desk_case_id: s.caseId ?? null,
    input_tokens: calls.reduce((n, c) => n + c.input_tokens, 0),
    cached_input_tokens: calls.some((c) => c.status === "succeeded") ? cached * calls.filter((c) => c.status === "succeeded").length : 0,
    output_tokens: calls.reduce((n, c) => n + c.output_tokens, 0),
    cost_usd: (Math.round(total) / 1_000_000).toFixed(6),
    latency_ms: t - start,
    reason: s.reason ?? null,
    error: s.error ?? null,
    calls,
    links: { approval_id: s.approvalId ?? null, desk_case_id: s.caseId ?? null, documents: [], audit_count: s.approvalId ? 2 : 1 },
  };
}

const shipment = (ref: string): RunSubject => ({ type: "shipment", id: SHIPMENT_IDS[ref], ref });

export function runFixtures(): AiRunDetail[] {
  callSeq = 0;
  const seeds: RunSeed[] = [];

  // One run behind every AI-proposed approval (its outcome follows the approval).
  for (const a of approvalFixtures()) {
    if (!a.ai_run_id) continue;
    const job: RunJob = a.automation ?? "purser";
    const subject = a.subject_type && a.subject_id ? { type: a.subject_type, id: a.subject_id, ref: a.subject_ref ?? a.subject_id.slice(-6) } : null;
    const r = a.reasoning as { trigger?: string; reasoning?: string; evidence?: Evidence[] };
    seeds.push({
      id: a.ai_run_id,
      job,
      desk: a.desk ?? null,
      summary: a.summary,
      createdAgo: Date.now() - Date.parse(a.created_at) + 20_000,
      tier: a.action_type === "request_amendment" || a.action_type === "finalize_document" ? "frontier" : "fast",
      outcome: "waiting",
      subject,
      approvalId: a.id,
      caseId: a.desk_case_id ?? null,
      confidence: a.confidence,
      steps: [
        ["read", r.trigger ?? "Read the trigger"],
        ["tool", "Looked up the record and its linked records"],
        ["check", "Compared with the order, LC and master data"],
        ["decide", r.reasoning ?? "Decided what to propose"],
        ["propose", `Proposed: ${a.action_label}`],
      ],
      tools: ["lookup_record", "lookup_party"],
      evidence: r.evidence ?? [],
      output: a.summary,
      fallback: a.id.endsWith("6"),
    });
  }

  // Desk turns where a model chose among candidates.
  for (const t of turnFixtures(caseFixtures())) {
    if (!t.used_model || !t.ai_run_id) continue;
    seeds.push({
      id: t.ai_run_id,
      job: `${t.desk}_desk`,
      desk: t.desk,
      summary: `Planned ${t.subject_ref}: ${t.selections[0]?.label ?? "next step"}`,
      createdAgo: Date.now() - Date.parse(t.started_at),
      tier: "fast",
      outcome: t.mode === "shadow" ? "shadow" : "no_action",
      mode: t.mode,
      subject: { type: "shipment", id: SHIPMENT_IDS[t.subject_ref] ?? fixtureId(0xd0, 1), ref: t.subject_ref },
      caseId: t.case_id,
      steps: [
        ["read", `Snapshot of ${t.subject_ref} and linked records`],
        ["check", `${t.items_count} open items from the rules`],
        ["decide", t.note ?? "Chose among the candidates"],
      ],
    });
  }

  const more: RunSeed[] = [
    { id: fixtureId(0xe3, 1), job: "document_reading", desk: "documentation", summary: "Read the booking confirmation for EXP-0425 (2 pages)", createdAgo: 3 * HOUR, tier: "frontier", outcome: "wrote_data", subject: shipment("EXP-0425"), confidence: "0.9920",
      steps: [["read", "OCR and layout, 2 pages"], ["decide", "Extracted 18 fields; 17 auto-accepted"], ["write", "Wrote vessel, voyage, cut-offs and ETD to the shipment"]], tools: ["ocr"], evidence: [{ source_label: "Booking confirmation, page 1", page: 1, quote: "Vessel: MSC AURORA / 248W" }], output: "18 fields read, 1 to review" },
    { id: fixtureId(0xe3, 2), job: "document_reading", desk: "documentation", summary: "Read the packing list for EXP-0427 v2", createdAgo: 2 * HOUR + 5 * MIN, tier: "frontier", status: "needs_review", outcome: "needs_review", subject: shipment("EXP-0427"), confidence: "0.9300",
      steps: [["read", "OCR, 1 page"], ["decide", "Net weight read at 93% confidence", "warning"], ["write", "Wrote 11 fields; net weight waits for a person", "warning"]], tools: ["ocr"], reason: "A field is below the auto-accept threshold" },
    { id: fixtureId(0xe3, 3), job: "smart_inbox", desk: null, summary: "Sorted an email from Hamburg Süd Agency Services: bank details change request", createdAgo: 95 * MIN, tier: "decide", outcome: "waiting",
      steps: [["read", "Read the email (untrusted content, no tools)"], ["check", "Security screen: look-alike domain, urgency", "warning"], ["propose", "Proposed: Change bank details (never automatic)"]], approvalId: fixtureId(0xa1, 13) },
    { id: fixtureId(0xe3, 4), job: "smart_inbox", desk: null, summary: "Linked a WhatsApp from Gulf Line Agencies to EXP-0422", createdAgo: 4 * HOUR, tier: "decide", outcome: "wrote_data", subject: shipment("EXP-0422"), confidence: "0.9800",
      steps: [["read", "Read the WhatsApp message"], ["decide", "Matched booking number to EXP-0422"], ["write", "Linked the message to the shipment"]] },
    { id: fixtureId(0xe3, 5), job: "live_tracking", desk: "logistics", summary: "Checked carrier events for 14 tracked containers", createdAgo: 50 * MIN, tier: "decide", outcome: "no_action",
      steps: [["tool", "Fetched carrier events"], ["check", "No change worth telling a buyer"]], tools: ["carrier_events"] },
    { id: fixtureId(0xe3, 6), job: "sales_desk", desk: "sales", summary: "Would ask Demo Andes Foods for quantity, port and Incoterm (shadow mode)", createdAgo: 45 * MIN, outcome: "shadow", mode: "shadow", subject: { type: "requirement", id: fixtureId(0xd3, 144), ref: "ENQ-26-0144" },
      steps: [["read", "Snapshot of ENQ-26-0144"], ["decide", "Would propose a clarifying question"], ["propose", "Nothing sent: shadow mode", "skipped"]] },
    { id: fixtureId(0xe3, 7), job: "purser", desk: null, summary: "Answered: “What could miss the vessel this week?”", createdAgo: 70 * MIN, outcome: "no_action",
      steps: [["tool", "Searched shipments with cut-offs this week"], ["tool", "Read open document requirements"], ["decide", "Answered with 3 shipments and citations"]], tools: ["search_shipments", "list_requirements"] },
    { id: fixtureId(0xe3, 8), job: "freight_quotes", desk: "logistics", summary: "Reading a freight quote from Gulf Line Agencies", createdAgo: 2 * MIN, status: "running", outcome: "no_action", subject: shipment("EXP-0425"),
      steps: [["read", "Reading the quote PDF"], ["decide", "Extracting rates", "skipped"]] },
    { id: fixtureId(0xe3, 9), job: "document_check", desk: "documentation", summary: "Check run for EXP-0402 deferred: provider unavailable", createdAgo: 6 * HOUR, status: "deferred", outcome: "failed", subject: shipment("EXP-0402"),
      steps: [["read", "Loaded 6 documents"], ["decide", "Model call timed out; queued to run again", "failed"]], reason: "Providers down; re-queued", error: "Provider timed out" },
    { id: fixtureId(0xe3, 10), job: "collections", desk: "collections", summary: "Payment advice from Harbour Trade Bank matched to INV-26-0077", createdAgo: 26 * HOUR, tier: "decide", outcome: "wrote_data", subject: { type: "invoice", id: fixtureId(0xd1, 77), ref: "INV-26-0077" }, confidence: "0.9700",
      steps: [["read", "Read the payment advice"], ["check", "Amount and reference match INV-26-0077"], ["write", "Suggested the receipt for finance to record"]] },
    { id: fixtureId(0xe3, 11), job: "document_drafting", desk: "documentation", summary: "Drafted shipping instructions for EXP-0418: wrong consignee", createdAgo: 3 * 24 * HOUR, outcome: "rejected", subject: shipment("EXP-0418"), reason: "Rejected by a person: wrong fact",
      steps: [["read", "Snapshot of EXP-0418"], ["decide", "Drafted the SI"], ["propose", "Proposed: Submit shipping instructions"]] },
  ];
  return [...seeds, ...more].map(build);
}
