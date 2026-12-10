/**
 * CUS-02 "Draft note to broker": drafts the correction note for a returned checklist into Approvals (backend #702).
 * The note is a fixed template filled from the returned corrections (not AI-written); nothing reaches the broker
 * until a person approves it. Calling again returns the same approval (`created: false`).
 *
 * The generated operation id for `POST /shipments/{shipment_id}/customs-job/checklists/{version_no}/correction-note`
 * is `draft_checklist_correction_note` (the ticket expected `draft_customs_checklist_correction_note`).
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { callOp, defineMockOp } from "@/lib/api/core/ops";
import type { Schema } from "@/lib/api/core/typed";
import { customsMock } from "./mock";
import { conflict, notFound, requirePermission, run, unprocessable } from "./mock-support";

export type CorrectionNoteIn = Schema<"CorrectionNoteIn">;
export type CorrectionNote = Schema<"CorrectionNoteRead">;

/** Draft the note for `versionNo` of the shipment's checklist (optional closing line). */
export function draftCorrectionNote(shipmentId: string, versionNo: number, note?: string | null): Promise<CorrectionNote> {
  const body: CorrectionNoteIn = { note: note?.trim() || null };
  return callOp("draft_checklist_correction_note", { path: { shipment_id: shipmentId, version_no: versionNo }, body });
}

/** The note lands in Approvals (and the approvals counts), and the shipment's customs panel may move. */
export function useDraftCorrectionNote(shipmentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ versionNo, note }: { versionNo: number; note?: string | null }) => draftCorrectionNote(shipmentId, versionNo, note),
    onSettled: () => Promise.all([["shipments"], ["approvals"], ["me", "nav-counts"]].map((queryKey) => qc.invalidateQueries({ queryKey }))),
  });
}

/* ------------------------------------------------------------------ */
/* mock                                                                */
/* ------------------------------------------------------------------ */

const drafted = new Map<string, string>();

/** Forget the notes drafted in this session (tests). */
export function resetCorrectionNotes(): void {
  drafted.clear();
}

async function mockDraft(shipmentId: string, versionNo: number): Promise<CorrectionNote> {
  requirePermission("trade:write");
  const j = await customsMock.job(shipmentId);
  return run(() => {
    const checklist = j.checklists.find((c) => c.version_no === versionNo);
    if (!j.id || !checklist) notFound("Checklist version not found.");
    if (checklist.status !== "returned") conflict("Return the checklist first.", "checklist_not_returned", { status: checklist.status });
    if (!j.broker_id) unprocessable("Add the customs broker to the job first.", "broker_missing");
    const key = `${shipmentId}:${versionNo}`;
    const existing = drafted.get(key);
    const approvalId = existing ?? crypto.randomUUID();
    drafted.set(key, approvalId);
    return { approval_id: approvalId, route: "require_approval", route_reason: "no_policy", status: "pending", recipient_party_id: j.broker_id, channel: "email", created: !existing } satisfies CorrectionNote;
  });
}

let registered = false;

/** Answer the correction-note operation in mock mode. Idempotent. */
export function registerCorrectionNoteMockOps(): void {
  if (registered) return;
  registered = true;
  defineMockOp("draft_checklist_correction_note", ({ path }) => mockDraft(path!.shipment_id, path!.version_no));
}
