import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { DraftReviewDialog } from "@/components/ai";
import type { AiDraft } from "@/lib/api/ai-drafts";
import { toUiDraft, type FormDraft } from "@/lib/api/ai-drafts/form-drafts";

const server: FormDraft = {
  draft_id: "11111111-1111-4111-8111-111111111111",
  kind: "message",
  fields: [{ path: "body", label: "Message", value: "Dear Dana", display: null, confidence: 0.9, reasoning: null, evidence: [{ kind: "document", message_id: null, document_id: "d1", record_type: null, record_id: null, page: 1, bbox: null, quote: "shipment SH-26-0412", source_label: "Scanned letter", verified: false }] }],
  missing: [{ path: "body", label: "Message", reason: "unsupported_fact" }],
  run: { id: "22222222-2222-4222-8222-222222222222", model: "m", prompt_version: "v" },
} as FormDraft;

describe("message drafts", () => {
  it("keeps verified:false from a scanned source and shows it in the review", () => {
    const d: AiDraft = toUiDraft(server);
    expect(d.fields[0]!.evidence[0]!.verified).toBe(false);
    render(
      <Providers>
        <DraftReviewDialog draft={d} onApply={() => {}} onClose={() => {}} />
      </Providers>,
    );
    expect(screen.getByText(/Read from a scanned image/)).toBeTruthy();
    expect(screen.getByText("Left out: it mentioned a figure or link that isn’t in the source")).toBeTruthy();
  });
});
