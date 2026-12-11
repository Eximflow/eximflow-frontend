// INB-02 Thread: messages oldest → newest, held banner, smart card (INB-06), our replies with undo, attachments.
"use client";

import Link from "next/link";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { formatBytes } from "@/components/ui/file-drop";
import { getLocaleContext } from "@/lib/locale-context";
import { useLocale, useT } from "@/lib/i18n";
import { formatDateTime } from "@/lib/format";
import { usePermission } from "@/lib/permissions";
import { useErrorText } from "@/lib/i18n/errors";
import type { ApiError, SubjectType } from "@/lib/api/core";
import { useAiFeature } from "@/lib/api/me";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { Avatar, Banner, Button, Dialog, DropdownMenu, Flag, IconButton, Select, Tooltip, useToast, type MenuEntry } from "@/components/ui";
import { IconAlert, IconArchive, IconArrowLeft, IconChat, IconCheck, IconDoc, IconEye, IconLink, IconLock, IconMail, IconMore, IconPaperclip, IconPhone, IconRestore, IconSend, IconSpark, IconUser } from "@/components/ui/icons";
import { OUR_DOMAINS, counterpart, draftBlocker, isUnread, replyBlocker, sortRiskFlags, summaryOf, type InboxAttachment, type InboxMessage, type ThreadDetail, type ThreadSummary } from "@/lib/api/inbox";
import { useLinkTargets, useMessageBody, useSaveAttachment, useThread, useUpdateThread } from "@/lib/api/inbox/hooks";
import { useCommunicationLog, useParty, useRecipients } from "@/lib/api/messages/hooks";
import { personName, useWorkspacePeople } from "@/lib/api/operations/hooks";
import { UndoChip } from "@/components/messages/undo";
import { ThreadCaseAction } from "@/components/cases/open-case"; // #149
import { DraftReplyDialog, SmartCard, languageName } from "./smart-card";

export interface ThreadPaneProps {
  id: string;
  linkLabel: Map<string, string>;
  onBack: () => void;
  onArchive: (t: ThreadSummary) => void;
  onToggleRead: (t: ThreadSummary) => void;
  onAssign: (t: ThreadSummary) => void;
  onLink: () => void;
  onReply: () => void;
  onLog: () => void;
}

const SIZE = (b: number | null) => (b === null ? "" : formatBytes(b, getLocaleContext().formatLocale));

export function ThreadPane(p: ThreadPaneProps) {
  const t = useT("inbox");
  const thread = useThread(p.id);
  if (thread.isLoading)
    return (
      <div className="flex flex-col gap-4 p-6" aria-hidden="true">
        <span className="skeleton h-6 w-2/3" />
        <span className="skeleton h-4 w-1/3" />
        <span className="skeleton h-28 w-full rounded-card" />
        <span className="skeleton h-40 w-full rounded-card" />
      </div>
    );
  if (thread.isError || !thread.data)
    return (
      <div className="flex flex-col gap-3 p-6">
        <Button variant="ghost" icon={<IconArrowLeft size={14} className="rtl:-scale-x-100" />} onClick={p.onBack} className="self-start lg:hidden">
          {t("thread.back")}
        </Button>
        <Banner tone="block">{(thread.error as ApiError)?.status === 404 ? t("thread.notFound") : t("thread.loadFailed")}</Banner>
      </div>
    );
  return <ThreadBody {...p} d={thread.data} />;
}

function ThreadBody({ d, linkLabel, onBack, onArchive, onToggleRead, onAssign, onLink, onReply, onLog }: ThreadPaneProps & { d: ThreadDetail }) {
  const t = useT("inbox");
  const locale = useLocale();
  const people = useWorkspacePeople();
  const canWrite = usePermission("trade:write");
  const canDecide = usePermission("approvals:decide");
  const ai = useAiFeature("smart_inbox");
  const party = useParty(d.party_id);
  const contacts = useRecipients(d.party_id);
  const update = useUpdateThread();
  const log = useCommunicationLog({ type: "message_thread", id: d.id });
  const [highlight, setHighlight] = useState<string | null>(null);
  const [drafting, setDrafting] = useState(false);
  const [verify, setVerify] = useState(false);
  const attachmentsRef = useRef<HTMLDivElement>(null);
  const who = counterpart(d, OUR_DOMAINS);
  useBreadcrumb(d.subject ?? who);

  // Read state is shared by the team: mark read only after the conversation has been open for 2 seconds.
  const unread = isUnread(d);
  const version = d.version ?? 1;
  const { mutate } = update;
  useEffect(() => {
    if (!unread || !canWrite) return;
    const timer = setTimeout(() => mutate({ id: d.id, version, patch: { read: true } }), 2000);
    return () => clearTimeout(timer);
  }, [unread, canWrite, d.id, version, mutate]);

  const summary = summaryOf(d);
  const blockReply = replyBlocker(d, { tradeWrite: canWrite, decide: canDecide });
  const blockDraft = draftBlocker(d, { tradeWrite: canWrite, aiOn: ai.enabled });
  const linked = d.shipment_id ? { href: `/shipments/${d.shipment_id}`, label: linkLabel.get(d.shipment_id) ?? t("thread.shipment") } : d.order_id ? { href: `/sales/orders/${d.order_id}`, label: linkLabel.get(d.order_id) ?? t("thread.order") } : null;
  const assignee = personName(people.data, d.assigned_to);
  const replies = log.items.filter((e) => e.direction === "outbound");
  const ChannelIcon = d.channel === "whatsapp" ? IconChat : IconMail;
  const onFile = contacts.data?.find((c) => c.whatsapp) ?? contacts.data?.[0] ?? null;

  const more: MenuEntry[] = canWrite
    ? [
        { key: "assign", label: t("actions.assign"), icon: <IconUser size={14} />, shortcut: "A", onSelect: () => onAssign(summary) },
        { key: "read", label: unread ? t("actions.markRead") : t("actions.markUnread"), icon: <IconEye size={14} />, shortcut: "U", onSelect: () => onToggleRead(summary) },
        { key: "log", label: t("actions.log"), icon: <IconPhone size={14} />, onSelect: onLog },
        { kind: "separator", key: "s" },
        { key: "archive", label: d.archived ? t("actions.unarchive") : t("actions.archive"), icon: d.archived ? <IconRestore size={14} /> : <IconArchive size={14} />, shortcut: "E", onSelect: () => onArchive(summary) },
      ]
    : [];

  return (
    <div data-screen="INB-02" className="flex h-full min-h-0">
      <article aria-labelledby={`thr-${d.id}`} className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex flex-col gap-2 border-b border-line-soft px-4 py-3 md:px-6">
          <div className="flex items-start gap-2">
            <IconButton label={t("thread.back")} icon={<IconArrowLeft size={16} className="rtl:-scale-x-100" />} onClick={onBack} className="-ms-1.5 lg:hidden" />
            <div className="min-w-0 flex-1">
              <h2 id={`thr-${d.id}`} className="m-0 text-[17px] font-semibold leading-6 tracking-[-0.01em]" dir="auto">
                {d.subject ?? who}
              </h2>
              <p className="m-0 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-ink-4">
                <span className="inline-flex items-center gap-1">
                  <ChannelIcon size={12} />
                  {t(`channels.${d.channel}`)}
                </span>
                <span dir="auto">{who}</span>
                {assignee && (
                  <span className="inline-flex items-center gap-1">
                    <Avatar name={assignee} size="xs" />
                    {assignee}
                  </span>
                )}
              </p>
            </div>
            {more.length > 0 && <DropdownMenu label={t("actions.more")} items={more} trigger={<IconButton label={t("actions.more")} icon={<IconMore size={16} />} />} />}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {linked ? (
              <Link href={linked.href} className="mono inline-flex h-7 items-center gap-1.5 rounded-[6px] border border-line bg-subtle px-2 text-[12px] text-action hover:text-action-hover max-md:h-11 pointer-coarse:h-11">
                <IconLink size={12} />
                {linked.label}
              </Link>
            ) : d.link_status === "needs_linking" ? (
              <span className="inline-flex h-7 items-center rounded-full bg-warn-tint px-2.5 text-[12px] font-semibold text-warn-ink">{t("row.needsLinking")}</span>
            ) : (
              <span className="text-[12px] text-ink-4">{t("thread.ignored")}</span>
            )}
            <div className="ms-auto flex flex-wrap items-center gap-1.5">
              <ThreadCaseAction thread={d} /> {/* #149 */}
              {canWrite && (
                <Button size="sm" variant="secondary" icon={<IconLink size={13} />} onClick={onLink}>
                  {d.link_status === "linked" ? t("actions.relink") : t("actions.link")}
                </Button>
              )}
              {ai.enabled && canWrite && (
                <Tooltip content={blockDraft ? t(`draft.blocked.${blockDraft}`) : null}>
                  <span className="inline-flex">
                    <Button size="sm" variant="ai" icon={<IconSpark size={13} />} onClick={() => setDrafting(true)} disabled={!!blockDraft}>
                      {t("draft.button")}
                    </Button>
                  </span>
                </Tooltip>
              )}
              {blockReply !== "no_permission" && (
                <Tooltip content={blockReply ? t(`reply.blocked.${blockReply}`) : null}>
                  <span className="inline-flex">
                    <Button size="sm" variant="primary" icon={<IconSend size={13} />} onClick={onReply} disabled={!!blockReply}>
                      {t("actions.reply")}
                    </Button>
                  </span>
                </Tooltip>
              )}
            </div>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex max-w-[860px] flex-col gap-4 px-4 py-5 md:px-6">
            {d.held && (
              <section role="alert" className="rounded-card border border-block-line bg-block-tint/50 p-4">
                <h3 className="m-0 flex items-center gap-2 text-[14px] font-semibold text-block-ink">
                  <IconLock size={15} />
                  {t("held.title")}
                </h3>
                <p className="m-0 mt-1 text-[13px] text-ink-2">{d.hold_reason ? t(`riskLong.${d.hold_reason}`) : t("held.body")}</p>
                {d.risk_details.length > 0 && (
                  <ul className="m-0 mt-3 flex list-none flex-col gap-2 p-0">
                    {d.risk_details.map((r, i) => (
                      <li key={i} className="rounded-control bg-panel px-3 py-2 text-[12.5px]">
                        <span className="font-semibold text-ink">{r.label}</span>
                        <span className="text-ink-3"> · {r.detail}</span>
                        {r.evidence && (
                          <button type="button" onClick={() => setHighlight(r.evidence ?? null)} className="mono mt-1 block max-w-full truncate text-start text-[11.5px] text-block-ink hover:underline">
                            “{r.evidence}”
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Button size="sm" variant="secondary" icon={<IconPhone size={13} />} onClick={() => setVerify(true)} disabled={!d.party_id}>
                    {t("held.verify")}
                  </Button>
                  {d.party_id && (
                    <Link href={`/parties/${d.party_id}`} className="inline-flex h-7 items-center rounded-[7px] px-2.5 text-[12.5px] font-medium text-action hover:bg-panel max-md:h-11 pointer-coarse:h-11">
                      {t("held.openParty")}
                    </Link>
                  )}
                  <span className="text-[12px] text-ink-3">{t("held.noAi")}</span>
                </div>
              </section>
            )}
            {d.archived && (
              <Banner tone="info" action={canWrite ? <Button size="sm" variant="secondary" onClick={() => onArchive(summary)}>{t("actions.unarchive")}</Button> : undefined}>
                {t("thread.archived")}
              </Banner>
            )}
            {ai.enabled && <SmartCard thread={d} draftBlocked={blockDraft} actions={{ onEvidence: setHighlight, onReply, onLink, onDraft: () => setDrafting(true), onAttachments: () => attachmentsRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }) }} />}

            <ol className="m-0 flex list-none flex-col gap-3 p-0" aria-label={t("thread.messages")}>
              {d.messages.map((m, i) => (
                <Fragment key={m.id}>
                  <MessageItem m={m} d={d} highlight={highlight} locale={locale} attachmentsRef={i === d.messages.length - 1 ? attachmentsRef : undefined} />
                </Fragment>
              ))}
              {replies.map((r) => (
                <li key={r.id} className="ms-6 rounded-card border border-hairline bg-subtle/70 px-4 py-3 md:ms-12">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px]">
                    <span className="font-medium text-ink">{personName(people.data, r.sent_by) ?? t("thread.you")}</span>
                    <span className="text-ink-4">{t("thread.replied")}</span>
                    <span className="tabular text-ink-4">{formatDateTime(r.at)}</span>
                    <span className={cn("ms-auto inline-flex items-center gap-1 text-[12px] font-medium", r.status === "failed" ? "text-block-ink" : r.status === "sent" ? "text-ok-ink" : r.status === "cancelled" ? "text-ink-4" : "text-warn-ink")}>
                      {r.status === "sent" && <IconCheck size={12} />}
                      {r.status_label}
                    </span>
                  </div>
                  <p className="m-0 mt-1.5 whitespace-pre-wrap text-[13px] leading-5 text-ink-2" dir="auto">
                    {r.preview}
                  </p>
                  <div className="mt-2">
                    <UndoChip outboxItemId={r.outbox_item_id ?? null} status={r.status ?? null} />
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </article>

      <aside aria-label={t("rail.label")} className="hidden w-[300px] shrink-0 flex-col gap-4 overflow-y-auto border-s border-line-soft bg-subtle/40 p-4 wide:flex">
        <RailBlock title={t("rail.linked")}>
          {linked ? (
            <Link href={linked.href} className="mono text-[13px]">
              {linked.label}
            </Link>
          ) : (
            <p className="m-0 text-[13px] text-ink-3">{t("rail.notLinked")}</p>
          )}
        </RailBlock>
        <RailBlock title={t("rail.party")}>
          {d.party_id ? (
            party.data ? (
              <div className="flex flex-col gap-2">
                <Link href={`/parties/${party.data.id}`} className="inline-flex items-center gap-1.5 text-[13.5px] font-medium text-ink hover:text-action">
                  {party.data.country && <Flag country={party.data.country} size={14} />}
                  {party.data.name}
                </Link>
                <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                  {(contacts.data ?? []).map((c) => (
                    <li key={c.id} className="text-[12.5px]">
                      <span className="text-ink-2">{c.name}</span>
                      {c.role && <span className="text-ink-4"> · {c.role}</span>}
                      <span className="mono block truncate text-[11.5px] text-ink-4">{c.email ?? c.whatsapp}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <span className="skeleton block h-4 w-32" />
            )
          ) : (
            <p className="m-0 text-[13px] text-ink-3">{t("rail.noParty")}</p>
          )}
        </RailBlock>
        {d.candidate_refs.length > 0 && (
          <RailBlock title={t("rail.refs")}>
            <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
              {d.candidate_refs.map((r, i) => (
                <li key={i}>
                  <Tooltip content={t(`refKinds.${r.kind}`)}>
                    <span className="mono inline-flex h-6 items-center rounded-[6px] border border-line bg-panel px-2 text-[11.5px] text-ink-2">{r.value}</span>
                  </Tooltip>
                </li>
              ))}
            </ul>
          </RailBlock>
        )}
        {d.risk_flags.length > 0 && (
          <RailBlock title={t("rail.risk")}>
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              {sortRiskFlags(d.risk_flags).map((f) => (
                <li key={f} className="flex items-center gap-1.5 text-[12.5px] text-block-ink">
                  <IconAlert size={12} />
                  {t(`risk.${f}`)}
                </li>
              ))}
            </ul>
          </RailBlock>
        )}
      </aside>

      {drafting && <DraftReplyDialog threadId={d.id} onClose={() => setDrafting(false)} />}
      {verify && (
        <Dialog open onClose={() => setVerify(false)} title={t("held.verifyTitle")} size="sm" footer={<><Button variant="primary" onClick={() => setVerify(false)}>{t("common.done")}</Button></>}>
          <div className="flex flex-col gap-3 px-5 py-4 text-[13.5px]">
            <p className="m-0 text-ink-2">{t("held.verifyBody")}</p>
            {onFile ? (
              <div className="rounded-control border border-line bg-subtle px-3 py-2.5">
                <p className="m-0 font-medium">{onFile.name}</p>
                {onFile.whatsapp && (
                  <a href={`tel:${onFile.whatsapp}`} className="mono text-[13px]">
                    {onFile.whatsapp}
                  </a>
                )}
                {onFile.email && <p className="mono m-0 text-[12.5px] text-ink-4">{onFile.email}</p>}
              </div>
            ) : (
              <p className="m-0 text-ink-3">{t("held.noContact")}</p>
            )}
          </div>
        </Dialog>
      )}
    </div>
  );
}

function RailBlock({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="eyebrow m-0">{title}</h3>
      {children}
    </section>
  );
}

/** Text with the quoted evidence highlighted (plain text only; HTML is never rendered). */
function Highlighted({ text, quote }: { text: string; quote: string | null }) {
  if (!quote) return <>{text}</>;
  const i = text.toLowerCase().indexOf(quote.toLowerCase());
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark className="rounded-[3px] bg-highlight px-0.5 text-ink">{text.slice(i, i + quote.length)}</mark>
      {text.slice(i + quote.length)}
    </>
  );
}

function MessageItem({ m, d, highlight, locale, attachmentsRef }: { m: InboxMessage; d: ThreadDetail; highlight: string | null; locale: string; attachmentsRef?: React.RefObject<HTMLDivElement | null> }) {
  const t = useT("inbox");
  const [full, setFull] = useState(false);
  const body = useMessageBody(full ? m.id : null);
  const outbound = m.direction === "outbound";
  const text = full && body.data ? body.data.text : m.preview;
  const ref = useRef<HTMLLIElement>(null);
  const hit = !!highlight && text.toLowerCase().includes(highlight.toLowerCase());
  useEffect(() => {
    if (hit) ref.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [hit, highlight]);
  const lang = m.language && !m.language.startsWith("en") ? languageName(m.language, locale) : null;
  return (
    <li ref={ref} className={cn("rounded-card border bg-panel px-4 py-3.5 shadow-raise", outbound ? "ms-6 border-hairline bg-subtle/60 md:ms-12" : "border-hairline", m.risk_flags.length > 0 && "border-block-line")}>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="text-[13.5px] font-medium text-ink" dir="auto">
          {m.from_name ?? m.from_address}
        </span>
        {m.from_name && m.from_address && <span className="mono text-[11.5px] text-ink-4">{m.from_address}</span>}
        {m.sent_at && <time className="tabular ms-auto text-[12px] text-ink-4">{formatDateTime(m.sent_at, { zone: true })}</time>}
      </div>
      {(m.to.length > 0 || m.cc.length > 0) && (
        <p className="m-0 mt-0.5 truncate text-[11.5px] text-ink-4">
          {t("message.to", { list: m.to.join(", ") })}
          {m.cc.length > 0 && ` · ${t("message.cc", { list: m.cc.join(", ") })}`}
        </p>
      )}
      <div className="mt-1 flex flex-wrap gap-1.5">
        {lang && <span className="rounded-full bg-canvas px-2 py-0.5 text-[11px] text-ink-3">{lang}</span>}
        {m.is_forwarded && <span className="rounded-full bg-canvas px-2 py-0.5 text-[11px] text-ink-3">{t("message.forwarded", { by: m.forwarded_by ?? "", from: m.original_from ?? "" })}</span>}
        {sortRiskFlags(m.risk_flags).map((f) => (
          <span key={f} className="inline-flex items-center gap-1 rounded-full bg-block-tint px-2 py-0.5 text-[11px] font-semibold text-block-ink">
            <IconAlert size={10} />
            {t(`risk.${f}`)}
          </span>
        ))}
      </div>
      <p className="m-0 mt-2.5 whitespace-pre-wrap break-words text-[13.5px] leading-[21px] text-ink-2" dir="auto">
        <Highlighted text={text} quote={highlight} />
      </p>
      <button type="button" onClick={() => setFull((f) => !f)} className="mt-1.5 text-[12.5px] font-medium text-action hover:text-action-hover max-md:min-h-11 pointer-coarse:min-h-11">
        {full ? (body.isLoading ? t("message.loading") : t("message.showLess")) : t("message.showFull")}
      </button>
      {m.attachments.length > 0 && (
        <div ref={attachmentsRef} className="mt-3 flex flex-col gap-1.5 border-t border-line-soft pt-3">
          {m.attachments.map((a) => (
            <AttachmentRow key={a.id} a={a} d={d} />
          ))}
        </div>
      )}
    </li>
  );
}

const DOC_TYPES = ["commercial_invoice", "packing_list", "bill_of_lading", "certificate_of_origin", "purchase_order", "payment_advice", "other"] as const;

function AttachmentRow({ a, d }: { a: InboxAttachment; d: ThreadDetail }) {
  const t = useT("inbox");
  const canFile = usePermission("documents:write");
  const [open, setOpen] = useState(false);
  const blocked = a.risk_reason ? t("attachment.risky", { reason: a.risk_reason }) : !a.stored ? t("attachment.notStored") : null;
  return (
    <div className="flex items-center gap-2.5 rounded-control px-1 py-1 text-[12.5px]">
      <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-control", a.risk_reason ? "bg-block-tint text-block-ink" : "bg-canvas text-ink-3")}>
        {a.risk_reason ? <IconAlert size={13} /> : <IconPaperclip size={13} />}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-ink-2">{a.filename}</span>
        <span className="text-[11.5px] text-ink-4">{[SIZE(a.size_bytes), blocked].filter(Boolean).join(" · ")}</span>
        {/* #229 out-of-date: AttachmentRef.out_of_date as at send time (not in the typed AttachmentRead yet: read defensively) */}
        {(a as { out_of_date?: boolean }).out_of_date === true && <span className="text-[11.5px] font-medium text-warn-ink">{t("thread.outOfDateWhenSent")}</span>}
      </span>
      {a.document_id ? (
        <Link href={`/documents/${a.document_id}`} className="inline-flex items-center gap-1 text-[12px] font-medium text-ok-ink">
          <IconDoc size={12} />
          {t("attachment.filed")}
        </Link>
      ) : canFile ? (
        <Tooltip content={blocked}>
          <span className="inline-flex">
            <Button size="sm" variant="secondary" disabled={!!blocked} onClick={() => setOpen(true)}>
              {t("attachment.save")}
            </Button>
          </span>
        </Tooltip>
      ) : null}
      {open && <SaveAttachmentDialog a={a} d={d} onClose={() => setOpen(false)} />}
    </div>
  );
}

function SaveAttachmentDialog({ a, d, onClose }: { a: InboxAttachment; d: ThreadDetail; onClose: () => void }) {
  const t = useT("inbox");
  const toast = useToast();
  const errorText = useErrorText();
  const save = useSaveAttachment();
  const targets = useLinkTargets("");
  const initial = d.shipment_id ? `shipment:${d.shipment_id}` : d.order_id ? `sales_order:${d.order_id}` : "";
  const [target, setTarget] = useState(initial);
  const [docType, setDocType] = useState<string>("");
  const options = (targets.data ?? []).map((x) => ({ value: `${x.kind === "order" ? "sales_order" : "shipment"}:${x.id}`, label: x.label, description: x.line }));
  const submit = () => {
    const i = target.indexOf(":");
    save.mutate(
      { threadId: d.id, messageId: a.message_id, attachmentId: a.id, body: { subject_type: target.slice(0, i) as SubjectType, subject_id: target.slice(i + 1), document_type_code: docType || null } },
      {
        onSuccess: () => {
          toast(t("attachment.saved", { name: a.filename, label: options.find((o) => o.value === target)?.label ?? "" }), { tone: "ok" });
          onClose();
        },
        onError: (e) => toast(errorText(e), { tone: "block" }),
      },
    );
  };
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={t("attachment.saveTitle")}
      description={a.filename}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={submit} loading={save.isPending} disabled={!target}>
            {t("attachment.saveSubmit")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 px-5 py-4">
        <Select label={t("attachment.record")} value={target} onChange={setTarget} options={options} placeholder={t("attachment.recordPlaceholder")} />
        <Select label={t("attachment.type")} value={docType} onChange={setDocType} options={[{ value: "", label: t("attachment.typeAuto") }, ...DOC_TYPES.map((k) => ({ value: k, label: t(`docTypes.${k}`) }))]} />
      </div>
    </Dialog>
  );
}

