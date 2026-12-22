"use client";

// PRD-03b: suggest an HS code, answer questions, then approve, correct or reject (India only for now)
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { AiLabel } from "@/components/ai/mark";
import { NotStated } from "@/components/patterns";
import { Button, DateInput, Pill, Skeleton, useToast } from "@/components/ui";
import { useAiFeature } from "@/lib/api/me/ai-features";
import { answersOf, openRun, type HsAnswer, type HsOverview, type HsRun, type ProductDetail } from "@/lib/api/products";
import { useAskHs, useDecideHs, useHsOverview } from "@/lib/api/products/hs-review-hooks";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { Section, usePermSet, useToday } from "../shared";
import { CorrectDialog, RejectDialog } from "./decision-dialogs";
import { DecisionHistory } from "./decision-history";
import { HsOptionCard } from "./option-card";
import { HsProblem, blocksDecision } from "./problem";
import { FULL_DATE, useFactText } from "./text";

const COUNTRY = "IN";

/** Renders nothing while the feature is off for the deployment (404), so the manual tab stays as it is. */
export function HsReviewPanel({ product, readOnly }: { product: ProductDetail; readOnly: boolean }) {
  const t = useT("products");
  const { perms } = usePermSet();
  const overview = useHsOverview(product.id, COUNTRY, perms.has("trade:read"));
  if (overview.data) return <Review product={product} overview={overview.data} canDecide={!readOnly && perms.has("trade:write")} onReload={() => overview.refetch()} />;
  if (!overview.error) return null;
  return (
    <Section>
      <p role="alert" className="m-0 px-4 py-4 text-[13px] text-block-ink md:px-5">
        {t("hsReview.loadError")}{" "}
        <button type="button" className="hit text-action underline" onClick={() => void overview.refetch()}>
          {t("form.retry")}
        </button>
      </p>
    </Section>
  );
}

function Review({ product, overview, canDecide, onReload }: { product: ProductDetail; overview: HsOverview; canDecide: boolean; onReload: () => Promise<unknown> }) {
  const t = useT("products");
  const toast = useToast();
  const titleId = useId();
  const today = useToday();
  const ai = useAiFeature("form_drafts");
  const [date, setDate] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"correct" | "reject" | null>(null);
  const [approving, setApproving] = useState<string | null>(null);
  const ask = useAskHs(product.id, COUNTRY);
  const decide = useDecideHs(product.id, COUNTRY);
  const results = useRef<HTMLHeadingElement>(null);
  const savedCode = useRef<HTMLDListElement>(null);
  const [decided, setDecided] = useState(0);

  const run = openRun(overview);
  const saved = overview.classification?.export_tariff ?? null;
  const version = overview.classification?.version ?? null;
  const on = date ?? today;
  const busy = ask.isPending || decide.isPending;

  // The button that asked is gone once the answer arrives: move on to the answer.
  const askedRun = ask.data?.id;
  useEffect(() => {
    if (askedRun) results.current?.focus();
  }, [askedRun]);
  // Likewise after a decision: the buttons are gone, the saved code is what matters now.
  useEffect(() => {
    if (decided) savedCode.current?.focus();
  }, [decided]);

  const askFor = (answers: HsAnswer[], when = on) => {
    setDialog(null);
    decide.reset();
    ask.mutate({ on: when, answers });
  };
  const reload = async () => {
    await onReload();
    decide.reset();
  };
  const openDialog = (next: "correct" | "reject" | null) => {
    decide.reset();
    setDialog(next);
  };
  const approve = async (code: string, formatted: string) => {
    if (!run) return;
    setApproving(code);
    try {
      await decide.mutateAsync({ outcome: "approved", run_id: run.id, on: run.classified_on, code, version });
      toast(t("hsReview.approvedToast", { code: formatted }), { tone: "ok" });
      setDecided((n) => n + 1);
    } catch {
      /* shown on the option */
    }
  };

  const problem = decide.error ? <HsProblem error={decide.error} onReload={reload} onAskAgain={ai.enabled ? () => askFor(answersOf(run)) : undefined} /> : null;
  const dialogProps = { run, version, on: run?.classified_on ?? on, decide, problem, onClose: () => openDialog(null), onDone: () => {
    openDialog(null);
    setDecided((n) => n + 1);
  } };

  return (
    <Section
      id={titleId}
      title={
        <span className="flex flex-wrap items-center gap-2">
          {t("hsReview.title")}
          {overview.review_reasons.length > 0 && <Pill tone="warn">{t("hsReview.needsReview")}</Pill>}
        </span>
      }
      description={t("hsReview.intro")}
    >
      <div className="flex flex-col gap-4 px-4 py-4 md:px-5">
        {overview.review_reasons.length > 0 && (
          <ul className="m-0 flex list-none flex-col gap-1 rounded-control border border-warn-line bg-warn-tint px-3 py-2 text-[13px] text-warn-ink">
            {overview.review_reasons.map((r) => (
              <li key={r}>{t(`hsReview.review.${r}`)}</li>
            ))}
          </ul>
        )}

        <dl ref={savedCode} tabIndex={-1} className="m-0 flex min-w-0 flex-col gap-0.5 outline-none" data-testid="hs-saved-code">
          <dt className="text-[12px] text-ink-4">{t("hsReview.savedCode")}</dt>
          <dd className="m-0 flex min-w-0 flex-wrap items-baseline gap-x-2 text-[13px] text-ink-3">
            {saved ? (
              <>
                <span className="mono tabular text-[14px] text-ink">{saved.formatted}</span>
                {saved.tariff_line && <span className="min-w-0 [overflow-wrap:anywhere]">{saved.tariff_line.description}</span>}
              </>
            ) : (
              t("hsReview.noSavedCode")
            )}
          </dd>
        </dl>

        {canDecide && (
          <div className="flex flex-wrap items-end gap-2 max-md:flex-col max-md:items-stretch">
            {ai.enabled && (
              <>
                <DateInput label={t("hsReview.date")} value={on} onChange={(v) => setDate(v || null)} disabled={busy} className="md:w-[170px]" />
                <Button variant="ai" className="max-md:min-h-11" loading={ask.isPending} disabled={busy} onClick={() => askFor([])}>
                  {run ? t("hsReview.startAgain") : t("hsReview.suggest")}
                </Button>
              </>
            )}
            <Button variant="secondary" className="max-md:min-h-11" disabled={busy} onClick={() => openDialog("correct")}>
              {t("hsReview.chooseAnother")}
            </Button>
          </div>
        )}
        {canDecide && !ai.enabled && !ai.loading && ai.reason && <p className="m-0 text-[13px] text-ink-4">{ai.reason}</p>}

        {ask.error && <HsProblem error={ask.error} onReload={reload} />}
        {ask.isPending ? (
          <div className="flex flex-col gap-2 border-t border-line-soft pt-4">
            <p role="status" className="m-0 text-[13px] text-ink-3">
              {t("hsReview.loading")}
            </p>
            <Skeleton className="h-24" rounded="card" />
          </div>
        ) : (
          run && (
            <div className="flex flex-col gap-4 border-t border-line-soft pt-4">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <h3 ref={results} tabIndex={-1} className="m-0 text-[14px] font-semibold text-ink outline-none">
                  {run.state === "options" ? t("hsReview.options", { count: run.options.length }) : run.state === "question" ? t("hsReview.questionTitle") : t("hsReview.unresolved")}
                </h3>
                <span className="text-[12px] text-ink-4">{t("hsReview.classifiedOn", { date: formatDate(run.classified_on, FULL_DATE) })}</span>
              </div>

              {run.state === "question" && run.question && <Question question={run.question} disabled={busy || !canDecide || !ai.enabled} onAnswer={(value) => askFor(answersOf(run, { fact: run.question!.fact, value }), run.classified_on)} />}
              {run.state === "unresolved" && (
                <div className="flex flex-col gap-1 text-[13px] text-ink-2">
                  <p className="m-0">{run.message ?? t(`hsReview.reasons.${run.reason ?? "no_suitable_line"}`)}</p>
                  <p className="m-0 text-ink-4">{t("hsReview.manual")}</p>
                </div>
              )}
              {run.state === "options" && (
                <>
                  <AiLabel>{t("hsReview.byAi")}</AiLabel>
                  <ol className="m-0 flex list-none flex-col gap-3 p-0">
                    {run.options.map((o) => (
                      <HsOptionCard
                        key={o.line.code}
                        option={o}
                        facts={run.facts}
                        canDecide={canDecide}
                        disabled={busy || blocksDecision(decide.error)}
                        approving={decide.isPending && !dialog && approving === o.line.code}
                        problem={!dialog && approving === o.line.code ? problem : null}
                        onApprove={() => void approve(o.line.code, o.line.formatted)}
                      />
                    ))}
                  </ol>
                  {canDecide && (
                    <Button variant="secondary" className="self-start max-md:min-h-11 max-md:w-full" disabled={busy} onClick={() => openDialog("reject")}>
                      {t("hsReview.reject")}
                    </Button>
                  )}
                </>
              )}
              <Facts run={run} />
            </div>
          )
        )}

        <DecisionHistory decisions={overview.decisions} />
      </div>
      {dialog === "correct" && <CorrectDialog {...dialogProps} country={COUNTRY} />}
      {dialog === "reject" && run && <RejectDialog {...dialogProps} run={run} />}
    </Section>
  );
}

function Question({ question, disabled, onAnswer }: { question: NonNullable<HsRun["question"]>; disabled: boolean; onAnswer: (value: string | null) => void }) {
  const t = useT("products");
  const id = useId();
  const choice = (label: ReactNode, value: string | null) => (
    <Button key={value ?? "\u0000"} variant={value === null ? "ghost" : "secondary"} disabled={disabled} className="!h-auto min-h-9 !whitespace-normal py-1.5 text-start max-md:min-h-11 max-md:w-full" onClick={() => onAnswer(value)}>
      {label}
    </Button>
  );
  return (
    <div role="group" aria-labelledby={id} className="flex flex-col gap-2.5">
      <p id={id} className="m-0 text-[13.5px] text-ink">
        {question.text}
      </p>
      <div className="flex flex-wrap gap-2">
        {question.choices.map((c) => choice(c, c))}
        {choice(t("hsReview.dontKnow"), null)}
      </div>
    </div>
  );
}

function Facts({ run }: { run: HsRun }) {
  const t = useT("products");
  const id = useId();
  const fact = useFactText();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-1.5">
      <h4 id={id} className="eyebrow m-0">
        {t("hsReview.facts")}
      </h4>
      {run.facts.length === 0 ? (
        <NotStated className="text-[13px]" />
      ) : (
        <dl className="m-0 flex flex-col">
          {run.facts.map((f) => (
            <div key={f.id} className="grid gap-x-4 gap-y-0.5 border-t border-line-soft py-2 first:border-t-0 md:grid-cols-[180px_minmax(0,1fr)_auto]">
              <dt className="text-[12.5px] text-ink-4">{fact.label(f)}</dt>
              <dd className="m-0 min-w-0 text-[13px] text-ink [overflow-wrap:anywhere]">{fact.value(f)}</dd>
              <dd className="m-0 text-[12px] text-ink-4">{t(`hsReview.source.${f.source}`)}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
