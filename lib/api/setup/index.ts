/**
 * Setup domains (settings, onboarding, data in/out): import this once (the settings, onboarding and
 * integrations layouts do) to register every domain's mock operations and the live-update rules.
 *
 *   import { registerSetupDomains } from "@/lib/api/setup";
 *   registerSetupDomains();
 */
import "@/lib/api/workspace/mock";
import "@/lib/api/registrations/mock";
import "@/lib/api/bank-accounts/mock";
import "@/lib/api/bank-accounts/tariffs"; // SET-04 agreed bank charges (#364)
import "@/lib/api/members/mock";
import "@/lib/api/roles/mock";
import "@/lib/api/approval-limits/mock";
import "@/lib/api/numbering/mock";
import "@/lib/api/entities/mock";
import "@/lib/api/payment-terms/mock";
import "@/lib/api/locations/mock";
import "@/lib/api/master-lists/mock";
import "@/lib/api/places/mock"; // GET /places (BE #895)
import "@/lib/api/fx-rates/mock";
import "@/lib/api/country-packs/mock";
import "@/lib/api/rule-packs/mock";
import "@/lib/api/integrations/mock";
import "@/lib/api/tally/mock";
import "@/lib/api/data-imports/mock";
import "@/lib/api/data-exports/mock";
import "@/lib/api/workspace-audit/mock";
import "@/lib/api/security/mock";
import "@/lib/api/billing/mock";
import "@/lib/api/onboarding/mock";
import "@/lib/api/api-keys/mock"; // SET-19 API keys (#165)
import "@/lib/api/webhooks/mock"; // SET-20 webhooks (#167)
import "@/lib/api/purchasing-settings/mock"; // SET-01 purchasing settings (#168)
import "@/lib/api/e-invoicing/mock"; // SET-03 e-invoicing scope per entity (#35)
import "@/lib/api/holidays/mock"; // SET-21 business days and holidays (#35)
import { registerSetupStreamRules } from "./stream";

export { resetSetupMocks, setMockActor, mockActor } from "./mock-kit";

let done = false;

/** Idempotent: mock operations register on import; this adds the stream rules once. */
export function registerSetupDomains(): void {
  if (done) return;
  done = true;
  registerSetupStreamRules();
}
