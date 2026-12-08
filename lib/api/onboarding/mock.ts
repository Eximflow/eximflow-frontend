import { defineMockOp } from "@/lib/api/core/ops";
import { bankAccountsTable } from "@/lib/api/bank-accounts/mock";
import { importsTable } from "@/lib/api/data-imports/mock";
import { providersTable } from "@/lib/api/integrations/mock";
import { invitationsTable, membersTable } from "@/lib/api/members/mock";
import { listParties } from "@/lib/api/parties/mock/state";
import { mockProducts } from "@/lib/api/products/mock";
import { registrationsTable } from "@/lib/api/registrations/mock";
import { rulePacksTable } from "@/lib/api/rule-packs/mock";
import { act, mockActor, nowIso, onMockReset, problem, requirePermission, respond } from "@/lib/api/setup/mock-kit";
import { mockTenant } from "@/lib/api/workspace/mock";
import type { BackendStep, Onboarding, OnboardingApi, OnboardingStepRead } from "./api";

interface Mark {
  mark: "completed" | "skipped";
  at: string;
  by: string;
}

interface Stored {
  marks: Map<BackendStep, Mark>;
  dismissed: boolean;
  firsts: { first_quote: boolean; first_shipment: boolean; first_document: boolean };
}

const ORDER: readonly BackendStep[] = ["company", "registrations", "bank", "team", "data_import", "channels", "trade_lanes"];
const LABELS: Record<BackendStep, string> = {
  company: "Company details",
  registrations: "Registrations",
  bank: "Bank account",
  team: "Team",
  data_import: "Import data",
  channels: "Email and WhatsApp",
  trade_lanes: "Trade lanes",
};
const SCREENS: Record<BackendStep, OnboardingStepRead["screen"]> = { company: "ONB-01", registrations: "ONB-01", bank: "ONB-02", team: "ONB-03", data_import: "ONB-04", channels: "ONB-05", trade_lanes: "ONB-06" };
/** The backend's English hints, by `missing[].code`. */
const HINTS: Record<string, string> = {
  "company.legal_name": "add the company's legal name",
  "company.address": "add the registered address",
  "company.country": "choose the company's country",
  "company.currency": "choose the base currency",
  registrations: "add at least one registration (tax id, export licence...)",
  bank: "add the bank account buyers pay into",
  team: "invite a colleague",
  data_import: "import or add your parties and products",
  channels: "connect an email or WhatsApp account",
  trade_lanes: "install the document rules for your trade lanes",
};

/** Meridian finished onboarding a while ago: quotes sent and a document issued, no shipment opened yet in this demo. */
function seed(): Stored {
  return { marks: new Map(), dismissed: false, firsts: { first_quote: true, first_shipment: false, first_document: true } };
}

let stored = seed();
onMockReset(() => {
  stored = seed();
});

/** Restart onboarding in the demo (the dev catalogue's "New workspace" path): clears marks, dismissal and the firsts. */
export function resetMockOnboardingToNew(): void {
  stored = { marks: new Map(), dismissed: false, firsts: { first_quote: false, first_shipment: false, first_document: false } };
}

/** Demo/test hook: mark a "first …" checklist item done (quotes, shipments and documents live in other modules). */
export function markMockFirst(key: "first_quote" | "first_shipment" | "first_document"): void {
  stored.firsts[key] = true;
}

/** Each step's missing codes and counts, from the mock tables (the backend's rules). */
function evidence(): Record<BackendStep, { missing: string[]; counts: Record<string, number> }> {
  const t = mockTenant();
  const company: string[] = [];
  if (!t.legal_name?.trim()) company.push("company.legal_name");
  if (!t.registered_address?.line1?.trim() || !t.registered_address?.city?.trim()) company.push("company.address");
  if (!t.country || t.country === "ZZ") company.push("company.country");
  if (!t.base_currency || t.base_currency === "XXX") company.push("company.currency");
  const registrations = registrationsTable.all().filter((r) => !(r as { archived_at?: string | null }).archived_at).length;
  const banks = bankAccountsTable.all().filter((a) => !a.archived_at).length;
  const members = membersTable.all().length;
  const invitations = invitationsTable.all().filter((i) => i.status === "sent" || i.status === "pending").length;
  const imports = importsTable.all().filter((i) => i.status === "completed").length;
  const hasParties = listParties({}, { limit: 1 }).items.length > 0;
  const hasProducts = mockProducts().some((x) => !x.archived_at);
  const connections = providersTable.all().reduce((n, p) => n + p.connections.filter((c) => c.status === "active").length, 0);
  const packs = rulePacksTable.all().filter((r) => !r.pack.archived_at).length;
  return {
    company: { missing: company, counts: {} },
    registrations: { missing: registrations ? [] : ["registrations"], counts: { registrations } },
    bank: { missing: banks ? [] : ["bank"], counts: { bank_accounts: banks } },
    team: { missing: members > 1 || invitations ? [] : ["team"], counts: { members, invitations } },
    data_import: { missing: imports || (hasParties && hasProducts) ? [] : ["data_import"], counts: { imports } },
    channels: { missing: connections ? [] : ["channels"], counts: { connections } },
    trade_lanes: { missing: packs ? [] : ["trade_lanes"], counts: { rule_packs: packs } },
  };
}

/** The data wins over a person's mark: ready data is `done`; otherwise a skip shows; a stale completion is `pending` again. */
function read(): Onboarding {
  const ev = evidence();
  const steps: OnboardingStepRead[] = ORDER.map((key) => {
    const m = stored.marks.get(key);
    const ready = ev[key].missing.length === 0;
    const state = ready ? "done" : m?.mark === "skipped" ? "skipped" : "pending";
    return {
      key,
      label: LABELS[key],
      screen: SCREENS[key],
      state,
      required: key === "company",
      data_ready: ready,
      counts: ev[key].counts,
      missing: ev[key].missing.map((code) => ({ code, message: HINTS[code] ?? code })),
      mark: m?.mark ?? null,
      marked_at: m?.at ?? null,
      marked_by: m?.by ?? null,
    };
  });
  const done = steps.filter((s) => s.state === "done").length;
  const skipped = steps.filter((s) => s.state === "skipped").length;
  const items: Onboarding["checklist"]["items"] = [
    { key: "first_quote", label: "Send your first quotation", screen: "QUO-02", done: stored.firsts.first_quote },
    { key: "first_shipment", label: "Open your first shipment", screen: "SHP-01", done: stored.firsts.first_shipment },
    { key: "first_document", label: "Generate your first document", screen: "DOC-01", done: stored.firsts.first_document },
    { key: "invite_team", label: "Invite your team", screen: "SET-06", done: steps.find((s) => s.key === "team")!.state === "done" },
  ];
  return {
    steps,
    next_step: steps.find((s) => s.state === "pending")?.key ?? null,
    done,
    skipped,
    total: steps.length,
    finished: done + skipped === steps.length,
    checklist: { dismissed: stored.dismissed, done: items.filter((i) => i.done).length, total: items.length, items },
  };
}

function known(step: BackendStep): BackendStep {
  if (!ORDER.includes(step)) throw problem(422, "Unknown onboarding step.", { code: "invalid" });
  return step;
}

export const onboardingMock: OnboardingApi = {
  get: () => respond(read()),
  complete: (step) =>
    act(() => {
      requirePermission("settings:manage");
      known(step);
      const missing = evidence()[step].missing;
      if (missing.length) throw problem(409, `${LABELS[step]} isn't finished yet: ${missing.map((c) => HINTS[c]).join(", ")}`, { code: "onboarding_step_incomplete", details: { step, missing } });
      stored.marks.set(step, { mark: "completed", at: nowIso(), by: mockActor().user_id });
      return read();
    }),
  skip: (step) =>
    act(() => {
      requirePermission("settings:manage");
      known(step);
      if (step === "company") throw problem(409, "Company details can't be skipped: documents need the company's details.", { code: "onboarding_step_required", details: { step } });
      stored.marks.set(step, { mark: "skipped", at: nowIso(), by: mockActor().user_id });
      return read();
    }),
  dismiss: () =>
    act(() => {
      requirePermission("tenant:read");
      stored.dismissed = true;
      return read();
    }),
  restore: () =>
    act(() => {
      requirePermission("tenant:read");
      stored.dismissed = false;
      return read();
    }),
};

export function registerOnboardingMockOps(): void {
  defineMockOp("get_onboarding", () => onboardingMock.get());
  defineMockOp("complete_onboarding_step", ({ path }) => onboardingMock.complete(path!.step));
  defineMockOp("skip_onboarding_step", ({ path }) => onboardingMock.skip(path!.step));
  defineMockOp("dismiss_getting_started", () => onboardingMock.dismiss());
  defineMockOp("restore_getting_started", () => onboardingMock.restore());
}
registerOnboardingMockOps();
