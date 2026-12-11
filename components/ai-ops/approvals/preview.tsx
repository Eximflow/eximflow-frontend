"use client";

/**
 * AI-03 preview of what will happen: the message (with the editor for E), freight quotes as a comparison table,
 * and decision fields for everything else. Messages keep the language they'll be sent in (`dir="auto"`).
 */
import { Fragment, type ReactNode } from "react";
import type { Approval, FindingRead } from "@/lib/api/approvals";
import { quotesOf, wordDiff, type MessageView } from "@/lib/api/approvals/logic";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/cn";
import { HiddenForRole, MoneyText, Pill, TextInput, Textarea } from "@/components/ui";
import { IconAlert, IconArrowRight, IconClose, IconPaperclip } from "@/components/ui/icons";
import { Chip, useAiT } from "../shared";

export interface MessageDraft {
  subject: string | null;
  body: string;
  attachments: string[];
}

export function draftFrom(m: MessageView): MessageDraft {
  return { subject: m.subject, body: m.body, attachments: [...m.attachments] };
}

/** Highlights the scanner's excerpts inside the body ("Edit the message first"). */
function highlight(body: string, findings: readonly FindingRead[]): ReactNode {
  const excerpts = findings.map((f) => f.excerpt).filter((x) => x && body.includes(x));
  if (!excerpts.length) return body;
  const parts: ReactNode[] = [];
  let rest = body;
  let key = 0;
  while (rest) {
    const hits = excerpts.map((x) => ({ x, i: rest.indexOf(x) })).filter((h) => h.i >= 0).sort((a, b) => a.i - b.i);
    if (!hits.length) {
      parts.push(rest);
      break;
    }
    const { x, i } = hits[0];
    parts.push(rest.slice(0, i));
    parts.push(
      <mark key={key++} className="rounded-[4px] bg-block-tint px-0.5 text-block-ink ring-1 ring-block-line">
        {x}
      </mark>,
    );
    rest = rest.slice(i + x.length);
  }
  return parts;
}

export function MessagePreview({ approval, message, editing, draft, onDraft, channelLabel }: { approval: Approval; message: MessageView; editing: boolean; draft: MessageDraft | null; onDraft: (d: MessageDraft) => void; channelLabel: string | null }) {
  const { t } = useAiT();
  const d = draft ?? draftFrom(message);
  const names = new Map(message.attachments.map((id, i) => [id, message.attachment_names[i] ?? id]));
  // #229 out-of-date: the proposal's attachments whose document changed after issue (read defensively: the key is not in the typed payload)
  const staleIds = new Set(Array.isArray(approval.payload?.out_of_date_document_ids) ? (approval.payload.out_of_date_document_ids as unknown[]).filter((x): x is string => typeof x === "string") : []);
  const findings = approval.scan_findings;
  // #229 out-of-date: flagged ids that are not attachments themselves (items inside an attached set)
  const staleInSet = [...staleIds].filter((id) => !message.attachments.includes(id)).length;
  return (
    <div className="overflow-hidden rounded-control border border-hairline bg-subtle">
      <div className="flex flex-wrap items-center gap-2 border-b border-hairline px-3 py-2 text-[12px] text-ink-4">
        <span className="font-medium text-ink-3">{channelLabel ? t("approvals.draftOn", { channel: channelLabel }) : t("approvals.draft")}</span>
        {message.language && <Chip className="h-5 uppercase">{message.language}</Chip>}
        {editing && <span className="ms-auto font-medium text-action">{t("approvals.editing")}</span>}
      </div>
      {editing ? (
        <div className="flex flex-col gap-3 p-3">
          {message.subject !== null && <TextInput label={t("approvals.subject")} value={d.subject ?? ""} onChange={(v) => onDraft({ ...d, subject: v })} maxLength={300} id="approval-edit-subject" />}
          <Textarea id="approval-edit-body" label={t("approvals.body")} value={d.body} onChange={(v) => onDraft({ ...d, body: v })} rows={8} maxRows={20} maxLength={20000} dir="auto" error={d.body.trim() ? undefined : t("approvals.bodyEmpty")} />
          {d.attachments.length > 0 && (
            <div>
              <div className="mb-1.5 text-[12px] font-medium text-ink-3">{t("approvals.attachments")}</div>
              <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
                {d.attachments.map((id) => (
                  <li key={id} className="inline-flex h-7 items-center gap-1.5 rounded-chip border border-line bg-panel ps-2 text-[12px] text-ink-2">
                    <IconPaperclip size={12} />
                    {names.get(id) ?? id}
                    {staleIds.has(id) && <Pill tone="warn">{t("approvals.outOfDate")}</Pill>}
                    <button type="button" aria-label={t("approvals.removeAttachment", { name: names.get(id) ?? id })} onClick={() => onDraft({ ...d, attachments: d.attachments.filter((x) => x !== id) })} className="flex h-full items-center px-1.5 text-ink-4 hover:text-block-ink max-md:min-w-11 max-md:justify-center">
                      <IconClose size={11} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="m-0 text-[12px] text-ink-4">{t("approvals.recipientsLocked")}</p>
        </div>
      ) : (
        <div className="px-3 py-2.5">
          {message.subject && (
            <div dir="auto" className="mb-1.5 text-[13px] font-semibold text-ink">
              {message.subject}
            </div>
          )}
          <div dir="auto" className="whitespace-pre-wrap break-words text-[13px] leading-5 text-ink-2">
            {highlight(message.body, findings)}
          </div>
          {message.attachments.length > 0 && (
            <ul className="m-0 mt-2.5 flex list-none flex-wrap gap-1.5 p-0">
              {message.attachments.map((id) => (
                <li key={id} className="inline-flex h-6 items-center gap-1 rounded-chip border border-line bg-panel px-2 text-[12px] text-ink-3">
                  <IconPaperclip size={11} />
                  {names.get(id)}
                  {staleIds.has(id) && <Pill tone="warn">{t("approvals.outOfDate")}</Pill>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {/* #229 out-of-date */}
      {staleInSet > 0 && (
        <p role="status" className="m-0 flex items-center gap-1.5 border-t border-hairline px-3 py-2 text-[12.5px] text-warn-ink">
          <IconAlert size={12} className="shrink-0" />
          {t("approvals.outOfDateInSet", { count: staleInSet })}
        </p>
      )}
      {findings.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-1 border-t border-block-line bg-block-tint px-3 py-2 text-[12.5px] text-block-ink">
          {findings.map((f, i) => (
            <li key={i} className="flex items-start gap-1.5">
              <IconAlert size={12} className="mt-0.5 shrink-0" />
              <span>
                <span className="font-medium">{f.label}</span> · <span className="mono break-all">{f.excerpt}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Freight quotes compared, the recommended one marked; prices are supplier costs ("Hidden for your role"). */
export function QuotesTable({ payload, canSeeCosts }: { payload: Record<string, unknown>; canSeeCosts: boolean }) {
  const { t } = useAiT();
  const quotes = quotesOf(payload);
  if (!quotes.length) return null;
  return (
    <div className="overflow-x-auto rounded-control border border-hairline focus-visible:outline-2 focus-visible:outline-action" tabIndex={0} role="region" aria-label={t("approvals.quotes.caption")}>
      <table className="w-full min-w-[600px] border-collapse whitespace-nowrap text-[12.5px]">
        <caption className="sr-only">{t("approvals.quotes.caption")}</caption>
        <thead className="bg-subtle text-start text-[11.5px] text-ink-4">
          <tr>
            <th scope="col" className="px-3 py-2 text-start font-medium">{t("approvals.quotes.provider")}</th>
            <th scope="col" className="px-3 py-2 text-end font-medium">{t("approvals.quotes.price")}</th>
            <th scope="col" className="px-3 py-2 text-end font-medium">{t("approvals.quotes.transit")}</th>
            <th scope="col" className="px-3 py-2 text-end font-medium">{t("approvals.quotes.freeDays")}</th>
            <th scope="col" className="px-3 py-2 text-end font-medium">{t("approvals.quotes.validUntil")}</th>
          </tr>
        </thead>
        <tbody>
          {quotes.map((q) => (
            <tr key={q.provider} className={cn("border-t border-hairline", q.recommended && "bg-action-tint/50")}>
              <th scope="row" className="px-3 py-2 text-start font-medium text-ink">
                <span className="flex flex-wrap items-center gap-1.5">
                  {q.provider}
                  {q.recommended && <Chip tone="info" className="h-5">{t("approvals.quotes.recommended")}</Chip>}
                </span>
                {q.basis && <span className="block text-[11.5px] font-normal text-ink-4">{q.basis}</span>}
              </th>
              <td className="px-3 py-2 text-end tabular-nums">{canSeeCosts ? <MoneyText amount={q.price.amount} currency={q.price.currency} /> : <HiddenForRole />}</td>
              <td className="px-3 py-2 text-end tabular-nums text-ink-2">{q.transit_days !== null ? t("approvals.quotes.days", { count: q.transit_days }) : "—"}</td>
              <td className="px-3 py-2 text-end tabular-nums text-ink-2">{q.free_days !== null ? t("approvals.quotes.days", { count: q.free_days }) : "—"}</td>
              <td className="px-3 py-2 text-end tabular-nums text-ink-3">{q.valid_until ? formatDate(q.valid_until) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const HIDDEN_KEYS = new Set(["options", "body", "subject", "attachments", "attachment_names", "template", "language", "memory_id", "document_id", "out_of_date_document_ids" /* #229 out-of-date */]);

const humanKey = (k: string) => {
  const s = k.replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
};

function valueText(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return v.map(valueText).filter(Boolean).join(", ");
  if (typeof v === "object") return Object.entries(v as Record<string, unknown>).map(([k, x]) => `${humanKey(k)}: ${valueText(x) ?? "—"}`).join(" · ");
  return null;
}

/** Decision fields (bank details, filings, amendments, rules): "from → to" changes and the rest as label/value. */
export function DecisionFields({ payload }: { payload: Record<string, unknown> }) {
  const { t } = useAiT();
  const changes = Array.isArray(payload.changes) ? (payload.changes as { field?: string; from?: unknown; to?: unknown }[]) : [];
  const rest = Object.entries(payload).filter(([k, v]) => k !== "changes" && !HIDDEN_KEYS.has(k) && valueText(v) !== null);
  if (!changes.length && !rest.length) return null;
  return (
    <div className="rounded-control border border-hairline bg-subtle px-3 py-2.5 text-[13px]">
      {changes.length > 0 && (
        <dl className="m-0 grid grid-cols-[minmax(0,auto)_1fr] gap-x-4 gap-y-1.5">
          {changes.map((c, i) => (
            <Fragment key={i}>
              <dt className="text-ink-4">{humanKey(c.field ?? "")}</dt>
              <dd className="m-0 flex flex-wrap items-center gap-1.5 tabular-nums">
                <del className="text-ink-4">{valueText(c.from) ?? "—"}</del>
                <IconArrowRight size={12} className="text-ink-5 rtl:-scale-x-100" aria-label={t("approvals.changesTo")} />
                <ins className="rounded-[4px] bg-ok-tint px-1 font-medium text-ok-ink no-underline">{valueText(c.to) ?? "—"}</ins>
              </dd>
            </Fragment>
          ))}
        </dl>
      )}
      {rest.length > 0 && (
        <dl className={cn("m-0 grid grid-cols-[minmax(0,auto)_1fr] gap-x-4 gap-y-1.5", changes.length > 0 && "mt-2 border-t border-hairline pt-2")}>
          {rest.map(([k, v]) => (
            <Fragment key={k}>
              <dt className="text-ink-4">{humanKey(k)}</dt>
              <dd className="m-0 break-words text-ink-2">{valueText(v)}</dd>
            </Fragment>
          ))}
        </dl>
      )}
    </div>
  );
}

/** "What you changed": the proposal against what was sent, word by word. */
export function EditDiff({ before, after }: { before: string; after: string }) {
  const { t } = useAiT();
  const parts = wordDiff(before, after);
  return (
    <div className="rounded-control border border-hairline bg-subtle px-3 py-2.5">
      <div className="mb-1.5 text-[12px] font-medium text-ink-3">{t("approvals.whatChanged")}</div>
      <p dir="auto" className="m-0 whitespace-pre-wrap break-words text-[13px] leading-5 text-ink-2">
        {parts.map((p, i) =>
          p.kind === "same" ? (
            <span key={i}>{p.text}</span>
          ) : p.kind === "added" ? (
            <ins key={i} className="rounded-[3px] bg-ok-tint text-ok-ink no-underline">
              {p.text}
            </ins>
          ) : (
            <del key={i} className="rounded-[3px] bg-block-tint text-block-ink">
              {p.text}
            </del>
          ),
        )}
      </p>
    </div>
  );
}
