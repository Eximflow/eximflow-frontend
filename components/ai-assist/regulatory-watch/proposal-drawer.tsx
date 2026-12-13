"use client";

import Link from "next/link";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { formatDate, formatDateTime, formatRelative } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { usePermission } from "@/lib/permissions";
import {
  approveBlocker,
  daysUntilEffective,
  effectiveState,
  rejectProblem,
  statusAfterApproval,
  statusTone,
  useApprovePackUpdate,
  type PackChangeProposal,
  usePackProposal,
  useRejectPackUpdate,
} from "@/lib/api/regulatory-watch";
import { citationHref } from "@/lib/api/purser";
import { AiLabel } from "@/components/ai";
import { Button, Drawer, Flag, Skeleton, SkeletonText, Textarea, useToast } from "@/components/ui";
import { IconAlert, IconCheck, IconCheckCircle, IconExternal, IconRules, IconXCircle } from "@/components/ui/icons";
import { ErrorPanel, StatusText } from "@/components/patterns";
import { CitationChip } from "@/components/purser/citation-chip";
import { DrawerSection, Facts, StaleDialog, isStale } from "../shared";
import { DiffFull, formatPackValue } from "./value";

/** AIA-03 drawer: one proposed pack change, its sources and second reading, and the decision. */
export function ProposalDrawer({ id, cached, onClose, onOpen }: { cached?: PackChangeProposal; id: string | null; onClose: () => void; onOpen: (id: string) => void }) {
  const t = useT("purser");
  const toast = useToast();
  const errorText = useErrorText();
  const canManage = usePermission("settings:manage");
  const q = usePackProposal(id, cached);
  const approve = useApprovePackUpdate(id ?? "");
  const reject = useRejectPackUpdate(id ?? "");
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const p = q.data;

  const close = () => {
    setNote("");
    setReason("");
    setRejecting(false);
    setProblem(null);
    onClose();
  };

  const blocker = p ? approveBlocker(p, canManage, note) : null;
  const open = p?.status === "proposed";
  const after = p ? statusAfterApproval(p) : "applied";
  const fail = (e: unknown) => (isStale(e) ? setStale(true) : setProblem(errorText(e)));

  const doApprove = () =>
    approve.mutate(
      { override_note: p && !p.second_opinion.agrees ? note.trim() : null },
      {
        onSuccess: (r) => {
          toast(r.status === "applied" ? t("regwatch.appliedToast") : t("regwatch.approvedToast", { date: formatDate(r.effective_from) }), { tone: "ok" });
          setProblem(null);
        },
        onError: fail,
      },
    );
  const doReject = () => {
    const rp = rejectProblem(reason);
    if (rp) return setProblem(t(`regwatch.reject_problem.${rp}`));
    reject.mutate(reason.trim(), {
      onSuccess: () => {
        toast(t("regwatch.rejectedToast"));
        setRejecting(false);
        setProblem(null);
      },
      onError: fail,
    });
  };

  const footer =
    p && open && canManage ? (
      <div className="flex w-full flex-col gap-3">
        {!p.second_opinion.agrees && !rejecting && <Textarea label={t("regwatch.overrideNote")} hint={t("regwatch.overrideHint")} value={note} onChange={setNote} rows={2} maxLength={500} />}
        {rejecting && <Textarea label={t("regwatch.rejectReason")} hint={t("regwatch.rejectHint")} value={reason} onChange={setReason} rows={2} maxLength={500} autoFocus />}
        {(problem || (blocker && blocker !== "override_note" && !rejecting)) && (
          <p role="alert" className="m-0 flex items-start gap-2 text-[12.5px] text-block-ink">
            <IconAlert size={13} className="mt-0.5 shrink-0" />
            {problem ?? t(`regwatch.blocked.${blocker!}`)}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2 max-md:flex-col-reverse max-md:items-stretch">
          {rejecting ? (
            <>
              <Button variant="ghost" onClick={() => setRejecting(false)}>
                {t("common.cancel")}
              </Button>
              <Button variant="danger" onClick={doReject} loading={reject.isPending}>
                {t("regwatch.rejectConfirm")}
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" onClick={() => setRejecting(true)}>
                {t("regwatch.reject")}
              </Button>
              <Button variant="primary" icon={<IconCheck size={14} />} onClick={doApprove} disabled={!!blocker} loading={approve.isPending}>
                {after === "applied" ? t("regwatch.approve") : t("regwatch.approveFuture", { date: formatDate(p.effective_from) })}
              </Button>
            </>
          )}
        </div>
      </div>
    ) : undefined;

  return (
    <Drawer
      open={!!id}
      onClose={close}
      size="md"
      title={p ? p.target_label : t("regwatch.title")}
      description={
        p ? (
          <span className="inline-flex items-center gap-1.5">
            <Flag country={p.pack === "EU" ? "EU" : p.pack} size={14} />
            {p.pack_name} · {t(`regwatch.kind.${p.kind}`)}
          </span>
        ) : undefined
      }
      footer={footer}
    >
      <div data-screen="AIA-03" className="flex flex-col">
        {q.isLoading && (
          <div className="flex flex-col gap-4 p-5">
            <SkeletonText lines={2} />
            <Skeleton className="h-24" />
            <Skeleton className="h-32" />
          </div>
        )}
        {q.error ? <ErrorPanel error={q.error} onRetry={() => void q.refetch()} compact /> : null}
        {p && q.diff && (
          <>
            <DrawerSection title={t("regwatch.summary")} aside={<StatusText tone={statusTone(p.status)}>{t(`regwatch.status.${p.status}`)}</StatusText>}>
              <p className="m-0 text-[13.5px] leading-[21px] text-ink-2">{p.summary}</p>
              <div className="mt-2">
                <AiLabel>{t("regwatch.readByAi", { date: formatRelative(p.detected_at) })}</AiLabel>
              </div>
            </DrawerSection>

            {p.status === "superseded" && p.superseded_by && (
              <div className="flex items-center justify-between gap-3 border-b border-line-soft bg-subtle px-5 py-3 text-[13px] text-ink-3">
                <span>{t("regwatch.blocked.superseded")}</span>
                <Button size="sm" variant="secondary" onClick={() => onOpen(p.superseded_by!)}>
                  {t("regwatch.openNewer")}
                </Button>
              </div>
            )}

            {p.decided_at && (
              <div className="border-b border-line-soft bg-subtle px-5 py-3 text-[13px] text-ink-3">
                <p className="m-0">{t("regwatch.decided", { status: t(`regwatch.status.${p.status}`), name: p.decided_by?.name ?? t("regwatch.someone"), date: formatDateTime(p.decided_at) })}</p>
                {p.decision_note && <p className="m-0 mt-1 text-ink-2">“{p.decision_note}”</p>}
              </div>
            )}

            <DrawerSection title={t("regwatch.change")}>
              <DiffFull p={p} diff={q.diff} />
              <Facts
                className="mt-4"
                items={[
                  {
                    label: t("regwatch.effectiveLabel"),
                    value: (
                      <span>
                        {formatDate(p.effective_from, { day: "numeric", month: "short", year: "numeric" })}
                        {p.effective_to ? ` – ${formatDate(p.effective_to, { day: "numeric", month: "short", year: "numeric" })}` : ""}
                        {p.status !== "rejected" && p.status !== "superseded" && (
                          <span className="ms-2 text-ink-4">
                            {effectiveState(p) === "future" ? t("regwatch.effectiveIn", { days: daysUntilEffective(p) }) : t(`regwatch.effective.${effectiveState(p)}`)}
                          </span>
                        )}
                      </span>
                    ),
                  },
                  { label: t("regwatch.target"), value: <span className="mono text-[12px] text-ink-3">{p.target_key}</span> },
                ]}
              />
            </DrawerSection>

            <DrawerSection title={t("regwatch.sources")} aside={<span className="text-[12px] text-ink-4">{t("regwatch.sourceCount", { count: p.citations.length })}</span>}>
              <ul className="m-0 flex list-none flex-col gap-3 p-0">
                {p.citations.map((c, i) => (
                  <li key={i} className="rounded-card border border-line p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="m-0 text-[13px] font-semibold text-ink">{c.regulator}</p>
                        <p className="m-0 text-[12.5px] text-ink-3">
                          {c.title} · {c.locator}
                        </p>
                      </div>
                      <span className={cn("inline-flex items-center gap-1 text-[12px] font-medium", c.quote_verified ? "text-ok-ink" : "text-warn-ink")}>
                        {c.quote_verified ? <IconCheckCircle size={13} /> : <IconAlert size={13} />}
                        {c.quote_verified ? t("regwatch.quoteVerified") : t("regwatch.quoteUnverified")}
                      </span>
                    </div>
                    <blockquote className="m-0 mt-3 border-s-2 border-line ps-3 text-[13px] italic leading-[20px] text-ink-2">“{c.quote}”</blockquote>
                    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink-4">
                      <span>{t("regwatch.retrieved", { date: formatDateTime(c.retrieved_at) })}</span>
                      <a href={c.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 font-medium">
                        {t("regwatch.openSource")}
                        <IconExternal size={11} />
                      </a>
                    </div>
                  </li>
                ))}
              </ul>
            </DrawerSection>

            <DrawerSection title={t("regwatch.secondOpinion")}>
              <div className={cn("flex items-start gap-2.5 rounded-card px-4 py-3 text-[13px] leading-5", p.second_opinion.agrees ? "bg-ok-tint text-ok-ink" : "bg-warn-tint text-warn-ink")}>
                {p.second_opinion.agrees ? <IconCheckCircle size={15} className="mt-0.5 shrink-0" /> : <IconXCircle size={15} className="mt-0.5 shrink-0" />}
                <div>
                  <p className="m-0 font-medium">{p.second_opinion.agrees ? t("regwatch.secondAgrees") : t("regwatch.secondDisagrees", { value: formatPackValue(t, p, p.second_opinion.proposed_value) })}</p>
                  {p.second_opinion.note && <p className="m-0 mt-0.5">{p.second_opinion.note}</p>}
                </div>
              </div>
            </DrawerSection>

            <DrawerSection title={t("regwatch.impactTitle")}>
              <p className="m-0 text-[13px] text-ink-3">{t("regwatch.impact", { count: p.impact.open_count })}</p>
              {p.impact.records.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {p.impact.records.map((r) => (
                    <CitationChip key={r.id} type={r.type} label={r.label} href={citationHref(r.type, r.id)} className="mx-0" />
                  ))}
                </div>
              )}
              {p.impact.rule_suggestions > 0 && (
                <Link href="/rule-packs" className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-medium">
                  <IconRules size={13} />
                  {t("regwatch.ruleSuggestions", { count: p.impact.rule_suggestions })}
                </Link>
              )}
            </DrawerSection>
            {!canManage && open && <p className="m-0 px-5 py-4 text-[12.5px] text-ink-4">{t("regwatch.blocked.no_permission")}</p>}
          </>
        )}
      </div>
      <StaleDialog open={stale} onClose={() => setStale(false)} onReload={() => void q.refetch()} noun={t("regwatch.noun")} />
    </Drawer>
  );
}
