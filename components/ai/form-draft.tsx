"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError } from "@/lib/api/core/errors";
import { useAiFeature } from "@/lib/api/me";
import { createFormDraft, DRAFT_TEXT_MAX, skipFilled, toUiDraft, useDraftKindAvailable, type DraftOutcomeSession, type FormDraftKind, type FormDraftSource, type FormDraftSubject } from "@/lib/api/ai-drafts/form-drafts";
import type { AiDraft, DraftField } from "@/lib/api/ai-drafts";
import { useErrorText } from "@/lib/i18n/errors";
import { Button, type ButtonSize } from "@/components/ui/button";
import { RadioGroup } from "@/components/ui/choice";
import { useUiT } from "@/components/ui/i18n";
import { Dialog } from "@/components/ui/overlay";
import { RecordPicker } from "@/components/ui/pickers";
import { Textarea } from "@/components/ui/text-input";
import { useToast } from "@/components/ui/toast";
import { DraftReviewDialog } from "./draft";
import { AiLabel } from "./mark";

export interface UseFormDraftOptions {
  kind: FormDraftKind;
  /** The record the form belongs to (a contact's party, the quotation). */
  subject?: FormDraftSubject;
  /** The enquiry behind the form: offered as the default source. */
  enquiry?: { id: string; ref: string };
  /** The inbound email being answered (reply mode): offered as the default source. */
  message?: { id: string };
  /** Offer only the fields the host has a place for: the others are left out of the review. */
  only?: (path: string) => boolean;
  /** Every filled form value, in the create-body shape. Read when the person drafts and again when they apply. */
  current: () => Record<string, unknown>;
  /** Put the chosen fields into the form; return what was applied. The second argument is the whole draft. */
  apply: (fields: DraftField[], draft: AiDraft) => DraftField[];
  outcome: DraftOutcomeSession;
  /** Adjust the draft before the review shows it (a host flags the rows it can't take as they are). */
  prepare?: (draft: AiDraft) => AiDraft;
  /** A link or button shown under the source dialog's error sentence for some error codes (485: "Open receipt matching"). */
  errorAction?: (code: string, close: () => void) => ReactNode;
}
type Choice = "enquiry" | "message" | "document" | "text";

/** Price provenance rides with its price: it isn't a row the person chooses. */
const COMPANION = /\.price_source(_ref)?$/;

/** "Draft with AI" for a real kind: pick a source, review the fields, put the chosen ones in the form. Saves nothing. */
export function useFormDraft({ kind, subject, enquiry, message, only, current, apply, outcome, prepare, errorAction }: UseFormDraftOptions) {
  const t = useUiT();
  const toast = useToast();
  const errorText = useErrorText();
  const client = useQueryClient();
  const gate = useAiFeature("form_drafts");
  // The kinds list is the single source of who sees the button: it holds only the kinds this role may draft (backend #879).
  const listed = useDraftKindAvailable(kind);
  // Set when the backend refuses this kind (403 draft_kind_forbidden). It never resets for the life of the host: the form stays without the button until it is reopened.
  const [forbidden, setForbidden] = useState(false);
  const available = gate.enabled && listed && !forbidden;

  const [sourceOpen, setSourceOpen] = useState(false);
  const [choice, setChoice] = useState<Choice>("document");
  const [doc, setDoc] = useState("");
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [review, setReview] = useState<{ full: AiDraft; shown: AiDraft; before: Record<string, unknown> } | null>(null);

  // A draft nobody will review still gets its outcome: abort a request in flight, discard one that lands late,
  // and discard the open review when the form goes away.
  const alive = useRef(true);
  const abort = useRef<AbortController | null>(null);
  const reviewId = useRef<string | null>(null);
  const outcomeRef = useRef(outcome);
  useEffect(() => {
    reviewId.current = review?.full.draft_id ?? null;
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

  const open = () => {
    setChoice(enquiry ? "enquiry" : message ? "message" : "document");
    setError(null);
    setSourceOpen(true);
  };

  const source = (): FormDraftSource | null => {
    if (choice === "enquiry" && enquiry) return { kind: "enquiry", requirementId: enquiry.id };
    if (choice === "message" && message) return { kind: "message", messageId: message.id };
    if (choice === "document" && doc.startsWith("document:")) return { kind: "document", documentId: doc.slice("document:".length) };
    if (choice === "text" && text.trim()) return { kind: "text", text };
    return null;
  };
  const ready = source() !== null;

  const run = async () => {
    const s = source();
    if (!s || pending) return;
    setPending(true);
    setError(null);
    setErrorCode(null);
    const before = current();
    const ctl = new AbortController();
    abort.current = ctl;
    try {
      const d = await createFormDraft(kind, s, before, subject, ctl.signal);
      const all = toUiDraft(d);
      const kept = only ? { ...all, fields: all.fields.filter((f) => only(f.path)), missing: all.missing.filter((m) => only(m.path)) } : all;
      const ui = prepare ? prepare(kept) : kept;
      if (!alive.current) return outcome.discardNow(ui.draft_id);
      setSourceOpen(false);
      if (!ui.fields.length && !ui.missing.length) {
        toast(t("ai.draft.nothing"), { tone: "info" });
        outcome.discardNow(ui.draft_id);
      } else setReview({ full: ui, shown: { ...ui, fields: ui.fields.filter((f) => !COMPANION.test(f.path)) }, before });
    } catch (err) {
      if (!alive.current) return;
      const code = err instanceof ApiError ? err.code : undefined;
      const status = err instanceof ApiError ? err.status : 0;
      setErrorCode(code ?? null);
      if (status === 503 && code === "draft_deferred") setError(t("ai.draft.busy"));
      else if (code === "draft_kind_forbidden") {
        // The role can't fill this form: say so here, leave the form alone and stop offering the button (the list is asked again).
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

  const title = (
    <span className="inline-flex items-center gap-2">
      <AiLabel size="sm">{t("ai.draft.reviewTitle")}</AiLabel>
    </span>
  );

  const element: ReactNode = (
    <>
      <Dialog
        open={sourceOpen}
        onClose={() => !pending && setSourceOpen(false)}
        size="md"
        title={title}
        description={t("ai.draft.source.description")}
        footer={
          <>
            <Button variant="secondary" onClick={() => setSourceOpen(false)} disabled={pending}>
              {t("ai.draft.source.cancel")}
            </Button>
            <Button variant="ai" disabled={!ready || forbidden} loading={pending} onClick={() => void run()}>
              {pending ? <span className="ai-shimmer">{t("ai.draft.drafting")}</span> : t("ai.draft.source.submit")}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4 px-5 py-4 max-md:px-4">
          <RadioGroup<Choice>
            label={t("ai.draft.source.label")}
            value={choice}
            onChange={setChoice}
            disabled={pending}
            options={[...(message ? [{ value: "message" as const, label: t("ai.draft.source.message") }] : []), ...(enquiry ? [{ value: "enquiry" as const, label: t("ai.draft.source.enquiry", { ref: enquiry.ref }) }] : []), { value: "document" as const, label: t("ai.draft.source.document") }, { value: "text" as const, label: t("ai.draft.source.text") }]}
          />
          {choice === "document" && <RecordPicker types={["document"]} value={doc} onChange={setDoc} label={t("ai.draft.source.document")} labelHidden placeholder={t("ai.draft.source.documentPlaceholder")} disabled={pending} />}
          {choice === "text" && <Textarea label={t("ai.draft.source.textLabel")} hint={t("ai.draft.source.textHint")} value={text} onChange={setText} maxLength={DRAFT_TEXT_MAX} rows={6} disabled={pending} />}
          {error && (
            <div role="alert" className="rounded-control bg-block-tint px-3 py-2 text-[13px] text-block-ink">
              {error}
              {errorAction && errorCode && <div className="mt-1">{errorAction(errorCode, () => setSourceOpen(false))}</div>}
            </div>
          )}
        </div>
      </Dialog>
      {review && (
        <DraftReviewDialog
          draft={review.shown}
          current={review.before}
          onDiscard={() => {
            outcome.discardNow(review.full.draft_id);
            setReview(null);
          }}
          onClose={() => setReview(null)}
          onApply={(chosen) => {
            const fresh = skipFilled(chosen, current());
            const applied = fresh.length ? apply(fresh, review.full) : [];
            outcome.track(review.full.draft_id, Object.fromEntries(applied.map((f) => [f.path, f.value])));
            if (applied.length) toast(t("ai.draft.applied", { count: applied.length }), { tone: "info", description: t("ai.draft.reviewThenSave") });
            setReview(null);
          }}
        />
      )}
    </>
  );

  /** True while the source dialog is open, even after the button went away (a refusal's sentence stays readable). */
  const showing = available || sourceOpen;
  /** True while the source or the review dialog is open (a host keeps its own modal from trapping focus under them). */
  const active = sourceOpen || review !== null;
  return { available, showing, active, open, pending, element };
}

export interface FormDraftButtonProps extends UseFormDraftOptions {
  label?: string;
  size?: ButtonSize;
  className?: string;
}

/** The "Draft with AI" button for a real kind; renders nothing unless AI, permission and the backend allow it. */
export function FormDraftButton({ label, size = "md", className, ...opts }: FormDraftButtonProps) {
  const t = useUiT();
  const d = useFormDraft(opts);
  if (!d.showing) return null;
  return (
    <>
      {d.available && (
        <Button variant="ai" size={size} className={className} onClick={d.open} loading={d.pending}>
          {label ?? t("ai.draft.button")}
        </Button>
      )}
      {d.element}
    </>
  );
}
