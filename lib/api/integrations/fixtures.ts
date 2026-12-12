import { DAY, fromNow, HOUR, MIN } from "@/lib/api/core/mock";
import { fixtureId } from "@/lib/api/setup/mock-kit";
import type { Connection, ProviderStatus } from "./logic";

const conn = (n: number, provider: Connection["provider"], c: Partial<Connection>): Connection => ({
  id: fixtureId(50, n),
  provider,
  status: "active",
  health: "ok",
  account_address: null,
  connected_at: fromNow(-120 * DAY),
  created_at: fromNow(-120 * DAY),
  disconnected_at: null,
  error_count: 0,
  last_error: null,
  last_event_at: fromNow(-6 * MIN),
  last_sync_at: fromNow(-4 * MIN),
  ...c,
});

export function providerFixtures(): ProviderStatus[] {
  return [
    { provider: "gmail", label: "Gmail", description: "Read and send email from a Google Workspace or Gmail mailbox.", available: true, connected: true, connections: [conn(1, "gmail", { account_address: "exports@demo-exports.example" }), conn(2, "gmail", { account_address: "docs@demo-exports.example", health: "degraded", error_count: 2, last_error: "Google asked to confirm access again.", last_sync_at: fromNow(-3 * HOUR) })] },
    { provider: "outlook", label: "Outlook", description: "Read and send email from a Microsoft 365 or Outlook mailbox.", available: true, connected: false, connections: [] },
    { provider: "whatsapp", label: "WhatsApp Business", description: "Receive messages sent or forwarded to your business number. WhatsApp can't read personal chats or groups: forward what matters to the business number.", available: true, connected: true, connections: [conn(3, "whatsapp", { account_address: "+91 22 4000 1800", connected_at: fromNow(-30 * DAY) })] },
  ];
}
