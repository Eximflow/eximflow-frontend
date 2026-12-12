"use client";

/**
 * History (W-06): field-level audit trail of one record. `GET /audit?subject_type=&subject_id=&actor_id=`.
 * AI changes carry `actor_type: "ai"` and `ai_run_id` (link to the run). Masked fields (costs) say so.
 */
import { DAY, HOUR, MIN, defineMockOp, fromNow, hasMockOp, mockPage, mockResponse } from "@/lib/api/core";
import { useInfiniteOp } from "@/lib/api/core/hooks";
import type { Subject } from "@/lib/api/core/keys";
import type { Schema } from "@/lib/api/core/typed";
import { demoPerson } from "@/lib/auth/demo-person";

export type AuditEntry = Schema<"AuditEntryRead">;
export type FieldChange = Schema<"FieldChangeRead">;
export type ActorType = Schema<"ActorType">;

/** People named in the demo trail (ids → names); the real UI resolves ids through workspace members. */
export const demoPeople = (): Record<string, string> => ({
  [demoPerson().id]: demoPerson().name,
  usr_demo_arjun: "Arjun Mehta",
  usr_demo_sofia: "Sofia Lindqvist",
  usr_demo_kwame: "Kwame Mensah",
});

type ChangeIn = Omit<FieldChange, "masked"> & { masked?: boolean };
const fc = (field: string, label: string, old: unknown, next: unknown): FieldChange => ({ field, label, old, new: next, masked: false });

const extra = new Map<string, AuditEntry[]>();
let seq = 0;

function entry(subject: Subject, ago: number, actor: string | null, actor_type: ActorType, action: string, summary: string | null, changes: ChangeIn[], ai_run_id: string | null = null): AuditEntry {
  const diffs: FieldChange[] = changes.map((c) => ({ ...c, masked: c.masked ?? false }));
  seq += 1;
  return {
    id: `aud_mock_${subject.id}_${seq}`,
    subject_type: subject.type,
    subject_id: subject.id,
    actor_id: actor,
    actor_type,
    action,
    summary,
    diffs,
    changes: Object.fromEntries(diffs.map((d) => [d.field, [d.old, d.new]])),
    ai_run_id,
    created_at: fromNow(-ago),
  };
}

/** A believable trail for any record, newest first. */
function seedFor(subject: Subject): AuditEntry[] {
  return [
    entry(subject, 25 * MIN, "usr_demo_arjun", "human", "update", null, [
      fc("incoterm", "Incoterm", "FOB", "CIF"),
      fc("due", "Due", "2026-12-18", "2026-12-22"),
    ]),
    entry(subject, 3 * HOUR, null, "ai", "update", "Document reading filled 3 fields from the buyer's purchase order", [
      fc("buyer_po", "Buyer PO", null, "PO-88213"),
      fc("pod", "Port of discharge", null, "DEHAM"),
      fc("payment_terms", "Payment terms", null, "30 days after B/L"),
    ], "run_mock_7d21"),
    entry(subject, 26 * HOUR, demoPerson().id, "human", "update", null, [
      fc("status", "Status", "Draft", "Confirmed"),
      { field: "unit_cost", label: "Unit cost", masked: true },
    ]),
    entry(subject, 2 * DAY, null, "system", "update", "Exchange rate refreshed", [fc("fx_rate", "Rate to USD", "1.0811", "1.0840")]),
    entry(subject, 4 * DAY, "usr_demo_sofia", "human", "create", "Created from quotation QT-26-0118", []),
  ];
}

/** A domain's own demo trail for its subject type (real field names), instead of the generic one. */
export type AuditSeeder = (
  subject: Subject,
  make: (ago: number, actor: string | null, actor_type: ActorType, action: string, summary: string | null, changes: ChangeIn[], ai_run_id?: string | null) => AuditEntry,
) => AuditEntry[] | null;
const seeders = new Map<Subject["type"], AuditSeeder>();
export function seedAuditMockFor(type: Subject["type"], seeder: AuditSeeder) {
  seeders.set(type, seeder);
}

const seeded = new Map<string, AuditEntry[]>();
function trail(subject: Subject): AuditEntry[] {
  const k = `${subject.type}:${subject.id}`;
  if (!seeded.has(k)) seeded.set(k, seeders.get(subject.type)?.(subject, (...a) => entry(subject, ...a)) ?? seedFor(subject));
  return [...(extra.get(k) ?? []), ...seeded.get(k)!];
}

/** Mock writes call this so the History drawer shows them. */
export function recordAuditMock(subject: Subject, diffs: ChangeIn[], opts: { actor?: string; actor_type?: ActorType; summary?: string | null; action?: string } = {}) {
  const k = `${subject.type}:${subject.id}`;
  extra.set(k, [entry(subject, 0, opts.actor ?? demoPerson().id, opts.actor_type ?? "human", opts.action ?? "update", opts.summary ?? null, diffs), ...(extra.get(k) ?? [])]);
}

if (!hasMockOp("audit_log"))
  defineMockOp("audit_log", ({ query }) => {
    if (!query?.subject_type || !query.subject_id) return mockResponse(mockPage([], {}));
    const rows = trail({ type: query.subject_type as Subject["type"], id: query.subject_id }).filter((e) => !query.actor_id || e.actor_id === query.actor_id);
    return mockResponse(mockPage(rows, { cursor: query.cursor, limit: query.limit ?? 20 }));
  });

export function resetAuditMock() {
  extra.clear();
  seeded.clear();
}

export function useAudit(subject: Subject, opts: { actorId?: string | null; enabled?: boolean } = {}) {
  return useInfiniteOp("audit_log", { query: { subject_type: subject.type, subject_id: subject.id, actor_id: opts.actorId ?? undefined } }, { enabled: opts.enabled, limit: 20 });
}
