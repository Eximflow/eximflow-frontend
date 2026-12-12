/** Synthetic MCP grants, partner connections, agent endpoints and a call log. */
import { DAY, HOUR, MIN, fromNow } from "@/lib/api/core/mock";
import { fixtureUuid } from "@/lib/api/ai-admin/ids";
import { PARTIES, PEOPLE } from "@/lib/api/ai-admin/world";
import type { AgentEndpoint, ExternalLogEntry, McpGrant, PartnerConnection, PartnerTool } from "./types";

export const MEMBERS = [
  { ...PEOPLE[0], role: "owner" },
  { ...PEOPLE[1], role: "operations" },
  { ...PEOPLE[2], role: "sales" },
  { ...PEOPLE[3], role: "viewer" },
];

export function grantsFixture(): McpGrant[] {
  const g = (n: number, o: Partial<McpGrant> & Pick<McpGrant, "client_name" | "member" | "scopes">): McpGrant => ({
    id: fixtureUuid("6a", n),
    version: 1,
    client_id: `client_${n.toString(36).padStart(6, "0")}`,
    status: "active",
    rate_limit_per_minute: 60,
    calls_30d: 0,
    created_at: fromNow(-(20 + n) * DAY),
    updated_at: fromNow(-(10 + n) * DAY),
    last_used_at: fromNow(-n * HOUR),
    revoked_at: null,
    archived_at: null,
    ...o,
  });
  return [
    g(1, { client_name: "Claude Desktop", member: MEMBERS[0], scopes: ["mcp:read", "mcp:draft"], calls_30d: 1240 }),
    g(2, { client_name: "Ops team assistant", member: MEMBERS[1], scopes: ["mcp:read"], calls_30d: 312, rate_limit_per_minute: 30 }),
    g(3, { client_name: "Sales copilot (Lisbon office)", member: MEMBERS[2], scopes: ["mcp:read", "mcp:draft"], calls_30d: 87, last_used_at: fromNow(-3 * DAY) }),
    g(4, { client_name: "Old reporting script", member: MEMBERS[3], scopes: ["mcp:read"], status: "revoked", revoked_at: fromNow(-15 * DAY), last_used_at: fromNow(-16 * DAY), calls_30d: 0 }),
  ];
}

const tool = (name: string, description: string, kind: PartnerTool["kind"], allowed: boolean, hash: string, approved: string | null = allowed ? hash : null): PartnerTool => ({ name, description, kind, allowed, schema_hash: hash, approved_hash: approved });

/** The tools a newly authorised partner server offers (mock discovery). */
export function discoveredTools(): PartnerTool[] {
  return [
    tool("get_booking_status", "Booking status and cut-offs for a booking number", "read", false, "b1f0c2d3"),
    tool("list_sailings", "Upcoming sailings between two ports", "read", false, "a7e19c44"),
    tool("create_booking", "Create a booking request", "write", false, "c0ffee11"),
  ];
}

export function partnersFixture(): PartnerConnection[] {
  const kestrel = PARTIES.find((p) => p.name.startsWith("Demo Kestrel"))!;
  const atlas = PARTIES.find((p) => p.name.startsWith("Demo Atlas"))!;
  const sahyadri = PARTIES.find((p) => p.name.startsWith("Demo Sahyadri"))!;
  const party = (p: (typeof PARTIES)[number]) => ({ id: p.id, name: p.name, country: p.country, role: p.role });
  return [
    {
      id: fixtureUuid("6b", 1),
      version: 3,
      party: party(kestrel),
      server_url: "https://mcp.kestrel-freight.example/v1",
      status: "active",
      tools: [
        tool("get_booking_status", "Booking status and cut-offs for a booking number", "read", true, "b1f0c2d3"),
        tool("get_container_events", "Container milestones from the forwarder", "read", true, "9d0e7a11"),
        tool("quote_rates", "Spot rates between two ports", "read", false, "4c5d6e7f"),
        tool("submit_shipping_instructions", "Send SI to the forwarder", "write", false, "77aa88bb"),
      ],
      connected_at: fromNow(-40 * DAY),
      last_sync_at: fromNow(-25 * MIN),
      last_error: null,
      pending_outbox: 0,
      updated_at: fromNow(-2 * DAY),
      archived_at: null,
    },
    {
      id: fixtureUuid("6b", 2),
      version: 5,
      party: party(atlas),
      server_url: "https://mcp.atlas-logistics.example/v2",
      status: "needs_review",
      tools: [
        tool("track_shipment", "Shipment tracking by house bill", "read", true, "1a2b3c4d-v2", "1a2b3c4d"),
        tool("list_documents", "Documents held for a shipment", "read", true, "5e6f7a8b"),
        tool("cancel_booking", "Cancel a booking", "write", false, "deadbeef"),
      ],
      connected_at: fromNow(-90 * DAY),
      last_sync_at: fromNow(-3 * HOUR),
      last_error: null,
      pending_outbox: 2,
      updated_at: fromNow(-3 * HOUR),
      archived_at: null,
    },
    {
      id: fixtureUuid("6b", 3),
      version: 1,
      party: party(sahyadri),
      server_url: "https://mcp.sahyadri-agro.example",
      status: "pending_auth",
      tools: [],
      connected_at: fromNow(-1 * DAY),
      last_sync_at: null,
      last_error: null,
      pending_outbox: 0,
      updated_at: fromNow(-1 * DAY),
      archived_at: null,
    },
  ];
}

export function endpointsFixture(): AgentEndpoint[] {
  const p = (name: string) => PARTIES.find((x) => x.name === name)!;
  const e = (n: number, partyName: string, o: Partial<AgentEndpoint>): AgentEndpoint => {
    const party = p(partyName);
    return {
      id: fixtureUuid("6c", n),
      version: 1,
      party: { id: party.id, name: party.name, country: party.country, domain: party.domain },
      card_url: `https://assist.${party.domain}/.well-known/a2a-card.json`,
      card_domain: `assist.${party.domain}`,
      signature_valid: true,
      status: "unverified",
      accepted_skills: ["request_quotation", "shipment_status", "document_request"],
      verified_by: null,
      verified_at: null,
      reject_reason: null,
      last_task_at: null,
      tasks_30d: 0,
      updated_at: fromNow(-n * DAY),
      archived_at: null,
      ...o,
    };
  };
  return [
    e(1, "Demo Rheinfeld Chemie GmbH", { status: "verified", verified_by: PEOPLE[0], verified_at: fromNow(-30 * DAY), last_task_at: fromNow(-5 * HOUR), tasks_30d: 46, accepted_skills: ["shipment_status", "document_request"] }),
    e(2, "Demo Harbor Lane Foods Inc.", {}),
    e(3, "Mekong Spice Co.", { card_domain: "mekong-procure.example", card_url: "https://mekong-procure.example/.well-known/a2a-card.json" }),
    e(4, "Demo Sertão Alimentos Ltda", { signature_valid: false }),
  ];
}

export function logsFixture(): ExternalLogEntry[] {
  const out: ExternalLogEntry[] = [];
  const add = (n: number, o: Omit<ExternalLogEntry, "id" | "at"> & { minutesAgo: number }) => {
    const { minutesAgo, ...rest } = o;
    out.push({ id: fixtureUuid("6d", n), at: fromNow(-minutesAgo * MIN), ...rest });
  };
  const g1 = fixtureUuid("6a", 1);
  const g2 = fixtureUuid("6a", 2);
  const k = fixtureUuid("6b", 1);
  const a = fixtureUuid("6b", 2);
  const r = fixtureUuid("6c", 1);
  let n = 0;
  for (let i = 0; i < 18; i++) add(++n, { connector_type: "mcp_grant", connector_id: g1, connector_label: "Claude Desktop", direction: "in", operation: ["list_cutoffs", "get_shipment", "search_shipments", "draft_message"][i % 4], status: i === 7 ? "rate_limited" : "ok", duration_ms: 180 + ((i * 53) % 400), detail: i === 7 ? "Over 60 calls a minute" : null, minutesAgo: 12 + i * 37 });
  for (let i = 0; i < 6; i++) add(++n, { connector_type: "mcp_grant", connector_id: g2, connector_label: "Ops team assistant", direction: "in", operation: i === 2 ? "search_messages" : "get_shipment", status: i === 2 ? "denied" : "ok", duration_ms: 210 + i * 30, detail: i === 2 ? "Needs mcp:read_external_content" : null, minutesAgo: 30 + i * 90 });
  for (let i = 0; i < 8; i++) add(++n, { connector_type: "partner", connector_id: k, connector_label: "Demo Kestrel Freight Forwarding", direction: "out", operation: i % 2 ? "get_container_events" : "get_booking_status", status: i === 5 ? "error" : "ok", duration_ms: 420 + i * 70, detail: i === 5 ? "Partner server answered 502" : null, minutesAgo: 25 + i * 120 });
  add(++n, { connector_type: "partner", connector_id: a, connector_label: "Demo Atlas Global Logistics", direction: "out", operation: "track_shipment", status: "blocked", duration_ms: 3, detail: "Schema changed since approval; disabled until a person re-approves", minutesAgo: 180 });
  for (let i = 0; i < 4; i++) add(++n, { connector_type: "a2a", connector_id: r, connector_label: "Demo Rheinfeld Chemie GmbH", direction: "in", operation: i === 3 ? "request_quotation" : "shipment_status", status: "ok", duration_ms: 640 + i * 100, detail: i === 3 ? "Became an enquiry in the inbox" : null, minutesAgo: 300 + i * 600 });
  return out.sort((x, y) => Date.parse(y.at) - Date.parse(x.at));
}
