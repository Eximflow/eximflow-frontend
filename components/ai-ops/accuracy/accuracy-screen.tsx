"use client";

// AI-12 Accuracy and shadow mode — per job the backend measures (GET /ai/accuracy): how often AI matched what staff did,
// with its interval and sample size, the verdict mix, critical errors, and the samples behind them
// (GET /ai/accuracy/{job}/samples). Owners promote from here (plan §6.7).
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { getApiMode } from "@/lib/api/core/config";
import { fieldErrorsOf, isApiError } from "@/lib/api/core/errors";
import { useAiEnabled } from "@/lib/api/me";
import { useAccuracy, useReviewSample, useShadowSamples, type AccuracyJobRead, type JobKey, type SampleFilters, type ShadowSample, type ShadowVerdict, type VerdictFilter } from "@/lib/api/autonomy";
import { isAutomationKey } from "@/lib/api/automations";
import { formatDate, formatRelative } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/cn";
import { useErrorText } from "@/lib/i18n/errors";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { subjectHref } from "@/components/shell/subject-links";
import { ErrorPanel, ListEmpty } from "@/components/patterns";
import { AiMark } from "@/components/ai";
import { Button, Checkbox, Drawer, Segmented, Textarea, useToast } from "@/components/ui";
import { IconAlert, IconCheck, IconChevronRight } from "@/components/ui/icons";
import { AiOffState } from "../ai-off";
import { ReadinessDrawer } from "../automations/readiness";
import { ModeChip } from "../desks/parts";
import { Chip, RateText, isOwnerOrAdmin, useActor, useAiT } from "../shared";

const VERDICTS: ShadowVerdict[] = ["match", "partial", "miss", "false_positive", "no_human_action"];
const VERDICT_BAR: Record<ShadowVerdict, string> = { match: "bg-ok", partial: "bg-action", miss: "bg-block", false_positive: "bg-warn", no_human_action: "bg-ink-6" };

function VerdictBar({ verdicts }: { verdicts: AccuracyJobRead["verdicts"] }) {
  const { t, tx } = useAiT();
  const total = VERDICTS.reduce((s, v) => s + (verdicts[v] ?? 0), 0);
  if (!total) return <span className="text-[12px] text-ink-4">{t("accuracy.noComparisons")}</span>;
  return (
    <div>
      <div className="flex h-2 w-full overflow-hidden rounded-full bg-subtle" role="img" aria-label={VERDICTS.filter((v) => verdicts[v]).map((v) => `${tx(`accuracy.verdicts.${v}`)} ${verdicts[v]}`).join(", ")}>
        {VERDICTS.map((v) => (verdicts[v] ? <span key={v} className={cn("h-full", VERDICT_BAR[v])} style={{ width: `${((verdicts[v] ?? 0) / total) * 100}%` }} /> : null))}
      </div>
      <ul className="m-0 mt-1.5 flex list-none flex-wrap gap-x-3 gap-y-0.5 p-0 text-[11.5px] text-ink-4">
        {VERDICTS.filter((v) => verdicts[v]).map((v) => (
          <li key={v} className="inline-flex items-center gap-1">
            <span aria-hidden="true" className={cn("size-1.5 rounded-full", VERDICT_BAR[v])} />
            {tx(`accuracy.verdicts.${v}`)} <span className="tabular-nums text-ink-3">{verdicts[v]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function JobRow({ j, onOpen, selected }: { j: AccuracyJobRead; onOpen: (() => void) | null; selected: boolean }) {
  const { t, tx } = useAiT();
  const now = useNow(60_000);
  return (
    <li className={cn("grid gap-x-5 gap-y-3 px-4 py-4 md:grid-cols-2 wide:grid-cols-[minmax(200px,1.1fr)_minmax(180px,1fr)_minmax(220px,1.3fr)_auto]", selected && "bg-action-tint/40")} data-job={j.job}>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="m-0 text-[14px] font-semibold text-ink">{j.name}</h3>
          <ModeChip mode={j.mode} />
        </div>
        <p className="m-0 mt-1 text-[12px] leading-[18px] text-ink-4">{j.description}</p>
        {j.critical_errors > 0 ? (
          <p className="m-0 mt-1 inline-flex items-center gap-1 text-[12px] font-medium text-block-ink">
            <IconAlert size={11} />
            {t("accuracy.critical", { count: j.critical_errors })}
          </p>
        ) : (
          <p className="m-0 mt-1 text-[12px] text-ink-4">{t("accuracy.noCritical")}</p>
        )}
        <p className="m-0 mt-0.5 text-[12px] text-ink-4">
          {j.last_run_at ? t("accuracy.lastRun", { when: formatRelative(j.last_run_at, now) }) : t("accuracy.noRuns")}
          {j.pending > 0 && <span> · {t("accuracy.pendingCount", { count: j.pending })}</span>}
        </p>
      </div>
      <div className="min-w-0">
        <div className="text-[11.5px] text-ink-4">{tx("accuracy.metrics.shadow_match")}</div>
        <RateText rate={j.match_rate} className="text-[15px]" />
        {j.field_accuracy && (
          <div className="mt-1.5">
            <div className="text-[11.5px] text-ink-4">{tx("accuracy.metrics.field_accuracy")}</div>
            <RateText rate={j.field_accuracy} />
          </div>
        )}
      </div>
      <div className="min-w-0">
        <div className="mb-1.5 text-[11.5px] text-ink-4">{t("accuracy.compared")}</div>
        <VerdictBar verdicts={j.verdicts} />
      </div>
      <div className="flex items-center gap-3 md:justify-end md:self-end wide:flex-col wide:items-end wide:self-auto">
        {onOpen && <Button size="sm" variant="secondary" onClick={onOpen} iconEnd={<IconChevronRight size={11} className="rtl:-scale-x-100" />} className="max-md:h-11 pointer-coarse:h-11">
          {t("accuracy.samples")}
        </Button>}
      </div>
    </li>
  );
}

/** "invoice_number" → "Invoice number". The backend's output keys are job-specific, so they are not translated. */
const humanKey = (k: string) => (k.charAt(0).toUpperCase() + k.slice(1)).replace(/_/g, " ");

function outputText(v: unknown): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  const j = JSON.stringify(v);
  return j.length > 240 ? `${j.slice(0, 237)}…` : j;
}

/** What the job would have done: the backend's typed output for that job, `summary` first. */
function OutputList({ output }: { output: ShadowSample["output"] }) {
  const entries = Object.entries(output).filter(([, v]) => v !== null && v !== undefined && v !== "");
  entries.sort(([a], [b]) => Number(b === "summary") - Number(a === "summary"));
  return (
    <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-[13px]">
      {entries.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-[12px] text-ink-4">{humanKey(k)}</dt>
          <dd className={cn("m-0 min-w-0 break-words", k === "summary" ? "font-medium text-ink" : "text-ink-2")}>{outputText(v)}</dd>
        </div>
      ))}
    </dl>
  );
}

function SampleCard({ s, canReview }: { s: ShadowSample; canReview: boolean }) {
  const { t, tx } = useAiT();
  const review = useReviewSample();
  const toast = useToast();
  const errorText = useErrorText();
  const now = useNow(60_000);
  const href = subjectHref(s.subject_type, s.subject_id);
  const m = s.match;
  const reviewed = !!s.reviewed;
  const [noting, setNoting] = useState(false);
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState<string | undefined>();
  const scores = m ? Object.entries(m.field_scores) : [];
  const scoreText = (v: unknown) => (typeof v === "number" ? (v >= 1 ? t("accuracy.scoreSame") : v <= 0 ? t("accuracy.scoreDifferent") : `${Math.round(v * 100)}%`) : outputText(v));
  return (
    <li className="flex flex-col gap-3 rounded-card border border-hairline bg-panel p-4" data-sample={s.id} data-status={s.status} data-reviewed={reviewed}>
      <div className="flex flex-wrap items-center gap-2 text-[12px] text-ink-4">
        {m ? <Chip tone={m.verdict === "miss" ? "block" : m.verdict === "partial" ? "info" : m.verdict === "match" ? "ok" : "warn"}>{tx(`accuracy.verdicts.${m.verdict}`)}</Chip> : <Chip tone="neutral">{tx("accuracy.verdicts.pending")}</Chip>}
        {m?.critical_error && <Chip tone="block" icon={<IconAlert size={10} />}>{t("accuracy.criticalBadge")}</Chip>}
        {href && (
          <Link href={href} className="hit">
            {t("accuracy.openRecord")}
          </Link>
        )}
        <span className="ms-auto">{formatRelative(s.created_at, now)}</span>
      </div>
      <div className="rounded-control border border-transparent px-3 py-2 ring-ai">
        <div className="mb-1 inline-flex items-center gap-1 text-[11.5px] font-medium text-ink-4">
          <AiMark size={10} />
          {t("accuracy.aiWould")}
        </div>
        <OutputList output={s.output} />
      </div>
      {m ? (
        <div className="rounded-control border border-hairline bg-subtle px-3 py-2">
          <div className="mb-0.5 text-[11.5px] font-medium text-ink-4">{t("accuracy.personDid")}</div>
          <p className="m-0 text-[13px] text-ink">{m.human_action_at ? t("accuracy.teamActed", { when: formatRelative(m.human_action_at, now) }) : t("accuracy.teamDidNothing")}</p>
          {m.fields_scored > 0 && <p className="m-0 mt-0.5 text-[12.5px] text-ink-3">{t("accuracy.fieldsMatched", { matched: m.fields_matched, scored: m.fields_scored })}</p>}
        </div>
      ) : (
        <p className="m-0 text-[12.5px] text-ink-4">{t("accuracy.notCompared", { when: formatDate(s.observe_until) })}</p>
      )}
      {scores.length > 0 && (
        <div className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-action" tabIndex={0} role="region" aria-label={t("accuracy.fieldsCompared")}>
          <table className="w-full border-collapse text-[12.5px]">
            <thead className="text-[11px] text-ink-4">
              <tr>
                <th scope="col" className="py-1 pe-3 text-start font-medium">{t("accuracy.field")}</th>
                <th scope="col" className="py-1 pe-3 text-start font-medium">{t("accuracy.score")}</th>
              </tr>
            </thead>
            <tbody>
              {scores.map(([field, v]) => (
                <tr key={field} className="border-t border-hairline">
                  <th scope="row" className="py-1.5 pe-3 text-start font-medium text-ink-3">{humanKey(field)}</th>
                  <td className={cn("py-1.5 pe-3", typeof v === "number" && v < 1 ? "text-block-ink" : "text-ink-2")}>{scoreText(v)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {reviewed ? (
        <div className="flex flex-col gap-0.5">
          <p className="m-0 inline-flex items-center gap-1.5 text-[12.5px] text-ok-ink">
            <IconCheck size={12} />
            {t("accuracy.reviewed")}
            {s.reviewed_at && <span className="text-ink-4"> · {formatRelative(s.reviewed_at, now)}</span>}
          </p>
          {s.review_note && <p className="m-0 text-[12.5px] text-ink-3" data-review-note>{s.review_note}</p>}
        </div>
      ) : canReview && m ? (
        noting ? (
          <form
            className="flex flex-col gap-2"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              const text = note.trim();
              if (!text) return setNoteError(t("accuracy.reviewNoteRequired"));
              setNoteError(undefined);
              review.mutate(
                { id: s.id, note: text },
                {
                  onSuccess: () => toast(t("accuracy.reviewedToast"), { tone: "ok" }),
                  onError: (err) => (isApiError(err, "validation") ? setNoteError(fieldErrorsOf(err.problem).note ?? errorText(err)) : toast(errorText(err), { tone: "block" })),
                },
              );
            }}
          >
            <Textarea label={t("accuracy.reviewNote")} hint={t("accuracy.reviewNoteHint")} value={note} onChange={setNote} rows={2} maxLength={2000} error={noteError} />
            <div className="flex gap-2">
              <Button type="submit" size="md" variant="primary" loading={review.isPending} className="max-md:h-11 pointer-coarse:h-11">
                {t("accuracy.reviewSave")}
              </Button>
              <Button type="button" size="md" variant="ghost" onClick={() => setNoting(false)} className="max-md:h-11 pointer-coarse:h-11">
                {t("accuracy.reviewCancel")}
              </Button>
            </div>
          </form>
        ) : (
          <div>
            <Button size="md" variant="secondary" onClick={() => setNoting(true)} className="max-md:h-11 pointer-coarse:h-11">
              {t("accuracy.markReviewed")}
            </Button>
          </div>
        )
      ) : null}
    </li>
  );
}

const VERDICT_FILTERS: (VerdictFilter | "all")[] = ["all", "match", "partial", "miss", "false_positive", "no_human_action", "pending"];

function Samples({ job, canReview, onChangeLevel }: { job: JobKey; canReview: boolean; onChangeLevel: (() => void) | null }) {
  const { t, tx } = useAiT();
  const [verdict, setVerdict] = useState<VerdictFilter | "all">("all");
  const [critical, setCritical] = useState(false);
  const [reviewedOnly, setReviewedOnly] = useState(false);
  const filters: SampleFilters = { ...(verdict !== "all" && { verdict }), ...(critical && { critical: true }), ...(reviewedOnly && { reviewed: true }) };
  const samples = useShadowSamples(job, filters);
  return (
    <div className="flex flex-col gap-3">
      {onChangeLevel && (
        <div className="flex flex-wrap items-center gap-2 rounded-control border border-hairline bg-subtle px-3 py-2.5 text-[12.5px] text-ink-3">
          <span className="min-w-0 flex-1">{t("accuracy.promoteHint")}</span>
          <Button size="sm" variant="secondary" onClick={onChangeLevel}>
            {t("accuracy.promote")}
          </Button>
        </div>
      )}
      <div className="flex flex-col gap-2" data-sample-filters>
        <Segmented size="sm" label={t("accuracy.filterVerdict")} value={verdict} onChange={setVerdict} items={VERDICT_FILTERS.map((k) => ({ key: k, label: k === "all" ? t("accuracy.all") : tx(`accuracy.verdicts.${k}`) }))} />
        <Checkbox checked={critical} onChange={setCritical} label={t("accuracy.criticalOnly")} />
        <Checkbox checked={reviewedOnly} onChange={setReviewedOnly} label={t("accuracy.reviewedOnly")} />
      </div>
      {samples.query.isLoading ? (
        <div className="skeleton h-40 rounded-card" aria-hidden="true" />
      ) : samples.query.error ? (
        <ErrorPanel error={samples.query.error} onRetry={() => samples.query.refetch()} compact />
      ) : !samples.items.length ? (
        <p className="m-0 py-6 text-center text-[13px] text-ink-4">{t("accuracy.noSamples")}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {samples.items.map((s) => (
            <SampleCard key={s.id} s={s} canReview={canReview} />
          ))}
        </ul>
      )}
      {samples.hasMore && (
        <Button variant="ghost" onClick={() => samples.loadMore()} loading={samples.isLoadingMore}>
          {t("common.loadMore")}
        </Button>
      )}
    </div>
  );
}

export function AccuracyScreen() {
  const { t } = useAiT();
  const ai = useAiEnabled();
  const actor = useActor();
  const acc = useAccuracy(ai.enabled);
  const params = useSearchParams();
  const router = useRouter();
  const job = (params.get("job") as JobKey | null) ?? null;
  const [readiness, setReadiness] = useState<JobKey | null>(null);
  const canManage = isOwnerOrAdmin(actor.role) && actor.permissions.includes("automations:manage");
  const canReview = actor.permissions.includes("settings:manage") || actor.permissions.includes("approvals:decide");
  const jobs = acc.data?.jobs ?? [];
  const nothingMeasured = !!acc.data && jobs.every((j) => j.runs === 0);
  const open = (j: JobKey | null) => router.replace(j ? `/ai/accuracy?job=${j}` : "/ai/accuracy", { scroll: false });

  if (!ai.loading && !ai.enabled)
    return (
      <div data-screen="AI-12">
        <PageHeader title={t("accuracy.title")} />
        <AiOffState feature={t("accuracy.title")} reason={ai.reason} />
      </div>
    );

  return (
    <div data-screen="AI-12">
      <PageHeader title={t("accuracy.title")} meta={acc.data ? t("accuracy.subtitle", { from: formatDate(acc.data.date_from), to: formatDate(acc.data.date_to) }) : undefined} />
      <PageBody>
        <p className="m-0 max-w-[820px] text-[13px] leading-5 text-ink-3">
          {t("accuracy.intro")} {getApiMode() === "mock" && <span className="font-medium text-ink-2">{t("accuracy.synthetic")}</span>}
        </p>
        <section aria-label={t("accuracy.jobs")} className="overflow-hidden rounded-card border border-hairline bg-panel shadow-raise">
          {acc.isLoading || (!acc.data && !acc.error) ? (
            <div className="flex flex-col gap-0" aria-hidden="true">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="border-b border-hairline p-4">
                  <div className="skeleton h-14 rounded" />
                </div>
              ))}
            </div>
          ) : acc.error ? (
            <ErrorPanel error={acc.error} onRetry={() => acc.refetch()} />
          ) : nothingMeasured ? (
            <ListEmpty title={t("accuracy.emptyTitle")} body={t("accuracy.emptyBody")} primary={{ label: t("accuracy.settingsLink"), href: "/settings/ai" }} />
          ) : (
            <ul className="m-0 list-none divide-y divide-hairline p-0">
              {jobs.map((j) => (
                <JobRow key={j.job} j={j} selected={j.job === job} onOpen={actor.permissions.includes("automations:manage") ? () => open(j.job) : null} />
              ))}
            </ul>
          )}
        </section>
        <p className="m-0 text-[12px] text-ink-4">{t("accuracy.publishing")}</p>
      </PageBody>
      <Drawer open={!!job} onClose={() => open(null)} size="md" title={job ? t("accuracy.samplesTitle", { job: jobs.find((j) => j.job === job)?.name ?? job }) : ""} description={t("accuracy.samplesHint")}>
        {job && <Samples key={job} job={job} canReview={canReview} onChangeLevel={canManage && isAutomationKey(job) ? () => setReadiness(job) : null} />}
      </Drawer>
      <ReadinessDrawer automation={readiness && isAutomationKey(readiness) ? readiness : null} onClose={() => setReadiness(null)} />
    </div>
  );
}
