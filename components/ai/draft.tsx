"use client";

import { useId, useMemo, useState } from "react";
import type { Evidence } from "@/lib/api/core/types";
import { useAiEnabled, useAiFeature, type AiFeatureKey } from "@/lib/api/me";
import { getApiMode } from "@/lib/api/core/config";
import { lookupPath } from "@/lib/api/ai-drafts/form-drafts";
import { useAiDraft, type AiDraft, type DraftField, type DraftRequest } from "@/lib/api/ai-drafts";
import { cn } from "@/lib/cn";
import { Button, type ButtonSize } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/choice";
import { NotStated } from "@/components/ui/field";
import { useUiT } from "@/components/ui/i18n";
import { IconArrowRight } from "@/components/ui/icons";
import { Dialog } from "@/components/ui/overlay";
import { useToast } from "@/components/ui/toast";
import { EvidenceLink, ExplainPopover } from "./evidence";
import { AiLabel, Confidence, LOW_CONFIDENCE } from "./mark";

export interface DraftWithAiButtonProps {
  /** Form kind for POST /ai/drafts ("quotation", "party", "shipment"…). */
  formKind: string;
  subject?: DraftRequest["subject"];
  /** Current form values: the draft fills what's empty or different. */
  current?: Record<string, unknown>;
  /** Display labels for current values (ids → names) in the review. */
  currentDisplay?: Record<string, string>;
  /** Apply the accepted fields to the form (path → value). Nothing is saved. */
  onApply: (values: Record<string, string>, fields: DraftField[]) => void;
  /** Gate on one AI feature (defaults to the workspace AI switch). With AI off the button isn't rendered. */
  feature?: AiFeatureKey;
  size?: ButtonSize;
  label?: string;
  onOpenEvidence?: (e: Evidence) => void;
  className?: string;
}

/** "Draft with AI": fills the form as suggestions; the person reviews field by field, then saves as usual. */
export function DraftWithAiButton({ formKind, subject, current, currentDisplay, onApply, feature, size = "md", label, onOpenEvidence, className }: DraftWithAiButtonProps) {
  const t = useUiT();
  const toast = useToast();
  const ws = useAiEnabled();
  const gate = useAiFeature(feature ?? "document_drafting");
  const enabled = feature ? gate.enabled : ws.enabled;
  const draft = useAiDraft(formKind);
  const [review, setReview] = useState<AiDraft | null>(null);
  // Fixture drafting is a mock-mode demo; the real kinds use FormDraftButton.
  if (!enabled || getApiMode() !== "mock") return null;
  const run = () =>
    draft.mutate(
      { subject, current },
      {
        onSuccess: (d) => {
          if (!d.fields.length) toast(t("ai.draft.nothing"), { tone: "info" });
          else setReview(d);
        },
        onError: (e) => toast(t("ai.draft.failed"), { tone: "block", description: e.message }),
      },
    );
  return (
    <>
      <Button variant="ai" size={size} onClick={run} loading={draft.isPending} className={className} aria-describedby={undefined}>
        {draft.isPending ? <span className="ai-shimmer">{t("ai.draft.drafting")}</span> : (label ?? t("ai.draft.button"))}
      </Button>
      {review && (
        <DraftReviewDialog
          draft={review}
          current={current}
          currentDisplay={currentDisplay}
          onOpenEvidence={onOpenEvidence}
          onClose={() => setReview(null)}
          onApply={(fields) => {
            onApply(Object.fromEntries(fields.map((f) => [f.path, f.value])), fields);
            toast(t("ai.draft.applied", { count: fields.length }), { tone: "info", description: t("ai.draft.reviewThenSave") });
            setReview(null);
          }}
        />
      )}
    </>
  );
}

/** Field-by-field review of an AI draft: current → suggested, confidence, evidence; accept all or per field. */
export function DraftReviewDialog({ draft, current, currentDisplay, onApply, onClose, onDiscard, onOpenEvidence }: { draft: AiDraft; current?: Record<string, unknown>; currentDisplay?: Record<string, string>; onApply: (fields: DraftField[]) => void; onClose: () => void; /** Discard, Esc and close call this (default: onClose). */ onDiscard?: () => void; onOpenEvidence?: (e: Evidence) => void }) {
  const discard = onDiscard ?? onClose;
  const t = useUiT();
  const uid = useId();
  const [picked, setPicked] = useState<Set<string>>(() => new Set(draft.fields.filter((f) => f.confidence >= LOW_CONFIDENCE && !f.from_source).map((f) => f.path)));
  const all = picked.size === draft.fields.length;
  const chosen = useMemo(() => draft.fields.filter((f) => picked.has(f.path)), [draft.fields, picked]);
  const toggle = (p: string, on: boolean) =>
    setPicked((s) => {
      const n = new Set(s);
      if (on) n.add(p);
      else n.delete(p);
      return n;
    });
  const show = (path: string) => {
    const v = lookupPath(current, path);
    if (v === undefined || v === null || v === "") return null;
    return currentDisplay?.[path] ?? String(v);
  };
  return (
    <Dialog
      open
      onClose={discard}
      size="lg"
      title={
        <span className="inline-flex items-center gap-2">
          <AiLabel size="sm">{t("ai.draft.reviewTitle")}</AiLabel>
        </span>
      }
      description={t("ai.draft.reviewDescription", { count: draft.fields.length })}
      footer={
        <>
          <span className="me-auto text-[12px] text-ink-4 max-md:hidden">{t("ai.draft.nothingSaved")}</span>
          <Button variant="secondary" onClick={discard}>
            {t("ai.draft.discard")}
          </Button>
          <Button variant="primary" disabled={!chosen.length} onClick={() => onApply(chosen)}>
            {t("ai.draft.apply", { count: chosen.length })}
          </Button>
        </>
      }
    >
      <div className="flex items-center justify-between border-b border-hairline bg-subtle px-5 py-2">
        <Checkbox checked={all ? true : picked.size ? "indeterminate" : false} onChange={(on) => setPicked(new Set(on ? draft.fields.map((f) => f.path) : []))} label={t("ai.draft.selectAll")} />
        <span className="text-[12px] text-ink-4">{t("ai.draft.selected", { n: picked.size, total: draft.fields.length })}</span>
      </div>
      <ul className="m-0 list-none divide-y divide-hairline p-0">
        {draft.fields.map((f, i) => {
          const before = show(f.path);
          const low = f.confidence < LOW_CONFIDENCE;
          const unverified = f.evidence.some((e) => e.verified === false);
          const fromSource = f.from_source === true;
          const noteId = `${uid}-note-${i}`;
          return (
            <li key={f.path} data-from-source={fromSource || undefined} className={cn("flex gap-3 px-5 py-3.5", picked.has(f.path) && "bg-ai-tint/40", fromSource && "border-s-2 border-warn-line bg-warn-tint/50")}>
              <Checkbox checked={picked.has(f.path)} onChange={(on) => toggle(f.path, on)} ariaLabel={t("ai.draft.useField", { label: f.label })} describedBy={unverified || fromSource ? noteId : undefined} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <span className="text-[13px] font-medium text-ink-2">{f.label}</span>
                  <span className="flex items-center gap-1">
                    <Confidence value={f.confidence} />
                    <ExplainPopover explanation={{ reasoning: f.reasoning, confidence: f.confidence, evidence: f.evidence, provenance: { model: draft.run.model, prompt_version: draft.run.prompt_version, run_id: draft.run.id } }} onOpenEvidence={onOpenEvidence} />
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[13.5px]">
                  {before !== null && (
                    <>
                      <del className="text-ink-4 decoration-ink-5">{before}</del>
                      <IconArrowRight size={12} className="text-ink-5 rtl:-scale-x-100" />
                    </>
                  )}
                  <span className={cn("font-medium", low ? "text-warn-ink" : "text-ink")}>{f.display ?? f.value}</span>
                </div>
                {(unverified || fromSource) && (
                  <p id={noteId} role="note" className="m-0 mt-1 text-[12px] text-warn-ink">
                    {[fromSource ? t("ai.draft.fromSourceNote") : null, unverified ? t("ai.draft.unverifiedNote") : null].filter(Boolean).join(" ")}
                  </p>
                )}
                {f.evidence[0] && (
                  <div className="-mx-2 mt-1 max-w-md">
                    <EvidenceLink evidence={f.evidence[0]} onOpen={onOpenEvidence} />
                  </div>
                )}
              </div>
            </li>
          );
        })}
        {draft.missing.map((x) => (
          <li key={x.path} className="flex items-center gap-3 px-5 py-3 text-[13px]">
            <span className="w-4" />
            <span className="flex-1 text-ink-3">{x.label}</span>
            {!x.reason || x.reason === "not_stated" || x.reason === "evidence_not_found" ? <NotStated /> : <span className="text-ink-4">{t(`ai.draft.missing.${x.reason}`)}</span>}
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
