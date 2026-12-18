"use client";

// ENQ-06 AI analysis — the requirement as AI read it, with confidence and evidence, ready to fill the quotation.
import Link from "next/link";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { AiLabel, AiMark, Confidence } from "@/components/ai";
import { Button, Skeleton, SkeletonText } from "@/components/ui";
import { DateText, NotStated } from "@/components/patterns";
import { analysisRows, analysisSummary, useEnquiryAnalysis, type EnquiryActions } from "@/lib/api/enquiries";
import type { Requirement } from "@/lib/api/sales/types";
import { Amount, useSalesT, useSalesTx } from "../shared";

export function AnalysisPanel({ enquiry, actions, onDraftQuotation, drafting, onAnalyse, analysing }: { enquiry: Requirement; actions: EnquiryActions; onDraftQuotation: () => void; drafting: boolean; onAnalyse: () => void; analysing: boolean }) {
  const t = useSalesT();
  const tx = useSalesTx();
  const analysis = useEnquiryAnalysis(enquiry.id);
  const [showEvidence, setShowEvidence] = useState<string | null>(null);

  const run = onAnalyse;

  if (analysis.isLoading || analysing) {
    return (
      <div className="flex flex-col gap-3" aria-busy="true" aria-live="polite">
        <AiLabel>{analysing ? t("analysis.running") : t("analysis.title")}</AiLabel>
        <div className="flex flex-col gap-2.5 rounded-control bg-ai-tint p-3">
          <Skeleton className="h-3 w-2/3" />
          <SkeletonText lines={4} />
        </div>
      </div>
    );
  }

  const a = analysis.data;
  if (!a) {
    return (
      <div className="flex flex-col gap-3 text-[13px]">
        <AiLabel>{t("analysis.title")}</AiLabel>
        <p className="m-0 text-ink-3">{t("analysis.never")}</p>
        {actions.analyse.allowed && (
          <Button variant="ai" size="sm" icon={<AiMark size={13} />} onClick={run}>
            {t("actions.analyse")}
          </Button>
        )}
      </div>
    );
  }

  const rows = analysisRows(a);
  const s = analysisSummary(a);
  return (
    <div className="flex flex-col gap-4 text-[13px]" data-testid="enquiry-analysis">
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <AiLabel>{t("analysis.title")}</AiLabel>
          <span className={cn("rounded-full px-2 py-0.5 text-[11.5px] font-medium", s.tone === "ok" ? "bg-ok-tint text-ok-ink" : s.tone === "warn" ? "bg-warn-tint text-warn-ink" : "bg-subtle text-ink-3")}>
            {s.status === "completed" ? t("ai.analysisComplete") : s.status === "needs_review" ? t("ai.analysisNeedsReview") : tx(`analysis.status.${s.status}`)}
          </span>
        </div>
        <p className="m-0 text-[12.5px] text-ink-3">
          {rows.length > 0 && s.status === "completed" && (
            <>
              {t("analysis.summary", { stated: rows.filter((r) => !r.gap).length, total: rows.length, low: s.lowConfidence })}
              {" · "}
            </>
          )}
          <DateText value={a.analysed_at} mode="relative" />
        </p>
        {s.gaps.length > 0 && <p className="m-0 text-[12.5px] text-warn-ink">{t("ai.gaps", { fields: s.gaps.join(", ") })}</p>}
      </div>

      <ul className="m-0 flex list-none flex-col divide-y divide-line-soft p-0">
        {rows.map((r) => (
          <li key={r.key} className="flex flex-col gap-1 py-2">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-[12px] text-ink-4">{tx(`analysis.fields.${r.key}`)}</span>
              {r.gap ? (
                <span className="text-[12px] font-medium text-warn-ink">{t("ai.notStated")}</span>
              ) : r.confidence !== null ? (
                <Confidence value={r.confidence} />
              ) : null}
            </div>
            {!r.gap && <span className="text-ink">{r.value}</span>}
            {(r.lowConfidence || r.inferred) && !r.gap && <span className="text-[12px] text-warn-ink">{r.inferred ? t("analysis.inferred") : t("ai.checkThis")}</span>}
            {r.issues.map((i) => (
              <span key={i} className="text-[12px] text-warn-ink">
                {i}
              </span>
            ))}
            {r.evidence.length > 0 && (
              <button type="button" className="self-start text-[12px] text-action hover:underline max-md:min-h-11" aria-expanded={showEvidence === r.key} onClick={() => setShowEvidence(showEvidence === r.key ? null : r.key)}>
                {showEvidence === r.key ? t("analysis.hideEvidence") : t("analysis.showEvidence")}
              </button>
            )}
            {showEvidence === r.key && (
              <ul className="m-0 flex list-none flex-col gap-1 p-0">
                {r.evidence.map((q) => (
                  <li key={q}>
                    <blockquote className="m-0 border-s-2 border-ai-blue ps-2 text-[12.5px] italic text-ink-2">“{q}”</blockquote>
                  </li>
                ))}
                {enquiry.source_message_id && (
                  <li>
                    <Link href={`/inbox?message=${enquiry.source_message_id}`} className="text-[12px] text-action hover:underline">
                      {t("analysis.openMessage")}
                    </Link>
                  </li>
                )}
              </ul>
            )}
          </li>
        ))}
      </ul>

      {a.product_matches.length > 0 && (
        <section className="flex flex-col gap-1.5">
          <h3 className="m-0 text-[12.5px] font-semibold">{t("analysis.matches")}</h3>
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {a.product_matches.map((m) => (
              <li key={m.line_no} className="flex flex-col gap-0.5 rounded-control border border-hairline px-2.5 py-2">
                <span className="text-[12px] text-ink-4">{t("analysis.line", { n: m.line_no, requested: m.requested })}</span>
                {m.product_id ? (
                  <span className="flex items-baseline justify-between gap-2">
                    <span>
                      <span className="mono text-[12px] text-ink-3">{m.sku}</span> {m.name}
                    </span>
                    <span className="shrink-0 text-[11.5px] text-ink-4">{tx(`analysis.method.${m.method}`)}</span>
                  </span>
                ) : (
                  <span className="text-warn-ink">{t("analysis.unmatched")}</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {a.credit && (
        <section className="flex flex-col gap-1.5">
          <h3 className="m-0 text-[12.5px] font-semibold">{t("credit.title")}</h3>
          <dl className="m-0 grid grid-cols-2 gap-x-3 gap-y-1 text-[12.5px]">
            <dt className="text-ink-4">{t("credit.limit")}</dt>
            <dd className="m-0 text-end">{a.credit.limit ? <Amount amount={a.credit.limit} currency={a.credit.currency} size="sm" /> : <span className="text-ink-4">{t("credit.noLimit")}</span>}</dd>
            <dt className="text-ink-4">{t("credit.exposure")}</dt>
            <dd className="m-0 text-end">
              <Amount amount={a.credit.open_amount} currency={a.credit.currency} size="sm" />
            </dd>
            <dt className="text-ink-4">{t("credit.available")}</dt>
            <dd className={cn("m-0 text-end", a.credit.over_limit && "text-block-ink")}>{a.credit.available ? <Amount amount={a.credit.available} currency={a.credit.currency} size="sm" /> : <NotStated />}</dd>
          </dl>
          {a.credit.over_limit && <p className="m-0 text-[12.5px] font-medium text-block-ink">{t("credit.overLimit")}</p>}
        </section>
      )}

      {a.term_deviations.length > 0 && (
        <section className="flex flex-col gap-1.5">
          <h3 className="m-0 text-[12.5px] font-semibold">{t("analysis.deviations")}</h3>
          <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[12.5px]">
            {a.term_deviations.map((d) => (
              <li key={d.kind + d.requested} className="rounded-control bg-warn-tint px-2.5 py-1.5 text-warn-ink">
                {d.message}
              </li>
            ))}
          </ul>
        </section>
      )}

      {a.required_documents.length > 0 && (
        <section className="flex flex-col gap-1.5">
          <h3 className="m-0 text-[12.5px] font-semibold">{t("analysis.documents")}</h3>
          <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
            {a.required_documents.map((d) => (
              <li key={d.code} className="rounded-chip border border-hairline px-2 py-0.5 text-[12px] text-ink-2" title={d.reasons.join(" · ")}>
                {d.name}
              </li>
            ))}
          </ul>
        </section>
      )}

      {a.compliance_notes.length > 0 && (
        <section className="flex flex-col gap-1.5">
          <h3 className="m-0 text-[12.5px] font-semibold">{t("analysis.compliance")}</h3>
          <ul className="m-0 list-disc ps-4 text-[12.5px] text-ink-2">
            {a.compliance_notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </section>
      )}

      {a.clarifying_question && (
        <section className="flex flex-col gap-1.5 rounded-control border border-hairline bg-subtle p-3">
          <h3 className="m-0 text-[12.5px] font-semibold">{t("analysis.question")}</h3>
          <p className="m-0 text-[12.5px] text-ink-2">{a.clarifying_question}</p>
          {a.clarifying_approval_id ? (
            <Link href={`/approvals?id=${a.clarifying_approval_id}`} className="text-[12.5px] font-medium text-action hover:underline relative max-md:after:absolute max-md:after:-inset-x-1 max-md:after:top-1/2 max-md:after:h-11 max-md:after:-translate-y-1/2 max-md:after:content-[''] pointer-coarse:after:absolute pointer-coarse:after:-inset-x-1 pointer-coarse:after:top-1/2 pointer-coarse:after:h-11 pointer-coarse:after:-translate-y-1/2 pointer-coarse:after:content-['']">
              {t("analysis.questionWaiting")}
            </Link>
          ) : (
            <span className="text-[12px] text-ink-4">{t("analysis.questionHint")}</span>
          )}
        </section>
      )}

      <div className="flex flex-wrap gap-2">
        {actions.quote.allowed && (
          <Button variant="primary" size="sm" onClick={onDraftQuotation} loading={drafting}>
            {t("actions.draftQuotation")}
          </Button>
        )}
        {actions.analyse.allowed && (
          <Button variant="secondary" size="sm" icon={<AiMark size={13} />} onClick={run}>
            {t("actions.analyseAgain")}
          </Button>
        )}
      </div>
      {a.model && <p className="m-0 text-[11.5px] text-ink-4">{t("analysis.provenance", { model: a.model, prompt: a.prompt_version ?? "—", runs: a.runs })}</p>}
    </div>
  );
}
