import { describe, expect, it } from "vitest";
import { hasMockOp, type OperationId } from "@/lib/api/core";
import { OPERATIONS } from "@/lib/api/operations.gen";
import { keysForEvent } from "@/lib/api/stream";
import { registerSetupDomains } from "@/lib/api/setup";

// MSG-02 (lib/api/messages) and TPL-01/02 (lib/api/documents) are served by the domains that own them.
const MINE = ["ONB-", "SET-", "IMX-", "TLY-", "FX-01", "AI-08"];

/** Owned elsewhere: /me and AI switches (F0 core). */
const OWNED_ELSEWHERE: readonly OperationId[] = ["me", "list_ai_features", "set_ai_feature"];

const ROLES = "kushalninjatech/eximflow-frontend#18";
const LOCATIONS = "kushalninjatech/eximflow-frontend#17";
const TALLY = "kushalninjatech/eximflow-frontend#23";
const SECURITY = "kushalninjatech/eximflow-frontend#24";
const ONBOARDING = "kushalninjatech/eximflow-frontend#29";
const DRIVES = "kushalninjatech/eximflow-frontend#151";
const RESIDENCY = "kushalninjatech/eximflow-frontend#36";
/** No frontend ticket owns the domain yet. */
const UNTRACKED = "UNTRACKED";

/**
 * Operations in the contract whose mock lands with the ticket named here (operationId → ticket). Strict, like a
 * strict xfail: the test fails when one of these gets a mock, so the ticket that adds it removes its entries.
 */
const PENDING_MOCKS: Readonly<Partial<Record<OperationId, string>>> = {
  // SET-07 custom roles and the permission catalogue they pick from
  get_custom_role: ROLES,
  create_custom_role: ROLES,
  update_custom_role: ROLES,
  archive_custom_role: ROLES,
  get_access_catalogue: ROLES,
  // SET-05 branches and locations
  list_locations: LOCATIONS,
  get_location: LOCATIONS,
  create_location: LOCATIONS,
  update_location: LOCATIONS,
  delete_location: LOCATIONS,
  // TLY-01 Tally (the screen and the desktop bridge's calls)
  get_tally_status: TALLY,
  get_tally_mappings: TALLY,
  set_tally_mappings: TALLY,
  list_tally_sync_log: TALLY,
  get_tally_sync_item: TALLY,
  retry_tally_sync_item: TALLY,
  refresh_tally_masters: TALLY,
  list_tally_bridge_keys: TALLY,
  create_tally_bridge_key: TALLY,
  rotate_tally_bridge_key: TALLY,
  revoke_tally_bridge_key: TALLY,
  register_tally_bridge: TALLY,
  lease_tally_jobs: TALLY,
  report_tally_job: TALLY,
  // SET-15 workspace sign-in policy
  get_workspace_security: SECURITY,
  update_workspace_security: SECURITY,
  // ONB-01…07 onboarding progress
  get_onboarding: ONBOARDING,
  complete_onboarding_step: ONBOARDING,
  skip_onboarding_step: ONBOARDING,
  // SET-19 API keys
  list_api_keys: UNTRACKED,
  get_api_key: UNTRACKED,
  create_api_key: UNTRACKED,
  update_api_key: UNTRACKED,
  rotate_api_key: UNTRACKED,
  revoke_api_key: UNTRACKED,
  list_api_key_requests: UNTRACKED,
  list_api_scopes: UNTRACKED,
  // SET-18 entities (and SET-06 member entities)
  list_entities: UNTRACKED,
  get_entity: UNTRACKED,
  create_entity: UNTRACKED,
  update_entity: UNTRACKED,
  delete_entity: UNTRACKED,
  get_group_summary: UNTRACKED,
  list_intercompany_links: UNTRACKED,
  list_entity_numbering_series: UNTRACKED,
  put_entity_numbering_series: UNTRACKED,
  get_member_entities: UNTRACKED,
  put_member_entities: UNTRACKED,
  // SET-20 webhooks
  list_webhook_subscriptions: UNTRACKED,
  get_webhook_subscription: UNTRACKED,
  create_webhook_subscription: UNTRACKED,
  update_webhook_subscription: UNTRACKED,
  archive_webhook_subscription: UNTRACKED,
  enable_webhook_subscription: UNTRACKED,
  disable_webhook_subscription: UNTRACKED,
  rotate_webhook_secret: UNTRACKED,
  test_webhook_subscription: UNTRACKED,
  list_webhook_deliveries: UNTRACKED,
  get_webhook_delivery: UNTRACKED,
  redeliver_webhook: UNTRACKED,
  list_webhook_events: UNTRACKED,
  // SET-01 purchasing settings
  get_purchasing_settings: UNTRACKED,
  set_purchasing_settings: UNTRACKED,
  // TODO(sync): master entries + getting-started dismiss/restore are new backend ops without a screen or mock yet
  list_master_entries: UNTRACKED,
  create_master_entry: UNTRACKED,
  update_master_entry: UNTRACKED,
  archive_master_entry: UNTRACKED,
  restore_master_entry: UNTRACKED,
  dismiss_getting_started: UNTRACKED,
  restore_getting_started: UNTRACKED,
  // drives (connect, browse, update)
  browse_drive: DRIVES,
  connect_drive: DRIVES,
  disconnect_drive: DRIVES,
  list_drives: DRIVES,
  update_drive: DRIVES,
  // data residency
  get_workspace_residency: RESIDENCY,
  get_country_pack_residency: RESIDENCY,
  // FX-01 realised FX
  payments_realised_fx: UNTRACKED,
};

function screenTagged(): OperationId[] {
  return Object.entries(OPERATIONS)
    .filter(([, meta]) => (meta[3] as readonly string[]).some((s) => MINE.some((p) => s.startsWith(p))))
    .map(([id]) => id as OperationId);
}

const pending = Object.keys(PENDING_MOCKS) as OperationId[];

describe("setup domains", () => {
  it("serve every operation tagged with our screens in mock mode", () => {
    registerSetupDomains();
    const missing = screenTagged().filter((id) => !hasMockOp(id));
    expect(missing.filter((id) => !OWNED_ELSEWHERE.includes(id) && !pending.includes(id))).toEqual([]);
  });
  it("lists as pending only screen-tagged operations of the contract", () => {
    const ours = screenTagged();
    expect(pending.filter((id) => !ours.includes(id))).toEqual([]);
    expect(pending.filter((id) => OWNED_ELSEWHERE.includes(id))).toEqual([]);
  });
  it("lists as pending only operations still without a mock (remove the entry when its mock lands)", () => {
    registerSetupDomains();
    expect(pending.filter((id) => hasMockOp(id))).toEqual([]);
  });
  it("refetch our domains on live events", () => {
    registerSetupDomains();
    expect(keysForEvent({ id: "1", type: "registration.expired", payload: {} })).toContainEqual(["registrations"]);
    expect(keysForEvent({ id: "2", type: "workspace.export_ready", payload: {} })).toContainEqual(["workspace", "list_data_requests"]);
  });
});
