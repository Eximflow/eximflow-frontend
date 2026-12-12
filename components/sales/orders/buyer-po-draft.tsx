"use client";

// "Draft with AI" for the Attach buyer PO dialog (backend kind `sales_order`). The generic `useFormDraft` would list
// every field the backend offers for a sales order; this dialog takes only the PO number and date, so it runs the
// same steps (source, request, review, apply) and cuts the draft down to those two fields BEFORE the review opens.
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { DraftReviewDialog, AiLabel } from "@/components/ai";
import { Button } from "@/components/ui/button";
import { RadioGroup } from "@/components/ui/choice";
import { useUiT } from "@/components/ui/i18n";
import { Dialog } from "@/components/ui/overlay";
import { RecordPicker } from "@/components/ui/pickers";
import { Textarea } from "@/components/ui/text-input";
import { useToast } from "@/components/ui/toast";
import type { AiDraft, DraftField } from "@/lib/api/ai-drafts";
import { createFormDraft, DRAFT_TEXT_MAX, skipFilled, toUiDraft, useDraftKindAvailable, type DraftOutcomeSession, type FormDraftSource, type FormDraftSubject } from "@/lib/api/ai-drafts/form-drafts";
import { ApiError } from "@/lib/api/core/errors";
import { useAiFeature } from "@/lib/api/me";
import { useErrorText } from "@/lib/i18n/errors";
import { BUYER_PO_PATHS } from "./draft-adapters";

type Choice = "document" | "text";

/** The draft with only the paths this dialog takes (fields and missing alike). */
export function limitToBuyerPo(d: AiDraft): AiDraft {
  const keep = (p: string) => (BUYER_PO_PATHS as readonly string[]).includes(p);
  return { ...d, fields: d.fields.filter((f) => keep(f.path)), missing: d.missing.filter((m) => keep(m.path)) };
}

export function useBuyerPoDraft({ subject, current, apply, outcome }: { subject: FormDraftSubject; current: () => Record<string, unknown>; apply: (fields: DraftField[]) => DraftField[]; outcome: DraftOutcomeSession }) {
  const ut = useUiT();
  const toast = useToast();
  const errorText = useErrorText();
  const client = useQueryClient();
  const gate = useAiFeature("form_drafts");
  const listed = useDraftKindAvailable("sales_order");
  // The kinds list alone says whether this role may draft a sales order (backend #879). A refusal hides the button for the rest of the dialog's life.
  const [forbidden, setForbidden] = useState(false);
  const available = gate.enabled && listed && !forbidden;

  const [sourceOpen, setSourceOpen] = useState(false);
  const [choice, setChoice] = useState<Choice>("document");
  const [doc, setDoc] = useState("");
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState<{ draft: AiDraft; before: Record<string, unknown> } | null>(null);

  const alive = useRef(true);
  const abort = useRef<AbortController | null>(null);
  const reviewId = useRef<string | null>(null);
  const outcomeRef = useRef(outcome);
  useEffect(() => {
    reviewId.current = review?.draft.draft_id ?? null;
    outcomeRef.current = outcome;
  });
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      abort.current?.abort();
      if (reviewId.current) outcomeRef.current.discardNow(reviewId.current);
    };
  }, []);

  const source = (): FormDraftSource | null => {
    if (choice === "document" && doc.startsWith("document:")) return { kind: "document", documentId: doc.slice("document:".length) };
    if (choice === "text" && text.trim()) return { kind: "text", text };
    return null;
  };

  const run = async () => {
    const s = source();
    if (!s || pending) return;
    setPending(true);
    setError(null);
    const before = current();
    const ctl = new AbortController();
    abort.current = ctl;
    try {
      const full = toUiDraft(await createFormDraft("sales_order", s, before, subject, ctl.signal));
      if (!alive.current) return outcome.discardNow(full.draft_id);
      setSourceOpen(false);
      const shown = limitToBuyerPo(full);
      // Fields the dialog doesn't take are never listed; the whole draft's outcome is still reported once.
      if (!shown.fields.length) {
        toast(ut("ai.draft.nothing"), { tone: "info" });
        outcome.discardNow(full.draft_id);
      } else setReview({ draft: shown, before });
    } catch (err) {
      if (!alive.current) return;
      const code = err instanceof ApiError ? err.code : undefined;
      const status = err instanceof ApiError ? err.status : 0;
      if (status === 503 && code === "draft_deferred") setError(ut("ai.draft.busy"));
      else if (code === "draft_kind_forbidden") {
        setError(errorText(err));
        setForbidden(true);
        void client.invalidateQueries({ queryKey: ["ai"] });
      } else if (status === 403 || code === "ai_feature_disabled") {
        setSourceOpen(false);
        toast(errorText(err), { tone: "block" });
        void client.invalidateQueries({ queryKey: ["ai"] });
      } else setError(errorText(err));
    } finally {
      if (alive.current) setPending(false);
    }
  };

  const element = (
    <>
      <Dialog
        open={sourceOpen}
        onClose={() => !pending && setSourceOpen(false)}
        size="md"
        title={
          <span className="inline-flex items-center gap-2">
            <AiLabel size="sm">{ut("ai.draft.reviewTitle")}</AiLabel>
          </span>
        }
        description={ut("ai.draft.source.description")}
        footer={
          <>
            <Button variant="secondary" onClick={() => setSourceOpen(false)} disabled={pending}>
              {ut("ai.draft.source.cancel")}
            </Button>
            <Button variant="ai" disabled={!source() || forbidden} loading={pending} onClick={() => void run()}>
              {pending ? <span className="ai-shimmer">{ut("ai.draft.drafting")}</span> : ut("ai.draft.source.submit")}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4 px-5 py-4 max-md:px-4">
          <RadioGroup<Choice> label={ut("ai.draft.source.label")} value={choice} onChange={setChoice} disabled={pending} options={[{ value: "document", label: ut("ai.draft.source.document") }, { value: "text", label: ut("ai.draft.source.text") }]} />
          {choice === "document" && <RecordPicker types={["document"]} value={doc} onChange={setDoc} label={ut("ai.draft.source.document")} labelHidden placeholder={ut("ai.draft.source.documentPlaceholder")} disabled={pending} />}
          {choice === "text" && <Textarea label={ut("ai.draft.source.textLabel")} hint={ut("ai.draft.source.textHint")} value={text} onChange={setText} maxLength={DRAFT_TEXT_MAX} rows={6} disabled={pending} />}
          {error && (
            <div role="alert" className="rounded-control bg-block-tint px-3 py-2 text-[13px] text-block-ink">
              {error}
            </div>
          )}
        </div>
      </Dialog>
      {review && (
        <DraftReviewDialog
          draft={review.draft}
          current={review.before}
          onDiscard={() => {
            outcome.discardNow(review.draft.draft_id);
            setReview(null);
          }}
          onClose={() => setReview(null)}
          onApply={(chosen) => {
            const fresh = skipFilled(chosen, current());
            const applied = fresh.length ? apply(fresh) : [];
            outcome.track(review.draft.draft_id, Object.fromEntries(applied.map((f) => [f.path, f.value])));
            if (applied.length) toast(ut("ai.draft.applied", { count: applied.length }), { tone: "info", description: ut("ai.draft.reviewThenSave") });
            setReview(null);
          }}
        />
      )}
    </>
  );

  return { available, open: () => { setError(null); setSourceOpen(true); }, pending, element };
}
