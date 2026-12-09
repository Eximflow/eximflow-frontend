"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Popover as RP } from "radix-ui";
import type { Evidence } from "@/lib/api/core/types";
import { cn } from "@/lib/cn";
import { useUiT } from "@/components/ui/i18n";
import { IconChat, IconChevronRight, IconDoc, IconMail } from "@/components/ui/icons";
import m from "@/components/ui/motion.module.css";
import { surface } from "@/components/ui/styles";
import { AiLabel, Confidence } from "./mark";

/** Where an evidence item opens: the document at the page with the box highlighted, or the message with the quote. */
export function evidenceHref(e: Evidence): string | null {
  if (!e.document_id) return null;
  if (e.document_id.startsWith("msg_")) return `/inbox?message=${encodeURIComponent(e.document_id)}${e.quote ? `&quote=${encodeURIComponent(e.quote.slice(0, 120))}` : ""}`;
  const params = new URLSearchParams();
  if (e.page) params.set("page", String(e.page));
  if (e.bbox) params.set("box", e.bbox.join(","));
  const qs = params.toString();
  return `/documents/${encodeURIComponent(e.document_id)}${qs ? `?${qs}` : ""}`;
}

function SourceIcon({ e }: { e: Evidence }) {
  const id = e.document_id ?? "";
  if (id.startsWith("msg_")) return /whatsapp/i.test(e.source_label) ? <IconChat size={13} /> : <IconMail size={13} />;
  return <IconDoc size={13} />;
}

/**
 * Link to the evidence behind an AI value: the source, the quoted span, and the page. Opens the document at the
 * page with the box highlighted (`onOpen` overrides navigation, e.g. to scroll a PdfViewer beside the form).
 */
export function EvidenceLink({ evidence, onOpen, className, compact }: { evidence: Evidence; onOpen?: (e: Evidence) => void; className?: string; compact?: boolean }) {
  const t = useUiT();
  const href = evidenceHref(evidence);
  // An aria-label replaces the content, so the "Unverified" badge is part of the name.
  const name = t("ai.openEvidence", { source: evidence.source_label }) + (evidence.verified === false ? `, ${t("ai.unverified")}` : "");
  const body = (
    <>
      <span className="shrink-0 text-ink-4">
        <SourceIcon e={evidence} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium text-ink-2">{evidence.source_label}</span>
        {!compact && evidence.quote && <q className="block truncate text-[12px] italic text-ink-4 before:content-['“'] after:content-['”']">{evidence.quote}</q>}
      </span>
      {evidence.verified === false && <span className="shrink-0 rounded-full bg-warn-tint px-1.5 text-[11px] font-medium text-warn-ink">{t("ai.unverified")}</span>}
      {evidence.page && <span className="shrink-0 text-[11.5px] tabular-nums text-ink-4">{t("ai.page", { page: evidence.page })}</span>}
      <IconChevronRight size={12} className="shrink-0 text-ink-5 rtl:-scale-x-100" />
    </>
  );
  const cls = cn("flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-start text-[12.5px] transition-colors hover:bg-subtle touch:min-h-11", className);
  if (onOpen)
    return (
      <button type="button" onClick={() => onOpen(evidence)} className={cls} aria-label={name}>
        {body}
      </button>
    );
  if (href)
    return (
      <Link href={href} className={cn(cls, "text-inherit hover:text-inherit")} aria-label={name}>
        {body}
      </Link>
    );
  return <span className={cls}>{body}</span>;
}

export interface Explanation {
  /** One or two sentences. */
  reasoning?: string;
  confidence?: number;
  evidence?: Evidence[];
  provenance?: { model?: string; prompt_version?: string; run_id?: string };
}

/** "Why?" — the reasoning in a sentence or two, the sources, and provenance in a disclosure. */
export function ExplainPopover({ explanation, trigger, onOpenEvidence, label }: { explanation: Explanation; trigger?: ReactNode; onOpenEvidence?: (e: Evidence) => void; label?: string }) {
  const t = useUiT();
  const [open, setOpen] = useState(false);
  return (
    <RP.Root open={open} onOpenChange={setOpen}>
      <RP.Trigger asChild>
        {trigger ?? (
          <button type="button" className="hit-y inline-flex h-6 items-center rounded-md px-1.5 text-[12px] font-medium text-action hover:bg-action-tint max-md:h-9" aria-label={label ?? t("ai.why")}>
            {t("ai.why")}
          </button>
        )}
      </RP.Trigger>
      <RP.Portal>
        <RP.Content side="bottom" align="start" sideOffset={6} collisionPadding={8} className={cn(m.pop, surface, "z-[128] w-[340px] max-w-[calc(100vw-16px)] p-0")}>
          <div className="flex items-center justify-between gap-2 border-b border-hairline px-3.5 py-2.5">
            <AiLabel>{t("ai.whyTitle")}</AiLabel>
            {explanation.confidence !== undefined && <Confidence value={explanation.confidence} />}
          </div>
          <div className="flex flex-col gap-3 px-3.5 py-3">
            {explanation.reasoning ? <p className="m-0 text-[13px] leading-5 text-ink-2">{explanation.reasoning}</p> : <p className="m-0 text-[13px] text-ink-4">{t("ai.noReasoning")}</p>}
            {!!explanation.evidence?.length && (
              <div className="flex flex-col gap-0.5">
                <div className="eyebrow">{t("ai.sources")}</div>
                <div className="-mx-2 flex flex-col">
                  {explanation.evidence.map((e, i) => (
                    <EvidenceLink key={i} evidence={e} onOpen={onOpenEvidence ? (x) => { setOpen(false); onOpenEvidence(x); } : undefined} />
                  ))}
                </div>
              </div>
            )}
            {explanation.provenance && (
              <details className="group text-[12px] text-ink-4">
                <summary className="cursor-pointer list-none select-none rounded-sm hover:text-ink-2 [&::-webkit-details-marker]:hidden">
                  <span className="inline-flex items-center gap-1">
                    <IconChevronRight size={11} className="transition-transform group-open:rotate-90 rtl:-scale-x-100" />
                    {t("ai.details")}
                  </span>
                </summary>
                <dl className="mono m-0 mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[11.5px]">
                  {explanation.provenance.model && (
                    <>
                      <dt>{t("ai.model")}</dt>
                      <dd className="m-0 text-ink-3">{explanation.provenance.model}</dd>
                    </>
                  )}
                  {explanation.provenance.prompt_version && (
                    <>
                      <dt>{t("ai.prompt")}</dt>
                      <dd className="m-0 text-ink-3">{explanation.provenance.prompt_version}</dd>
                    </>
                  )}
                  {explanation.provenance.run_id && (
                    <>
                      <dt>{t("ai.run")}</dt>
                      <dd className="m-0 text-ink-3">{explanation.provenance.run_id}</dd>
                    </>
                  )}
                </dl>
              </details>
            )}
          </div>
        </RP.Content>
      </RP.Portal>
    </RP.Root>
  );
}
