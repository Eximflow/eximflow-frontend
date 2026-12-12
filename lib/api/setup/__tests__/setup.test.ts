import { describe, expect, it } from "vitest";
import { hasMockOp, type OperationId } from "@/lib/api/core";
import { OPERATIONS } from "@/lib/api/operations.gen";
import { keysForEvent } from "@/lib/api/stream";
import { registerSetupDomains } from "@/lib/api/setup";

// MSG-02 (lib/api/messages) and TPL-01/02 (lib/api/documents) are served by the domains that own them.
const MINE = ["ONB-", "SET-", "IMX-", "TLY-", "FX-01", "AI-08"];

/** Owned elsewhere: /me and AI switches (F0 core). */
const OWNED_ELSEWHERE: readonly OperationId[] = [
  "me",
  "list_ai_features",
  "set_ai_feature",
  // called by the Windows Tally bridge, never by the web app
  "register_tally_bridge",
  "lease_tally_jobs",
  "report_tally_job",
];

const SECURITY = "kushalninjatech/eximflow-frontend#24";
const DRIVES = "kushalninjatech/eximflow-frontend#151";
const RESIDENCY = "kushalninjatech/eximflow-frontend#36";
const BANK_TARIFF = "Eximflow/eximflow-frontend#354";
/** No frontend ticket owns the domain yet. */
const UNTRACKED = "UNTRACKED";

/**
 * Operations in the contract whose mock lands with the ticket named here (operationId → ticket). Strict, like a
 * strict xfail: the test fails when one of these gets a mock, so the ticket that adds it removes its entries.
 */
const PENDING_MOCKS: Readonly<Partial<Record<OperationId, string>>> = {
  // SET-15 workspace sign-in policy
  get_workspace_security: SECURITY,
  update_workspace_security: SECURITY,
  // TODO(sync): master entries are new backend ops without a screen or mock yet
  list_master_entries: UNTRACKED,
  create_master_entry: UNTRACKED,
  update_master_entry: UNTRACKED,
  archive_master_entry: UNTRACKED,
  restore_master_entry: UNTRACKED,
  // TODO(sync): new backend ops (onboarding import, accounting, credits, Tally reviews) without a screen or mock yet
  accept_onboarding_proposal: UNTRACKED,
  accounting_oauth_callback: UNTRACKED,
  close_onboarding_import: UNTRACKED,
  connect_accounting: UNTRACKED,
  create_onboarding_import: UNTRACKED,
  decide_onboarding_proposals: UNTRACKED,
  disconnect_accounting: UNTRACKED,
  edit_onboarding_proposal: UNTRACKED,
  get_accounting_mappings: UNTRACKED,
  get_accounting_status: UNTRACKED,
  get_credit_request: UNTRACKED,
  get_credit_status: UNTRACKED,
  get_credits: UNTRACKED,
  get_onboarding_file_content: UNTRACKED,
  get_onboarding_import: UNTRACKED,
  get_onboarding_proposal: UNTRACKED,
  list_accounting_options: UNTRACKED,
  list_accounting_sync_log: UNTRACKED,
  list_credit_ledger: UNTRACKED,
  list_onboarding_files: UNTRACKED,
  list_onboarding_imports: UNTRACKED,
  list_onboarding_proposals: UNTRACKED,
  list_template_candidates: UNTRACKED,
  reject_onboarding_proposal: UNTRACKED,
  request_credits: UNTRACKED,
  retry_accounting_sync_item: UNTRACKED,
  set_accounting_mappings: UNTRACKED,
  sync_tally_now: UNTRACKED,
  upload_onboarding_files: UNTRACKED,
  // TODO(sync): BE #266 bank statement CSV column rule per account: no screen or mock yet
  set_bank_account_statement_rule: UNTRACKED,
  preview_bank_account_statement_rule: UNTRACKED,
  delete_bank_account_statement_rule: UNTRACKED,
  // drives (connect, browse, update)
  browse_drive: DRIVES,
  connect_drive: DRIVES,
  disconnect_drive: DRIVES,
  list_drives: DRIVES,
  update_drive: DRIVES,
  // data residency
  get_country_pack_residency: RESIDENCY,
  // SET-04 agreed bank charge tariff per account (bank charges above tariff)
  list_charge_tariffs: BANK_TARIFF,
  create_charge_tariff: BANK_TARIFF,
  archive_charge_tariff: BANK_TARIFF,
  // TODO(sync): BE #880 ICEGATE refund-account validation status: no screen or mock yet
  list_refund_account_rules: UNTRACKED,
  set_bank_account_refund_status: UNTRACKED,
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
