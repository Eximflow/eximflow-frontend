import type { Onboarding, OnboardingStepRead } from "@/lib/api/onboarding";

type Step = OnboardingStepRead["key"];
const ORDER: Step[] = ["company", "registrations", "bank", "team", "data_import", "channels", "trade_lanes"];
const SCREENS = { company: "ONB-01", registrations: "ONB-01", bank: "ONB-02", team: "ONB-03", data_import: "ONB-04", channels: "ONB-05", trade_lanes: "ONB-06" } as const;

export function step(key: Step, over: Partial<OnboardingStepRead> = {}): OnboardingStepRead {
  return { key, label: key, screen: SCREENS[key], state: "pending", required: key === "company", data_ready: false, counts: {}, missing: [], mark: null, ...over };
}

/** A backend response: every step pending unless overridden. */
export function onboarding(over: Partial<Record<Step, Partial<OnboardingStepRead>>> = {}, checklist: Partial<Onboarding["checklist"]> = {}): Onboarding {
  const steps = ORDER.map((k) => step(k, over[k]));
  const done = steps.filter((s) => s.state === "done").length;
  const skipped = steps.filter((s) => s.state === "skipped").length;
  const items: Onboarding["checklist"]["items"] = [
    { key: "first_quote", label: "Send your first quotation", screen: "QUO-02", done: false },
    { key: "first_shipment", label: "Open your first shipment", screen: "SHP-01", done: false },
    { key: "first_document", label: "Generate your first document", screen: "DOC-01", done: true },
    { key: "invite_team", label: "Invite your team", screen: "SET-06", done: false },
  ];
  return {
    steps,
    next_step: steps.find((s) => s.state === "pending")?.key ?? null,
    done,
    skipped,
    total: steps.length,
    finished: done + skipped === steps.length,
    checklist: { dismissed: false, done: items.filter((i) => i.done).length, total: items.length, items, ...checklist },
  };
}
