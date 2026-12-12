/**
 * Synthetic Purser conversations and the canned answers mock mode gives. Answers follow the backend's rules:
 * citations only for records a tool returned, drafts only through draft tools into Approvals, tools the role
 * can't use come back `denied`, and once an answer read outside content (messages, documents) any further tool in
 * that answer is `blocked_untrusted` (ADR 0059).
 */
import { DAY, HOUR, MIN, fromNow } from "@/lib/api/core/mock";
import { SKILL_IDS } from "@/lib/api/ai-admin/fixtures";
import { fixtureUuid, newUuid } from "@/lib/api/ai-admin/ids";
import { DOCUMENTS, INVOICES, PARTIES, QUOTATIONS, SHIPMENTS, THREADS } from "@/lib/api/ai-admin/world";
import type { CitationRead, ConversationDetail, PurserMessageRead, StopReason, ToolStatus } from "./types";

/* ---------------------------------------------------------------- records Purser can cite */

const ship = (ref: string) => SHIPMENTS.find((s) => s.ref === ref)!;
const party = (i: number) => PARTIES[i];
const ref = (type: string, id: string, label: string): CitationRead => ({ type, id, label });

export const R = {
  exp421: ref("shipment", ship("EXP-0421").id, "EXP-0421"),
  exp418: ref("shipment", ship("EXP-0418").id, "EXP-0418"),
  exp425: ref("shipment", ship("EXP-0425").id, "EXP-0425"),
  exp430: ref("shipment", ship("EXP-0430").id, "EXP-0430"),
  bl418: ref("document", DOCUMENTS[0].id, DOCUMENTS[0].label),
  phyto421: ref("document", DOCUMENTS[1].id, DOCUMENTS[1].label),
  alNoor: ref("party", party(1).id, party(1).name),
  rheinfeld: ref("party", party(0).id, party(0).name),
  harborLane: ref("party", party(5).id, party(5).name),
  savannah: ref("party", party(3).id, party(3).name),
  inv41: ref("invoice", INVOICES[0].id, INVOICES[0].ref),
  inv42: ref("invoice", INVOICES[1].id, INVOICES[1].ref),
  inv37: ref("invoice", INVOICES[2].id, INVOICES[2].ref),
  qt117: ref("quotation", QUOTATIONS[1].id, QUOTATIONS[1].ref),
  thread1: ref("message_thread", THREADS[0].id, THREADS[0].label),
};

const m = (c: CitationRead) => `[[${c.type}:${c.id}]]`;

/* ---------------------------------------------------------------- answer plans */

export interface ToolCallJson extends Record<string, unknown> {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  status: ToolStatus;
  records: CitationRead[];
  message: string | null;
}

export interface AnswerPlan {
  tools: ToolCallJson[];
  content: string;
  citations: CitationRead[];
  approval_ids: string[];
  memory_ids: string[];
  read_untrusted: boolean;
  status: PurserMessageRead["status"];
  stop_reason: StopReason | null;
}

export interface PlanContext {
  question: string;
  permissions: readonly string[];
  /** Skill allow-list, when the conversation uses a skill. */
  allowlist: readonly string[] | null;
  /** Fresh approval ids, one per draft (deterministic in seeds). */
  approvalId: () => string;
}

const TOOL_PERMISSION: Record<string, string> = {
  get_receivables: "finance:read",
  draft_message: "trade:write",
  draft_document: "documents:write",
  draft_quotation: "trade:write",
  propose_rule: "settings:manage",
  propose_memory: "master:write",
};
const EXTERNAL = new Set(["search_messages", "search_documents"]);
const DENIED = "This isn't available to you in Purser.";
const BLOCKED = "Not run: this answer already read messages or documents from outside the company, so Purser can't take further steps in it. Ask again in a new message.";

/** Runs tools in order with the backend's checks; returns each call's status. */
class Toolbox {
  calls: ToolCallJson[] = [];
  readUntrusted = false;
  approvals: string[] = [];
  constructor(private ctx: PlanContext) {}

  run(name: string, args: Record<string, unknown>, ok: { records?: CitationRead[]; message?: string; draft?: boolean } = {}): ToolStatus {
    const id = `toolu_${String(this.calls.length + 1).padStart(2, "0")}`;
    const need = TOOL_PERMISSION[name];
    let status: ToolStatus = "ok";
    let message: string | null = ok.message ?? null;
    if ((this.ctx.allowlist && !this.ctx.allowlist.includes(name)) || (need && !this.ctx.permissions.includes(need))) {
      status = "denied";
      message = DENIED;
    } else if (this.readUntrusted) {
      status = "blocked_untrusted";
      message = BLOCKED;
    }
    const records = status === "ok" ? [...(ok.records ?? [])] : [];
    if (status === "ok" && ok.draft) {
      const approvalId = this.ctx.approvalId();
      this.approvals.push(approvalId);
    }
    if (status === "ok" && EXTERNAL.has(name)) this.readUntrusted = true;
    this.calls.push({ id, name, arguments: args, status, records, message });
    return status;
  }

  plan(content: string, extra: Partial<AnswerPlan> = {}): AnswerPlan {
    const returned = new Map(this.calls.flatMap((c) => c.records).map((r) => [`${r.type}:${r.id}`, r]));
    // Keep only markers for records a tool returned; the backend drops the rest (rejected_citations).
    const cited: CitationRead[] = [];
    const text = content.replace(/\[\[([a-z_]+):([0-9a-f-]{36})\]\]/g, (all, type: string, id: string) => {
      const r = returned.get(`${type}:${id}`);
      if (!r) return "";
      if (!cited.some((c) => c.id === r.id && c.type === r.type)) cited.push(r);
      return all;
    });
    return { tools: this.calls, content: text, citations: cited, approval_ids: this.approvals, memory_ids: [], read_untrusted: this.readUntrusted, status: "complete", stop_reason: null, ...extra };
  }
}

type Scenario = { id: string; match: RegExp; build: (ctx: PlanContext) => AnswerPlan };

export const SCENARIOS: Scenario[] = [
  {
    id: "too_broad",
    match: /\b(everything|all time|entire history|since we started)\b/i,
    build: (ctx) => {
      const t = new Toolbox(ctx);
      ["search_shipments", "query_metrics", "search_shipments", "query_metrics", "search_documents", "query_metrics"].forEach((n, i) => t.run(n, { page: i + 1 }, { records: i === 0 ? [R.exp418, R.exp421] : [] }));
      return t.plan(`So far: 214 shipments since January, most recently ${m(R.exp418)} and ${m(R.exp421)}. `, { status: "stopped", stop_reason: "step_limit" });
    },
  },
  {
    id: "memory",
    match: /^(note:|remember)\b/i,
    build: (ctx) => {
      const t = new Toolbox(ctx);
      t.run("get_party", { name: "Demo Noor" }, { records: [R.alNoor] });
      const fact = ctx.question.replace(/^(note:|remember( that)?)\s*/i, "").trim() || "Demo Noor wants a sortex report on every cumin order";
      const s = t.run("propose_memory", { scope: "party", party_id: R.alNoor.id, text: fact }, { draft: true, message: `Suggested for your team to confirm: ${fact}` });
      return s === "ok"
        ? t.plan(`Here is what I understood about ${m(R.alNoor)}: "${fact}". It's waiting for your team to confirm; AI won't use it until then.`)
        : t.plan(`I can't suggest facts to remember with your role. Ask someone who manages master data.`);
    },
  },
  {
    id: "messages",
    match: /\b(email|e-mail|message|whatsapp|wrote|said)\b/i,
    build: (ctx) => {
      const t = new Toolbox(ctx);
      t.run("search_messages", { party: "Demo Noor", limit: 5 }, { records: [R.thread1, R.alNoor] });
      if (/\b(draft|reply|answer)\b/i.test(ctx.question)) t.run("draft_message", { to: R.alNoor.id, topic: "reply" }, { draft: true });
      const blocked = t.calls.some((c) => c.status === "blocked_untrusted");
      return t.plan(
        `The latest email from ${m(R.alNoor)} (${m(R.thread1)}) asks to move ${m(R.exp421)} to the next vessel and to add a sortex report.${blocked ? "\n\nI didn't draft a reply in this answer because it read a message from outside the company. Ask me again to draft it." : ""}`,
      );
    },
  },
  {
    id: "rule",
    match: /\brule\b/i,
    build: (ctx) => {
      const t = new Toolbox(ctx);
      const s = t.run("propose_rule", { pack: "Buyer requirements", title: "Sortex report on every cumin order for Demo Noor" }, { draft: true, message: "Suggested rule waiting in Approvals: Sortex report on every cumin order for Demo Noor" });
      return s === "ok" ? t.plan("I suggested a rule: every cumin order for Demo Noor Trading needs a sortex report. It's waiting in Approvals and lands in a draft of the rule pack once approved.") : t.plan("Suggesting rules needs settings access. Ask an owner or admin.");
    },
  },
  {
    id: "quotation",
    match: /\b(quote|quotation)\b/i,
    build: (ctx) => {
      const t = new Toolbox(ctx);
      t.run("get_party", { name: "Harbor Lane" }, { records: [R.harborLane] });
      const s = t.run("draft_quotation", { party_id: R.harborLane.id, based_on: "last order" }, { draft: true, records: [R.qt117], message: "Drafted and waiting in Approvals: Quotation for Demo Harbor Lane Foods Inc. (USD 41,280.00, FOB Nhava Sheva)" });
      return s === "ok"
        ? t.plan(`I drafted ${m(R.qt117)} for ${m(R.harborLane)} using prices from their last order. Open it to check quantities and validity; it's issued only after you approve it.`)
        : t.plan(`Your role can't draft quotations. Ask someone in Sales.`);
    },
  },
  {
    id: "draft_update",
    match: /\b(draft|remind|reminder|tell|update|chase)\b/i,
    build: (ctx) => {
      const t = new Toolbox(ctx);
      t.run("get_shipment", { ref: "EXP-0421" }, { records: [R.exp421, R.alNoor] });
      const s = t.run("draft_message", { party_id: R.alNoor.id, contact: "primary", topic: "buyer_update", shipment_id: R.exp421.id }, { draft: true, message: "Drafted and waiting in Approvals: Buyer update to Demo Noor Trading LLC about EXP-0421" });
      return s === "ok"
        ? t.plan(`I drafted an update to ${m(R.alNoor)} about ${m(R.exp421)}: the SI is in, the phytosanitary certificate is expected tomorrow. It's waiting in Approvals; nothing is sent until you approve it.`)
        : t.plan(`I can't draft messages with your role. You can still see ${m(R.exp421)} and ask someone in Operations to send the update.`);
    },
  },
  {
    id: "receivables",
    match: /\b(overdue|receivable|owe|owes|unpaid|outstanding|paid)\b/i,
    build: (ctx) => {
      const t = new Toolbox(ctx);
      const s = t.run("get_receivables", { status: "overdue" }, { records: [R.inv37, R.inv41, R.inv42, R.savannah, R.alNoor, R.rheinfeld] });
      return s === "ok"
        ? t.plan(`Three invoices are overdue:\n\n- ${m(R.inv37)} · ${m(R.savannah)} · USD 9,620.50 · 31 days\n- ${m(R.inv41)} · ${m(R.alNoor)} · USD 18,450.00 · 12 days\n- ${m(R.inv42)} · ${m(R.rheinfeld)} · EUR 32,800.00 · 4 days\n\nSay "remind" and I'll draft reminders for your approval.`)
        : t.plan("Receivables aren't available to your role. Someone in Finance can see them in Payments.");
    },
  },
  {
    id: "cutoffs",
    match: /\b(miss|vessel|cut-?offs?|sail|late|risk)\b/i,
    build: (ctx) => {
      const t = new Toolbox(ctx);
      t.run("list_cutoffs", { window_days: 7 }, { records: [R.exp421, R.exp418] });
      t.run("get_shipment", { ref: "EXP-0421" }, { records: [R.exp421, R.phyto421] });
      t.run("get_shipment", { ref: "EXP-0418" }, { records: [R.exp418, R.bl418] });
      return t.plan(
        `Two shipments could miss their vessel:\n\n- ${m(R.exp421)}: SI cut-off in 20 h, and the phytosanitary certificate isn't in yet (${m(R.phyto421)}).\n- ${m(R.exp418)}: documents cut-off in 46 h; ${m(R.bl418)} is waiting for your check.\n\nEverything else sailing this week is on track.`,
      );
    },
  },
];

export const DEFAULT_SCENARIO: Scenario = {
  id: "summary",
  match: /.*/,
  build: (ctx) => {
    const t = new Toolbox(ctx);
    t.run("query_metrics", { metric: "week_overview" }, { records: [R.exp418, R.exp425] });
    return t.plan(`This week: 6 shipments sail, 3 documents wait for your check and 2 approvals are waiting. Next to sail is ${m(R.exp418)}, then ${m(R.exp425)}.`);
  },
};

export function scenarioFor(question: string): Scenario {
  return SCENARIOS.find((s) => s.match.test(question)) ?? DEFAULT_SCENARIO;
}

export function planAnswer(ctx: PlanContext): AnswerPlan {
  return scenarioFor(ctx.question).build(ctx);
}

/* ---------------------------------------------------------------- seeded history */

const OWNER_PERMS = ["tenant:read", "trade:read", "trade:write", "finance:read", "master:write", "settings:manage", "documents:write"];

function seedConversation(n: number, o: { question: string; ageMs: number; status?: ConversationDetail["status"]; skillId?: string | null; title?: string; allowlist?: string[] }): ConversationDetail {
  const id = fixtureUuid("c0", n);
  const asked = fromNow(-o.ageMs);
  const answered = new Date(Date.parse(asked) + 9_000).toISOString();
  let k = 0;
  const plan = planAnswer({ question: o.question, permissions: OWNER_PERMS, allowlist: o.allowlist ?? null, approvalId: () => fixtureUuid("a9", n * 10 + ++k) });
  const user: PurserMessageRead = {
    id: fixtureUuid("e5", n * 2 - 1),
    conversation_id: id,
    seq: 1,
    role: "user",
    content: o.question,
    status: "complete",
    stop_reason: null,
    tool_calls: [],
    citations: [],
    read_untrusted: false,
    approval_ids: [],
    memory_ids: [],
    created_at: asked,
  };
  const answer: PurserMessageRead = {
    id: fixtureUuid("e5", n * 2),
    conversation_id: id,
    seq: 2,
    role: "assistant",
    content: plan.content,
    status: plan.status,
    stop_reason: plan.stop_reason,
    tool_calls: plan.tools,
    citations: plan.citations,
    read_untrusted: plan.read_untrusted,
    approval_ids: plan.approval_ids,
    memory_ids: plan.memory_ids,
    created_at: answered,
  };
  return {
    id,
    title: o.title ?? o.question,
    status: o.status ?? "active",
    message_count: 2,
    last_message_at: answered,
    skill_id: o.skillId ?? null,
    created_at: asked,
    messages: [user, answer],
  };
}

export function conversationsFixture(): ConversationDetail[] {
  return [
    seedConversation(1, { question: "What could miss the vessel this week?", ageMs: 40 * MIN }),
    seedConversation(2, { question: "Remind Demo Noor about EXP-0421", ageMs: DAY + 2 * HOUR }),
    seedConversation(3, { question: "Summarise the latest email from Demo Noor", ageMs: 3 * DAY }),
    seedConversation(4, { question: "Draft a quotation for Harbor Lane like their last order", ageMs: 9 * DAY }),
    seedConversation(5, { question: "Which invoices are overdue?", ageMs: 12 * DAY }),
    seedConversation(6, { question: "What's urgent today?", ageMs: 2 * DAY, skillId: SKILL_IDS.ownerBrief, title: "Owner brief · what's urgent", allowlist: ["list_cutoffs", "search_shipments", "get_shipment", "search_messages", "query_metrics", "get_receivables"] }),
    seedConversation(7, { question: "Freight options for EXP-0425", ageMs: 20 * DAY, status: "archived" }),
  ];
}

/** Fresh approval ids for live answers. */
export function liveApprovalId(): string {
  return newUuid();
}
