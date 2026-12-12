/**
 * Mock adapter for money at risk (HOM-04): the backend's permission rules (`finance:read` for the list,
 * `finance:write` for "check again") over the synthetic fixture. A refresh answers with the same shape and a new
 * `generated_at`.
 */
import { defineMockOp } from "@/lib/api/core/ops";
import { HOUR } from "@/lib/api/core/mock";
import { mockAiFeatures } from "@/lib/api/me/mock"; // #248
import { PICKER_CONTACTS, PICKER_PARTIES, type ContactRead, type PartyRead } from "@/lib/api/reference/fixtures"; // #248
import { act, nowIso, problem, requirePermission } from "@/lib/api/setup/mock-kit";
import type { MoneyAtRiskApi } from "./api";
import type { MoneyAtRiskDraftResult } from "./types"; // #248
import { moneyAtRiskFixture } from "./fixtures";

let checkedAt: string | null = null;
const lastChecked = () => (checkedAt ??= new Date(Date.now() - 3 * HOUR).toISOString());

/** Back to the first-load state (tests). */
export function resetMoneyAtRiskMock(): void {
  checkedAt = null;
  drafts.length = 0; // #248
}

// --- #248 (marked block): drafts made in this session (module state), newest last. Nothing is sent. ---
export interface MockDraft {
  item_key: string;
  party_id: string;
  contact_id: string;
  channel: "email" | "whatsapp";
  note: string | null;
  approval_id: string;
}
const drafts: MockDraft[] = [];
/** The party's contacts in the demo; a party the demo has no contact rows for has one general email address. */
export function mockDraftContacts(partyId: string): ContactRead[] {
  const rows = PICKER_CONTACTS.filter((c) => c.party_id === partyId && !c.archived_at);
  if (rows.length) return rows;
  return [{ id: `con_general_${partyId}`, party_id: partyId, name: "Accounts", title: null, email: `accounts@${partyId.replace(/^pty_/, "")}.example`, phone: null, whatsapp: null, preferred_channel: "email", language: null, is_primary: true, notes: null, archived_at: null } as ContactRead];
}
/** What the draft dialog needs about the recipient: the party's preferred channel and its contacts. */
export function mockDraftRecipient(partyId: string): { preferred_channel: PartyRead["preferred_channel"]; contacts: ContactRead[] } {
  return { preferred_channel: PICKER_PARTIES.find((p) => p.id === partyId)?.preferred_channel ?? null, contacts: mockDraftContacts(partyId) };
}
export const mockMoneyAtRiskDrafts = (): readonly MockDraft[] => drafts;

export const moneyAtRiskMock: MoneyAtRiskApi = {
  list: ({ kinds = [], order } = {}) => // #248 (order)
    act(() => {
      requirePermission("finance:read");
      return moneyAtRiskFixture(kinds, lastChecked(), order); // #248
    }),
  refresh: (kinds = []) =>
    act(() => {
      requirePermission("finance:write");
      checkedAt = nowIso();
      return moneyAtRiskFixture(kinds, checkedAt);
    }),
  // The backend's check order: permission, the item is still live, the party is live, a contact has the channel.
  draft: (itemKey, body) =>
    act((): MoneyAtRiskDraftResult => {
      requirePermission("finance:write");
      if (!moneyAtRiskFixture().items.some((i) => i.key === itemKey)) {
        throw problem(404, "This item is no longer at risk.", { code: "item_not_found" });
      }
      const party = PICKER_PARTIES.find((p) => p.id === body.party_id);
      if (!party || party.archived_at) throw problem(422, "This party is not available.", { code: "party_unavailable" });
      const name = party.display_name ?? party.legal_name;
      const channel = body.channel ?? (party.preferred_channel === "whatsapp" ? "whatsapp" : "email");
      const contact = mockDraftContacts(party.id).filter((c) => (channel === "email" ? c.email : c.whatsapp) && (!body.contact_id || c.id === body.contact_id))[0];
      if (!contact) throw problem(422, `${name} has no ${channel} contact.`, { code: "no_contact" });
      const line = moneyAtRiskFixture().items.find((i) => i.key === itemKey)!;
      const aiOn = mockAiFeatures().features.some((f) => f.key === "collections" && f.enabled);
      const approval_id = `e2480000-0000-4000-8000-${String(drafts.length + 1).padStart(12, "0")}`;
      drafts.push({ item_key: itemKey, party_id: party.id, contact_id: contact.id, channel, note: body.note || null, approval_id });
      return { approval_id, summary: `Message to ${name}: ${line.suggested_action.label} for ${line.subject.ref ?? line.kind_label}`, status: "pending", ai_drafted: aiOn };
    }),
};

export function registerMoneyAtRiskMockOps(): void {
  defineMockOp("money_at_risk", ({ query }) => moneyAtRiskMock.list({ kinds: query?.kind ?? [], order: query?.order }));
  defineMockOp("draft_money_at_risk", ({ path, body }) => moneyAtRiskMock.draft(path!.item_key, body!));
  defineMockOp("refresh_money_at_risk", ({ query }) => moneyAtRiskMock.refresh(query?.kind ?? []));
}
registerMoneyAtRiskMockOps();
