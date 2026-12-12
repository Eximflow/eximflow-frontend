// Synthetic demo data only (CLAUDE.md rule 5). Times are relative to now.
import { DAY, HOUR, fromNow } from "@/lib/api/core/mock";
import { MOCK_MEMBERS, uid } from "@/lib/api/operations/mock-kit";
import { PARTY } from "@/lib/api/messages/seed";
import { ORDER_ID, SHIPMENT_ID } from "@/lib/api/inbox/seed";
import type { CaseCategory, CaseLink, CasePriority, CaseRead, CaseStatus } from "./types";

export const CASE_REF = (n: number) => `CASE-26-${String(n).padStart(4, "0")}`;
export const SEED_THREAD = { bl: uid("thr", 3), reclamo: uid("thr", 11) } as const;

const PARTY_NAME: Record<string, string> = {
  [PARTY.busan]: "Demo Textile Co.",
  [PARTY.monterrey]: "Distribuidora Monterrey SA de CV",
  [PARTY.rhein]: "Demo Chemie Handel GmbH",
  [PARTY.alSafa]: "Demo Al Safa Foodstuff",
  [PARTY.porto]: "Demo Porto Santos Bombas Ltda",
  [PARTY.osaka]: "Osaka Fine Foods KK",
};
export const partyOptionsSeed = () => Object.entries(PARTY_NAME).map(([value, label]) => ({ value, label }));
export const partyName = (id: string): string | null => PARTY_NAME[id] ?? null;

interface S {
  n: number;
  party: string;
  category: CaseCategory;
  priority: CasePriority;
  subject: string;
  description?: string;
  owner: number;
  status: CaseStatus;
  /** Hours from now the response is due (negative = overdue). */
  due: number;
  thread?: string;
  links?: [CaseLink["subject_type"], string, string][];
  note?: string;
  createdAgo: number;
}

const SEEDS: S[] = [
  { n: 1, party: PARTY.busan, category: "documents", priority: "high", subject: "BL draft consignee wrong", description: "The consignee on the BL draft v2 doesn't match the PO. Buyer asks for a corrected draft before the cut-off.", owner: 1, status: "open", due: 20, thread: SEED_THREAD.bl, links: [["shipment", SHIPMENT_ID.exp0409, "EXP-0409"]], createdAgo: 6 * HOUR },
  { n: 2, party: PARTY.monterrey, category: "quality", priority: "urgent", subject: "Moisture above spec on cumin seed", description: "Buyer reports moisture of 9.4% against a 8% limit on the last lot and asks for a credit or replacement.", owner: 0, status: "waiting_on_us", due: -5, thread: SEED_THREAD.reclamo, links: [["sales_order", ORDER_ID.so0244, "SO-26-0244"]], createdAgo: 2 * DAY },
  { n: 3, party: PARTY.alSafa, category: "payment", priority: "normal", subject: "Which invoice did the advance cover?", owner: 3, status: "waiting_on_party", due: 30, links: [], createdAgo: DAY },
  { n: 4, party: PARTY.rhein, category: "delivery", priority: "normal", subject: "Revised ETA for ethyl acetate drums", owner: 1, status: "open", due: 40, links: [["shipment", SHIPMENT_ID.exp0418, "EXP-0418"]], createdAgo: 3 * HOUR },
  { n: 5, party: PARTY.porto, category: "commercial", priority: "low", subject: "Price list for next quarter", owner: 3, status: "resolved", due: 90, links: [], note: "Sent the Q1 price list and confirmed the validity dates.", createdAgo: 5 * DAY },
  { n: 6, party: PARTY.osaka, category: "other", priority: "low", subject: "Change of consignee contact", owner: 1, status: "closed", due: 70, links: [], note: "Contact updated on the party record.", createdAgo: 9 * DAY },
];

export function casesSeed(): CaseRead[] {
  return SEEDS.map((s): CaseRead => {
    const owner = MOCK_MEMBERS[s.owner];
    const done = s.status === "resolved" || s.status === "closed";
    const links: CaseLink[] = [
      ...(s.thread ? [{ id: uid("cln", s.n * 10), subject_type: "message_thread", subject_id: s.thread, ref: null }] : []),
      ...(s.links ?? []).map(([type, id, ref], i) => ({ id: uid("cln", s.n * 10 + i + 1), subject_type: type, subject_id: id, ref })),
    ];
    return {
      id: uid("cas", s.n),
      ref: CASE_REF(s.n),
      party_id: s.party,
      party_name: partyName(s.party),
      category: s.category,
      priority: s.priority,
      subject: s.subject,
      description: s.description ?? null,
      owner_id: owner.id,
      owner_name: owner.name,
      source: s.thread ? "inbox" : "manual",
      message_thread_id: s.thread ?? null,
      status: s.status,
      resolution_note: s.note ?? null,
      due_at: fromNow(s.due * HOUR),
      resolved_at: done ? fromNow(-DAY) : null,
      closed_at: s.status === "closed" ? fromNow(-HOUR) : null,
      overdue: !done && s.due < 0,
      links,
      version: 1,
      archived_at: null,
      created_at: fromNow(-s.createdAgo),
      updated_at: fromNow(-s.createdAgo / 2),
    };
  });
}
