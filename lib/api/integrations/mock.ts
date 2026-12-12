import { defineMockOp } from "@/lib/api/core/ops";
import { act, audit, mockTable, mockUuid, nowIso, problem, requirePermission, respond } from "@/lib/api/setup/mock-kit";
import type { IntegrationsApi } from "./api";
import { providerFixtures } from "./fixtures";
import type { Connection, Integrations, Provider, ProviderStatus } from "./logic";

export const providersTable = mockTable(providerFixtures, "Integration", (p) => p.provider);

const ADDRESS: Record<Provider, string> = { gmail: "sales@demo-exports.example", outlook: "accounts@demo-exports.example", whatsapp: "+91 22 4000 1801" };

function view(): Integrations {
  return { providers: providersTable.all().map((p) => ({ ...p, connected: p.connections.some((c) => c.status === "active") })) };
}

function provider(key: Provider): ProviderStatus {
  return providersTable.find(key);
}

export const integrationsMock: IntegrationsApi = {
  list: () => respond(view()),
  connect: (key) =>
    act(() => {
      requirePermission("integrations:manage");
      const p = provider(key);
      if (!p.available) throw problem(400, "This connection isn't available yet. Contact support to turn it on.", { code: "not_configured" });
      const c: Connection = { id: mockUuid(), provider: key, status: "pending", health: "unknown", account_address: null, connected_at: null, created_at: nowIso(), disconnected_at: null, error_count: 0, last_error: null, last_event_at: null, last_sync_at: null };
      providersTable.put({ ...p, connections: [...p.connections, c] });
      audit({ subject_type: "integration", subject_id: c.id, action: "create", summary: `Started connecting ${p.label}` });
      return { connection_id: c.id, provider: key, status: "pending" as const, redirect_url: `/integrations?connected=${key}&connection=${c.id}` };
    }),
  sync: (key) =>
    act(() => {
      requirePermission("integrations:manage");
      const p = provider(key);
      const now = nowIso();
      const connections = p.connections.map((c) => {
        if (c.status === "disconnected") return c;
        if (c.status === "pending") {
          const taken = new Set(p.connections.map((x) => x.account_address));
          const address = taken.has(ADDRESS[key]) ? `ops+${p.connections.length}@demo-exports.example` : ADDRESS[key];
          audit({ subject_type: "integration", subject_id: c.id, action: "update", summary: `Connected ${p.label}` });
          return { ...c, status: "active" as const, health: "ok" as const, connected_at: now, last_sync_at: now, account_address: address };
        }
        return { ...c, last_sync_at: now, health: c.status === "error" ? c.health : ("ok" as const), last_error: c.status === "error" ? c.last_error : null };
      });
      providersTable.put({ ...p, connections });
      return view();
    }),
  disconnect: (key) =>
    act(() => {
      requirePermission("integrations:manage");
      const p = provider(key);
      const now = nowIso();
      if (!p.connections.some((c) => c.status !== "disconnected")) throw problem(409, "Connect this app first.", { code: "not_connected" });
      providersTable.put({ ...p, connections: p.connections.map((c) => (c.status === "disconnected" ? c : { ...c, status: "disconnected" as const, health: "unknown" as const, disconnected_at: now })) });
      audit({ subject_type: "integration", subject_id: null, action: "delete", summary: `Disconnected ${p.label}` });
    }),
};

export function registerIntegrationsMockOps(): void {
  defineMockOp("list_integrations", () => integrationsMock.list());
  defineMockOp("connect", ({ path }) => integrationsMock.connect(path!.provider));
  defineMockOp("sync", ({ path }) => integrationsMock.sync(path!.provider));
  defineMockOp("disconnect", async ({ path }) => {
    await integrationsMock.disconnect(path!.provider);
    return undefined as never;
  });
}
registerIntegrationsMockOps();
