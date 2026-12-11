/**
 * Mock adapters for the session gates: /me, workspaces, AI features, country packs, registration types.
 * Answers as the demo person signed in now (lib/auth/demo.ts); mutations change in-memory state.
 */
import { defineMockOp, type OpResult } from "@/lib/api/core/ops";
import { mockError, mockResponse, fromNow, DAY } from "@/lib/api/core/mock";
import type { Schema } from "@/lib/api/core/typed";
import { listApprovals as listApprovalsMock } from "@/lib/api/approvals/mock/state";
import { currentDemo, DEMO_IDENTITIES, DEMO_WORKSPACES } from "@/lib/auth/demo";
import { ROLE_PERMISSIONS } from "@/lib/permissions-map";
import { mockDefaultEnabled, mockHomePack, mockPackDetails, mockRegistrationTypes } from "./packs-fixtures";

type AiFeatureKey = Schema<"AIFeature">;
type AiFeature = Schema<"AIFeatureRead">;

const AI_FEATURES: [AiFeatureKey, string, string, string][] = [
  ["smart_inbox", "Smart inbox", "Sorts incoming email and WhatsApp into the right trade and drafts replies.", "Sort messages into trades by hand from the Inbox."],
  ["document_reading", "Document reading", "Reads booking confirmations, invoices and BLs and fills the fields.", "Type the fields from the document yourself."],
  ["document_check", "Document check", "Cross-checks every document of a shipment against the order and the LC.", "Compare documents side by side in Document review."],
  ["document_drafting", "Document drafting", "Drafts invoices, packing lists and BL instructions from the shipment record.", "Generate documents from templates."],
  ["follow_ups", "Follow-ups", "Chases missing documents and replies from buyers, suppliers and forwarders.", "Send follow-ups yourself from the record."],
  ["freight_quotes", "Freight quotes", "Requests and compares freight quotes from your forwarders.", "Collect quotes by email and enter them."],
  ["live_tracking", "Live tracking", "Follows vessels and containers and updates ETAs.", "Update ETAs from the carrier's site."],
  ["collections", "Collections", "Reminds buyers of due and overdue invoices.", "Send reminders yourself from Money."],
  ["purser", "Purser", "Answers questions about your trades, with sources.", "Use search and reports."],
  ["memory", "Memory", "Remembers preferences per buyer and lane to suggest next time.", "Keep notes on the party."],
  ["skills", "Skills", "Reusable instructions the AI follows for your workspace.", "Follow your own checklists."],
  ["import_mapping", "Import mapping", "Maps columns of your spreadsheets to EximFlow fields.", "Map columns by hand in the import wizard."],
  ["form_drafts", "Draft with AI", "Fills a form from an email, a document or pasted text for you to check.", "Fill in the form yourself."],
  ["report_questions", "Questions answered as reports", "Answers a question by opening the right report with its filters set.", "Open the report and set its filters yourself."],
  // --- #239 onboarding import (off for the deployment until the accuracy gate passes, so the mock starts off too)
  ["onboarding_import", "Read old documents", "Reads your old invoices, packing lists and shipping bills and proposes your buyers, suppliers and products.", "Add your buyers, suppliers and products by hand, or upload a spreadsheet."],
  // --- end #239
];

/** Features that start off in the demo workspace (the deployment hasn't switched them on yet). */
const OFF_BY_DEFAULT: ReadonlySet<AiFeatureKey> = new Set<AiFeatureKey>(["onboarding_import"]);
const initialFeatures = () => new Map<AiFeatureKey, boolean>(AI_FEATURES.map(([k]) => [k, !OFF_BY_DEFAULT.has(k)]));

const state = {
  workspaceAi: true,
  features: initialFeatures(),
  /** Enabled packs per home pack (each demo workspace keeps its own). */
  enabledPacks: new Map<string, string[]>(),
  profile: new Map<string, { full_name?: string; phone?: string | null; timezone?: string | null; language?: string | null }>(),
};

function readEnvAiOff(): boolean {
  if (process.env.NEXT_PUBLIC_MOCK_AI === "off") return true;
  if (typeof document === "undefined") return false;
  return /(?:^|; )ef_mock_ai=off/.test(document.cookie);
}

/** Switch the whole workspace's AI on or off in mock mode (tests, the dev catalogue, "AI off" demos). */
export function setMockWorkspaceAi(enabled: boolean): void {
  state.workspaceAi = enabled;
}

/** Reset mock gate state (tests). */
export function resetMockGates(): void {
  state.workspaceAi = true;
  state.features = initialFeatures();
  state.enabledPacks.clear();
  state.profile.clear();
}

function who() {
  const d = currentDemo();
  if (!d) throw mockError(401, "Sign in to continue.", undefined, "Unauthenticated");
  const ws = DEMO_WORKSPACES.find((w) => w.org === d.org) ?? DEMO_WORKSPACES[0];
  return { ...d, ws };
}

function tenant(ws: (typeof DEMO_WORKSPACES)[number]): Schema<"TenantRead"> {
  return {
    id: ws.tenantId,
    name: ws.name,
    slug: ws.slug,
    legal_name: ws.legalName,
    trade_name: ws.name,
    country: ws.country,
    base_currency: ws.currency,
    timezone: ws.timezone,
    locale: ws.locale,
    fiscal_year_start_month: ws.fiscalYearStart,
    trade_roles: [...ws.tradeRoles] as Schema<"TenantRead">["trade_roles"],
    home_cell: ws.country === "IN" ? "ap-south-1" : "eu-central-1",
    created_at: fromNow(-180 * DAY),
    has_logo: false,
    has_letterhead: false,
    registered_address: null,
    signatories: [],
    require_two_factor: false,
  };
}

export function mockMe(): OpResult<"me"> {
  const { identity, ws } = who();
  const p = state.profile.get(identity.userId) ?? {};
  return {
    user_id: identity.userId,
    email: identity.email,
    full_name: p.full_name ?? identity.name,
    phone: p.phone ?? null,
    timezone: p.timezone ?? null,
    language: p.language ?? null,
    has_signature: false,
    early_access: false,
    role: identity.role,
    permissions: [...ROLE_PERMISSIONS[identity.role]],
    tenant: tenant(ws),
  };
}

/** Backend `AI_MODE_LABELS` and `SHADOW_FEATURES` (features whose jobs can run in shadow). The mock runs everything on or off. */
const MODE_LABELS: Record<AiFeature["mode"], string> = { off: "Off", shadow: "Measuring in the background", on: "On" };
const SHADOW_SUPPORTED: ReadonlySet<AiFeatureKey> = new Set<AiFeatureKey>(["smart_inbox", "document_reading", "follow_ups", "freight_quotes", "live_tracking", "collections"]);

function feature(key: AiFeatureKey, name: string, description: string, manual: string): AiFeature {
  const own = state.features.get(key) ?? true;
  const ws = state.workspaceAi && !readEnvAiOff();
  const reason: AiFeature["reason"] = !ws ? "ai_off_for_workspace" : !own ? "feature_off_for_workspace" : "on";
  const label = reason === "on" ? "On" : reason === "ai_off_for_workspace" ? "AI is off for this workspace" : `${name} is off for this workspace`;
  const mode = ws && own ? "on" : "off";
  return { key, name, description, manual, enabled: ws && own, mode, mode_label: MODE_LABELS[mode], reason, reason_label: label, deployment_enabled: true, deployment_mode: "on", workspace_enabled: own, workspace_mode: own ? "on" : "off", can_enable: true, shadow_supported: SHADOW_SUPPORTED.has(key), updated_at: null, updated_by: null };
}

export function mockAiFeatures(): OpResult<"list_ai_features"> {
  const ws = state.workspaceAi && !readEnvAiOff();
  return {
    enabled: ws,
    mode: ws ? "on" : "off",
    mode_label: MODE_LABELS[ws ? "on" : "off"],
    reason: ws ? "on" : "ai_off_for_workspace",
    reason_label: ws ? "On" : "AI is off for this workspace",
    deployment_enabled: true,
    deployment_mode: "on",
    workspace_enabled: ws,
    workspace_mode: ws ? "on" : "off",
    features: AI_FEATURES.map(([k, n, d, m]) => feature(k, n, d, m)),
  };
}

/** The workspace's home pack and enabled packs (follows the workspace switcher). */
function packState(): { home: string; enabled: string[] } {
  const home = mockHomePack();
  if (!state.enabledPacks.has(home)) state.enabledPacks.set(home, mockDefaultEnabled(home));
  return { home, enabled: state.enabledPacks.get(home)! };
}

let registered = false;

/** Registers the mock operations (idempotent; called on import of lib/api/me). */
export function registerMeMocks(): void {
  if (registered) return;
  registered = true;

  defineMockOp("me", () => mockResponse(mockMe()));

  defineMockOp("get_my_nav_counts", () => mockResponse({ approvals: listApprovalsMock({ status: "pending" }).counts.all, inbox: 14, tasks: 6 }));

  defineMockOp("update_me", ({ body }) => {
    const { identity } = who();
    const prev = state.profile.get(identity.userId) ?? {};
    const next = { ...prev, ...Object.fromEntries(Object.entries(body ?? {}).filter(([, v]) => v !== undefined)) };
    state.profile.set(identity.userId, next);
    const me = mockMe();
    return mockResponse({ user_id: me.user_id, email: me.email, full_name: me.full_name, phone: me.phone ?? null, timezone: me.timezone ?? null, language: me.language ?? null, has_signature: !!me.has_signature });
  });

  defineMockOp("list_my_workspaces", () => {
    const { identity, ws } = who();
    return mockResponse(
      DEMO_WORKSPACES.map((w) => ({ tenant_id: w.tenantId, name: w.name, slug: w.slug, external_org_id: w.org, country: w.country, role: identity.role, is_current: w.tenantId === ws.tenantId })),
    );
  });

  defineMockOp("list_ai_features", () => mockResponse(mockAiFeatures()));

  defineMockOp("set_ai_feature", ({ path, body }) => {
    const { identity } = who();
    if (!ROLE_PERMISSIONS[identity.role].includes("settings:manage")) throw mockError(403, "Only admins can switch AI features.");
    const key = path?.key as AiFeatureKey;
    const row = AI_FEATURES.find(([k]) => k === key);
    if (!row) throw mockError(404, "Unknown AI feature");
    state.features.set(key, !!body?.enabled);
    return mockResponse(mockAiFeatures());
  });

  defineMockOp("list_country_packs", () => {
    const { home, enabled } = packState();
    const items = mockPackDetails(enabled, home).map((d) => ({
      code: d.code,
      name: d.name,
      default_currency: d.default_currency,
      home: d.home,
      enabled: d.enabled,
      realises_proceeds: d.realises_proceeds,
      incentive_programmes: d.incentive_programmes,
      parameters: d.parameters,
      capabilities: d.capabilities,
      tier: d.tier,
      tier_label: d.tier_label,
      facts_verified: d.facts_verified,
      facts_to_verify: d.facts_to_verify,
    }));
    return mockResponse({ home, enabled: [...enabled], items });
  });

  defineMockOp("get_country_pack", ({ path }) => {
    const { home, enabled } = packState();
    const d = mockPackDetails(enabled, home).find((p) => p.code === String(path?.code).toUpperCase());
    if (!d) throw mockError(404, "No pack for that country yet.");
    return mockResponse(d);
  });

  defineMockOp("set_workspace_country_packs", ({ body }) => {
    const b = (body ?? {}) as { enabled?: string[] };
    const { home } = packState();
    if (b.enabled) state.enabledPacks.set(home, [...new Set([home, ...b.enabled])]);
    return mockResponse({ home, enabled: [...packState().enabled], items: [] } as never);
  });

  defineMockOp("list_registration_types", ({ query }) => {
    const country = String(query?.country ?? "IN").toUpperCase();
    return mockResponse({ country, pack: country, types: mockRegistrationTypes(country) });
  });
}

export { DEMO_IDENTITIES };
