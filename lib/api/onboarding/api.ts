/**
 * Onboarding (ONB-01…08) on the backend's onboarding operations (ADR 0119 §2). The backend computes each step's
 * state from real data; a person can only complete or skip a step, and dismiss or restore the checklist for
 * themselves. Each wizard page still writes through its own domain. Trade lanes aren't stored (E06).
 */
import type { Schema } from "@/lib/api/core/typed";

/** The wizard's pages (URL keys). Each maps to one or more backend steps (see `STEPS` in logic.ts). */
export type StepKey = "company" | "bank" | "team" | "import" | "connect" | "lanes";
export type StepStatus = "todo" | "done" | "skipped";
export type ChecklistKey = Schema<"app__schemas__onboarding__ChecklistRead">["items"][number]["key"];

export type Onboarding = Schema<"OnboardingRead">;
export type OnboardingStepRead = Schema<"OnboardingStepRead">;
export type BackendStep = Schema<"OnboardingStep">;

export interface TradeLane {
  product_category: Schema<"ProductCategory">;
  /** Optional HS chapter/heading the lane is about ("29", "0909"). */
  hs_prefix: string | null;
  destination_country: string;
  incoterm: Schema<"app__core__rules_constants__IncotermCode"> | null;
  transport_mode: Schema<"app__core__shipment_constants__TransportMode">;
}

export interface OnboardingApi {
  get(): Promise<Onboarding>;
  complete(step: BackendStep): Promise<Onboarding>;
  skip(step: BackendStep): Promise<Onboarding>;
  dismiss(): Promise<Onboarding>;
  restore(): Promise<Onboarding>;
}
