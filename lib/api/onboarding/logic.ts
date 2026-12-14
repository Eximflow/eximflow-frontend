/** Onboarding (ONB-01…08): step order, progress, trade lanes → rule-engine facts and packs to enable. */
import type { ShipmentFacts } from "@/lib/api/rule-packs/engine";
import { EU_MEMBERS } from "@/lib/api/rule-packs/engine";
import type { BackendStep, ChecklistKey, Onboarding, OnboardingStepRead, StepKey, StepStatus, TradeLane } from "./api";
import { tSetup } from "@/lib/api/setup/copy";

/** One wizard page → the backend steps it covers. The first one is the page's primary step. */
export const STEPS: readonly { key: StepKey; id: string; label: string; backend: readonly BackendStep[] }[] = [
  { key: "company", id: "ONB-01", label: "Company details", backend: ["company", "registrations"] },
  { key: "bank", id: "ONB-02", label: "Bank account", backend: ["bank"] },
  { key: "team", id: "ONB-03", label: "Team", backend: ["team"] },
  { key: "import", id: "ONB-04", label: "Import data", backend: ["data_import"] },
  { key: "connect", id: "ONB-05", label: "Email and WhatsApp", backend: ["channels"] },
  { key: "lanes", id: "ONB-06", label: "Trade lanes", backend: ["trade_lanes"] },
];

export const CHECKLIST: readonly { key: ChecklistKey; label: string; href: string }[] = [
  { key: "first_quote", label: "Send your first quotation", href: "/sales/quotations?new=1" },
  { key: "first_shipment", label: "Open your first shipment", href: "/shipments?new=1&return=/" },
  { key: "first_document", label: "Generate your first document", href: "/documents" },
  { key: "invite_team", label: "Invite your team", href: "/settings/users" },
];

/** The `missing[].code` values the catalogue words (`onboarding.missing.<code>`); other codes show the backend message. */
export const MISSING_CODES: readonly string[] = [
  "company.legal_name",
  "company.address",
  "company.country",
  "company.currency",
  "registrations",
  "bank",
  "team",
  "data_import",
  "channels",
  "trade_lanes",
];

export function backendStep(data: Onboarding, key: BackendStep): OnboardingStepRead | undefined {
  return data.steps.find((s) => s.key === key);
}

/** The wizard page a backend step is shown on. */
export function pageOfStep(key: BackendStep): StepKey {
  return STEPS.find((p) => p.backend.includes(key))!.key;
}

/** The backend steps of a page, in the page's order. */
export function pageSteps(data: Onboarding, page: StepKey): OnboardingStepRead[] {
  const def = STEPS.find((p) => p.key === page)!;
  return def.backend.map((k) => backendStep(data, k)).filter((s): s is OnboardingStepRead => !!s);
}

/** A page's status is its primary step's (`pending` reads "to do"). */
export function pageStatus(data: Onboarding, page: StepKey): StepStatus {
  const state = pageSteps(data, page)[0]?.state;
  return state === "done" ? "done" : state === "skipped" ? "skipped" : "todo";
}

/** The first page still to do (or "ready" when every page is done or skipped). */
export function currentStep(data: Onboarding): StepKey | "ready" {
  return STEPS.find((x) => pageStatus(data, x.key) === "todo")?.key ?? "ready";
}

/** "Open my workspace" needs every required step done (not skipped). */
export function canFinish(data: Onboarding): boolean {
  return data.steps.filter((s) => s.required).every((s) => s.state === "done");
}

export function progressPct(data: Onboarding): number {
  return data.total ? Math.round(((data.done + data.skipped) / data.total) * 100) : 0;
}

export function checklistLeft(data: Onboarding): number {
  return data.checklist.total - data.checklist.done;
}

/** Show the ONB-08 panel on Home: company done, not dismissed, something left. */
export function showChecklist(data: Onboarding): boolean {
  return backendStep(data, "company")?.state === "done" && !data.checklist.dismissed && checklistLeft(data) > 0;
}

/** Engine facts for a lane, from the home country (export direction). */
export function laneFacts(lane: TradeLane, home: string): ShipmentFacts {
  return {
    origin_country: home,
    destination_country: lane.destination_country,
    trade_direction: "export",
    transport_mode: lane.transport_mode,
    incoterm: lane.incoterm,
    hs_codes: lane.hs_prefix ? [lane.hs_prefix.padEnd(6, "0")] : [],
    product_categories: [lane.product_category],
    product_flags: lane.product_category === "food" ? ["food"] : [],
    packing_materials: [],
    preference_claimed: false,
  };
}

/** The destination country packs a set of lanes needs enabled (EU members share "EU"). */
export function packsForLanes(lanes: readonly TradeLane[], home: string, known: readonly string[]): string[] {
  const codes = lanes.map((l) => ((EU_MEMBERS as readonly string[]).includes(l.destination_country) ? "EU" : l.destination_country));
  return [...new Set(codes)].filter((c) => c !== home && known.includes(c)).sort();
}

export function laneKey(l: TradeLane): string {
  return `${l.product_category}|${l.hs_prefix ?? ""}|${l.destination_country}|${l.incoterm ?? ""}|${l.transport_mode}`;
}

export function laneErrors(l: Partial<TradeLane>): Record<string, string> {
  const e: Record<string, string> = {};
  if (!l.product_category) e.product_category = tSetup("logic.onboarding.product");
  if (!l.destination_country || !/^[A-Z]{2}$/.test(l.destination_country)) e.destination_country = tSetup("logic.onboarding.destination");
  if (l.hs_prefix && !/^\d{2,8}$/.test(l.hs_prefix)) e.hs_prefix = tSetup("logic.onboarding.hs");
  return e;
}
