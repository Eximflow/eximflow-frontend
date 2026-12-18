// INB-06 AI summary and suggestions (the smart-inbox card in a thread): intent, facts with evidence, linked records,
// promises captured, fraud flags and suggested next steps. Drafting a reply creates an approval; nothing is sent.
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { usePermission } from "@/lib/permissions";
import { cn } from "@/lib/cn";
import { useT, useLocale } from "@/lib/i18n";
import { formatConfidence, formatDateTime, formatRelative } from "@/lib/format";
import { useErrorText } from "@/lib/i18n/errors";
import type { ApiError } from "@/lib/api/core";
import { Button, Dialog, Textarea, Tooltip, useToast } from "@/components/ui";
import { AiMark, Confidence } from "@/components/ai";
import { IconAlert, IconCheck, IconChevronDown, IconLink, IconLock, IconSpark } from "@/components/ui/icons";
import { confidentCandidate, smartCard, type ThreadAnalysis, type ThreadDetail, type DraftBlocker, type SuggestedAction } from "@/lib/api/inbox";
import { useDraftReply, useLinkThread, useThreadAnalysis } from "@/lib/api/inbox/hooks";

const TONE_DOT = { block: "bg-block", warn: "bg-warn", ok: "bg-ok", info: "bg-action", neutral: "bg-ink-5" } as const;

export function languageName(code: string | null, locale: string): string | null {
  if (!code) return null;
  try {
    return new Intl.DisplayNames([locale], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

export interface SmartCardActions {
  onEvidence: (quote: string) => void;
  onReply: () => void;
  onLink: () => void;
  onDraft: () => void;
  onAttachments: () => void;
}

export function SmartCard({ thread, draftBlocked, actions }: { thread: ThreadDetail; draftBlocked: DraftBlocker | null; actions: SmartCardActions }) {
  const t = useT("inbox");
  const locale = useLocale();
  const analysis = useThreadAnalysis(thread.id);
  const err = analysis.error as ApiError | null;

  if (analysis.isLoading)
    return (
      <section className="rounded-card p-4 ring-ai" aria-hidden="true">
        <span className="skeleton block h-4 w-40" />
        <span className="skeleton mt-3 block h-3.5 w-full" />
        <span className="skeleton mt-2 block h-3.5 w-2/3" />
      </section>
    );
  if (err)
    return (
      <section className="flex items-center gap-2.5 rounded-card border border-dashed border-line px-4 py-3 text-[13px] text-ink-3">
        <AiMark size={14} />
        {err.status === 404 ? t("card.notRead") : err.code === "ai_feature_disabled" ? t("card.off") : t("card.failed")}
      </section>
    );
  if (!analysis.data) return null;
  return <SmartCardBody a={analysis.data} thread={thread} draftBlocked={draftBlocked} actions={actions} locale={locale} />;
}

function SmartCardBody({ a, thread, draftBlocked, actions, locale }: { a: ThreadAnalysis; thread: ThreadDetail; draftBlocked: DraftBlocker | null; actions: SmartCardActions; locale: string }) {
  const t = useT("inbox");
  const toast = useToast();
  const errorText = useErrorText();
  const canLink = usePermission("trade:write");
  const card = smartCard(a);
  const best = confidentCandidate(a);
  const link = useLinkThread();
  const [open, setOpen] = useState(true);
  const lang = languageName(card.language, locale);
  const linkTo = (target: { target_type: string; target_id: string; label: string }) =>
    link.mutate(
      { id: thread.id, version: thread.version, body: target.target_type === "shipment" ? { shipment_id: target.target_id, order_id: null, ignore: false } : { order_id: target.target_id, shipment_id: null, ignore: false } },
      { onSuccess: () => toast(t("link.done", { label: target.label }), { tone: "ok" }), onError: (e) => toast(errorText(e), { tone: "block" }) },
    );

  return (
    <section aria-labelledby={`card-${thread.id}`} data-screen="INB-06" className="overflow-hidden rounded-card shadow-raise ring-ai">
      <header className="flex items-center gap-2.5 px-4 pt-3.5">
        <AiMark size={16} />
        <h3 id={`card-${thread.id}`} className="m-0 flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-[13.5px] font-semibold">
          {card.intentLabel ?? t("card.title")}
          {card.secondary.map((s) => (
            <span key={s} className="rounded-full bg-canvas px-2 py-0.5 text-[11px] font-medium text-ink-3">
              {t(`intents.${s}`)}
            </span>
          ))}
        </h3>
        {card.confidence !== null && <Confidence value={card.confidence} threshold={0.75} />}
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={open ? t("card.collapse") : t("card.expand")} className="flex size-7 items-center justify-center rounded-control text-ink-4 hover:bg-subtle hover:text-ink max-md:size-11 pointer-coarse:size-11">
          <IconChevronDown size={14} className={cn("transition-transform", !open && "-rotate-90")} />
        </button>
      </header>
      {open && (
        <div className="flex flex-col gap-4 px-4 pb-4 pt-2">
          {card.summary && <p className="m-0 text-[13.5px] leading-5 text-ink-2">{card.summary}</p>}
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-ink-4">
            {card.translated && lang && <span>{t("card.translated", { language: lang })}</span>}
            {card.lowConfidence && (
              <span className="inline-flex items-center gap-1 font-medium text-warn-ink">
                <IconAlert size={12} />
                {t("card.checkThis")}
              </span>
            )}
            {card.status && card.status !== "completed" && <span className="text-warn-ink">{t(`card.status.${card.status}`)}</span>}
          </div>

          {(card.risk.flags.length > 0 || card.risk.held) && (
            <div className="rounded-control border border-block-line bg-block-tint/60 px-3 py-2.5">
              <p className="m-0 flex items-center gap-1.5 text-[12.5px] font-semibold text-block-ink">
                {card.risk.held ? <IconLock size={12} /> : <IconAlert size={12} />}
                {card.risk.held ? t("card.heldTitle") : t("card.riskTitle")}
              </p>
              <ul className="m-0 mt-1 flex list-none flex-col gap-0.5 p-0 text-[12.5px] text-ink-2">
                {card.risk.flags.map((f) => (
                  <li key={f}>{t(`riskLong.${f}`)}</li>
                ))}
              </ul>
            </div>
          )}

          {card.facts.length > 0 && (
            <Block title={t("card.facts")}>
              <dl className="m-0 grid grid-cols-[minmax(96px,auto)_1fr] gap-x-4 gap-y-1.5 text-[13px]">
                {card.facts.map((f, i) => (
                  <div key={`${f.kind}-${i}`} className="contents">
                    <dt className="text-ink-4">{f.label}</dt>
                    <dd className="m-0 min-w-0">
                      <button type="button" onClick={() => actions.onEvidence(f.evidence)} className="text-start text-ink underline decoration-ink-6 decoration-dotted underline-offset-[3px] hover:text-action hover:decoration-action" title={t("card.showEvidence")}>
                        {f.value}
                      </button>
                    </dd>
                  </div>
                ))}
              </dl>
            </Block>
          )}
          {card.unverifiedFacts.length > 0 && (
            <Block title={t("card.unverified")} tone="warn">
              <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[13px]">
                {card.unverifiedFacts.map((f, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="text-ink-4">{f.label}</span>
                    <span className="text-ink-2">{f.value}</span>
                  </li>
                ))}
              </ul>
            </Block>
          )}

          <Block title={t("card.linked")}>
            {thread.link_status === "linked" ? (
              <p className="m-0 flex items-center gap-1.5 text-[13px] text-ink-2">
                <IconCheck size={13} className="text-ok" />
                {a.latest?.link_decision === "auto_linked" ? t("card.autoLinked", { label: a.latest.link_label ?? "" }) : t("card.alreadyLinked", { label: a.latest?.link_label ?? t("card.record") })}
              </p>
            ) : thread.link_status === "ignored" ? (
              <p className="m-0 text-[13px] text-ink-3">{t("card.ignored")}</p>
            ) : card.linkCandidates.length === 0 ? (
              <div className="flex items-center justify-between gap-2">
                <p className="m-0 text-[13px] text-ink-3">{t("card.noCandidates")}</p>
                {canLink && (<Button size="sm" variant="secondary" onClick={actions.onLink}>
                  {t("actions.link")}
                </Button>)}
              </div>
            ) : (
              <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                {card.linkCandidates.slice(0, 3).map((c) => (
                  <li key={c.target_id} className="flex items-center gap-3 rounded-control border border-line-soft px-3 py-2">
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="mono text-[12.5px] text-ink">{c.label}</span>
                      <span className="truncate text-[12px] text-ink-4">{c.reasons.join(" · ")}</span>
                    </span>
                    <span className="tabular text-[12px] text-ink-4">{formatConfidence(c.score)}</span>
                    {canLink && (<Button size="sm" variant={best?.target_id === c.target_id ? "primary" : "secondary"} icon={<IconLink size={12} />} onClick={() => linkTo(c)} loading={link.isPending && link.variables?.body.shipment_id === c.target_id}>
                      {t("card.linkTo", { label: c.label })}
                    </Button>)}
                  </li>
                ))}
              </ul>
            )}
          </Block>

          {card.promises.length > 0 && (
            <Block title={t("card.promises")}>
              <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                {card.promises.map((p) => (
                  <li key={p.id} className="flex items-start gap-2.5 text-[13px]">
                    <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", TONE_DOT[p.tone])} aria-hidden="true" />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      {p.evidence ? (
                        <button type="button" onClick={() => actions.onEvidence(p.evidence!)} className="text-start text-ink hover:text-action">
                          {p.promise}
                        </button>
                      ) : (
                        <span className="text-ink">{p.promise}</span>
                      )}
                      <span className="flex flex-wrap gap-x-2 text-[12px] text-ink-4">
                        <Tooltip content={formatDateTime(p.dueAt, { zone: true })}>
                          <span className={cn(p.late && "font-medium text-block-ink")} suppressHydrationWarning>
                            {t("card.promiseDue", { when: formatRelative(p.dueAt) })}
                          </span>
                        </Tooltip>
                        <span>{t(`promise.${p.status}`)}</span>
                        {p.approvalId && (
                          <Link href={`/approvals?id=${encodeURIComponent(p.approvalId)}`} className="text-action">
                            {t("card.followUpDrafted")}
                          </Link>
                        )}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </Block>
          )}

          {card.suggested.length > 0 && (
            <Block title={t("card.suggested")}>
              <div className="flex flex-wrap gap-1.5">
                {card.suggested.map((s, i) => (
                  <SuggestedButton key={`${s.kind}-${i}`} s={s} thread={thread} actions={actions} draftBlocked={draftBlocked} />
                ))}
              </div>
            </Block>
          )}

          {(a.latest?.attachments ?? []).length > 0 && (
            <p className="m-0 text-[12px] text-ink-4">
              <button type="button" onClick={actions.onAttachments} className="hover:text-action">
                {t("card.attachmentsRouted", { count: a.latest!.attachments.length })}
              </button>
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-soft pt-3">
            <Button variant="ai" size="sm" icon={<IconSpark size={13} />} onClick={actions.onDraft} disabled={!!draftBlocked} title={draftBlocked ? t(`draft.blocked.${draftBlocked}`) : undefined}>
              {t("draft.button")}
            </Button>
            <details className="text-[11.5px] text-ink-4">
              <summary className="cursor-pointer select-none hover:text-ink">{t("card.provenance")}</summary>
              <p className="m-0 mt-1">{t("card.model", { model: card.provenance.model ?? t("card.unknown"), prompt: card.provenance.promptVersion ?? t("card.unknown") })}</p>
              {a.latest?.created_at && <p className="m-0">{t("card.readAt", { when: formatDateTime(a.latest.created_at) })}</p>}
            </details>
          </div>
          {draftBlocked && draftBlocked !== "ai_off" && <p className="-mt-2 m-0 text-[12px] text-ink-4">{t(`draft.blocked.${draftBlocked}`)}</p>}
        </div>
      )}
    </section>
  );
}

function Block({ title, children, tone }: { title: string; children: React.ReactNode; tone?: "warn" }) {
  return (
    <div className="flex flex-col gap-1.5">
      <h4 className={cn("eyebrow m-0", tone === "warn" && "text-warn-ink")}>{title}</h4>
      {children}
    </div>
  );
}

function SuggestedButton({ s, thread, actions, draftBlocked }: { s: SuggestedAction; thread: ThreadDetail; actions: SmartCardActions; draftBlocked: DraftBlocker | null }) {
  const t = useT("inbox");
  const canLink = usePermission("trade:write");
  const cls = "inline-flex h-7 items-center gap-1.5 rounded-full border border-line bg-panel px-3 text-[12.5px] text-ink-2 hover:border-ink-6 hover:text-ink max-md:h-11 pointer-coarse:h-11";
  if (s.approval_id)
    return (
      <Link href={`/approvals?id=${encodeURIComponent(s.approval_id)}`} className={cls}>
        {s.label} · {t("card.inApprovals")}
      </Link>
    );
  const party = thread.party_id ? `&party=${encodeURIComponent(thread.party_id)}` : "";
  switch (s.kind) {
    case "quotation":
      return (
        <Link href={`/sales/quotations/new?from_thread=${encodeURIComponent(thread.id)}${party}`} className={cls}>
          {s.label}
        </Link>
      );
    case "record_payment":
      return (
        <Link href={`/payments?new=1&from_thread=${encodeURIComponent(thread.id)}${party}`} className={cls}>
          {s.label}
        </Link>
      );
    case "link":
      if (!canLink) return null;
      return (
        <button type="button" onClick={actions.onLink} className={cls}>
          {s.label}
        </button>
      );
    case "review_attachments":
      return (
        <button type="button" onClick={actions.onAttachments} className={cls}>
          {s.label}
        </button>
      );
    default:
      return (
        <button type="button" onClick={draftBlocked ? actions.onReply : actions.onDraft} className={cls}>
          {s.label}
        </button>
      );
  }
}

/** "Draft with AI": an instruction for the reply; the draft waits in Approvals. */
export function DraftReplyDialog({ threadId, onClose }: { threadId: string; onClose: () => void }) {
  const t = useT("inbox");
  const toast = useToast();
  const errorText = useErrorText();
  const router = useRouter();
  const draft = useDraftReply();
  const [instruction, setInstruction] = useState("");
  const submit = () =>
    draft.mutate(
      { id: threadId, instruction: instruction.trim() },
      {
        onSuccess: (r) => {
          toast(t("draft.done"), { tone: "ok", action: { label: t("draft.open"), onClick: () => router.push(`/approvals?id=${encodeURIComponent(r.approval.id)}`) } });
          onClose();
        },
        onError: (e) => toast(errorText(e), { tone: "block" }),
      },
    );
  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      title={
        <span className="inline-flex items-center gap-2">
          <AiMark size={16} />
          {t("draft.title")}
        </span>
      }
      description={t("draft.description")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="ai" icon={<IconSpark size={13} />} onClick={submit} disabled={!instruction.trim()} loading={draft.isPending}>
            {t("draft.submit")}
          </Button>
        </>
      }
    >
      <div className="px-5 py-4">
        <Textarea label={t("draft.instruction")} required value={instruction} onChange={setInstruction} maxLength={1000} rows={3} placeholder={t("draft.placeholder")} />
      </div>
    </Dialog>
  );
}
