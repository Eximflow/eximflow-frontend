// MSG-01 Composer (drawer from any record: /inbox?compose=<type>:<id>[&party=][&compose_channel=][&return=])
// INB-04 Reply by hand (the same composer in reply mode, from a thread).
// The person sending is the approval (ADR 0096): the message goes through the outbox with a 30-second undo window.
"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { formatBytes } from "@/components/ui/file-drop";
import { useT } from "@/lib/i18n";
import { useNow } from "@/lib/use-now";
import { formatTime } from "@/lib/format";
import { getLocaleContext } from "@/lib/locale-context";
import { usePermission } from "@/lib/permissions";
import { useErrorText } from "@/lib/i18n/errors";
import type { ApiError, SubjectType } from "@/lib/api/core";
import { Banner, Button, Checkbox, ConfirmDialog, DateTimeInput, Drawer, Flag, Segmented, Select, Switch, TextInput, Textarea, useToast } from "@/components/ui";
import { IconAlert, IconClock, IconPaperclip, IconSend } from "@/components/ui/icons";
import { lastInboundAt, lastInboundId, replySubject, whatsAppWindowClosesAt } from "@/lib/api/inbox";
import { useReplyToThread, useThread } from "@/lib/api/inbox/hooks";
import {
  MAX_ATTACHMENT_BYTES,
  attachmentsTotal,
  blockingIssues,
  composerIssues,
  sortRecipients,
  templatesFor,
  toMessageCreate,
  type ComposerDraft,
  type ComposerIssue,
  type MessageChannel,
  type OutboundMessage,
} from "@/lib/api/messages";
import { useAttachmentOptions, useMessageTemplates, useParty, useRecipients, useRecordParty, useRenderedTemplate, useSendMessage } from "@/lib/api/messages/hooks";
import { messagesApi } from "@/lib/api/messages";
import type { DraftField } from "@/lib/api/ai-drafts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FormDraftButton } from "@/components/ai";
import { useDraftOutcome } from "@/lib/api/ai-drafts/form-drafts";
import { rememberUndo } from "./undo";
// #229 out-of-date
import { useOutOfDateFlags } from "@/components/documents/out-of-date";
import { approvalsApi } from "@/lib/api/approvals/adapter";
import { holdSendOutcome, outcomeUndone } from "@/lib/api/messages/held-outcomes";

export type ComposerMode = { kind: "reply"; threadId: string } | { kind: "record"; subject: { type: SubjectType; id: string }; partyId?: string | null; channel?: MessageChannel | null; amendment?: { title: string; body: string; orderId: string | null } };

const SIZE = (b: number) => formatBytes(b, getLocaleContext().formatLocale);

export function Composer({ mode, onClose }: { mode: ComposerMode; onClose: () => void }) {
  const t = useT("inbox");
  const thread = useThread(mode.kind === "reply" ? mode.threadId : null);
  const recordParty = useRecordParty(mode.kind === "record" && !mode.partyId ? (mode.amendment?.orderId ? { type: "sales_order", id: mode.amendment.orderId } : mode.subject) : null);
  const d = thread.data;
  const ready = mode.kind === "reply" ? !!d : !recordParty.isLoading;
  const partyId = mode.kind === "reply" ? (d?.party_id ?? null) : (mode.partyId ?? recordParty.data ?? null);
  const subject = mode.kind === "reply" ? { type: "message_thread" as SubjectType, id: mode.threadId } : mode.subject;
  // Attachments come from the record the conversation is filed on.
  const filesFrom = mode.kind === "reply" ? (d?.shipment_id ? { type: "shipment" as SubjectType, id: d.shipment_id } : d?.order_id ? { type: "sales_order" as SubjectType, id: d.order_id } : null) : mode.subject;
  const channel: MessageChannel | null = mode.kind === "reply" ? (d ? (d.channel === "whatsapp" ? "whatsapp" : "email") : null) : (mode.channel ?? null);

  return (
    <Drawer open onClose={onClose} size="md" title={mode.kind === "reply" ? t("composer.replyTitle") : t("composer.title")} description={mode.kind === "reply" ? (d?.subject ?? undefined) : undefined}>
      {channel === "whatsapp" ? <div role="status" className="p-5">{t("composer.waHold")}</div> : !ready ? (
        <div className="flex flex-col gap-3 p-5" aria-hidden="true">
          <span className="skeleton h-9 w-full" />
          <span className="skeleton h-9 w-2/3" />
          <span className="skeleton h-40 w-full" />
        </div>
      ) : (
        <ComposerForm
          key={`${partyId}:${channel}:${subject.type}:${subject.id}`}
          mode={mode}
          subject={subject}
          partyId={partyId}
          filesFrom={filesFrom}
          initialChannel={channel ?? "email"}
          channelFixed={mode.kind === "reply"}
          defaultSubject={mode.kind === "reply" ? replySubject(d?.subject) : null}
          senderAddress={mode.kind === "reply" && d ? (d.messages.find((m) => m.id === lastInboundId(d))?.from_address ?? null) : null}
          lastInbound={mode.kind === "reply" && d ? lastInboundAt(d) : null}
          lastInboundId={mode.kind === "reply" && d ? lastInboundId(d) : null}
          onClose={onClose}
        />
      )}
    </Drawer>
  );
}

function ComposerForm({
  mode,
  subject,
  partyId,
  filesFrom,
  initialChannel,
  channelFixed,
  defaultSubject,
  senderAddress,
  lastInbound,
  lastInboundId,
  onClose,
}: {
  mode: ComposerMode;
  subject: { type: SubjectType; id: string };
  partyId: string | null;
  filesFrom: { type: SubjectType; id: string } | null;
  initialChannel: MessageChannel;
  channelFixed: boolean;
  defaultSubject: string | null;
  senderAddress: string | null;
  lastInbound: string | null;
  lastInboundId: string | null;
  onClose: () => void;
}) {
  const t = useT("inbox");
  const toast = useToast();
  const errorText = useErrorText();
  const now = useNow(15_000);
  const canDecide = usePermission("approvals:decide");
  const canTrade = usePermission("trade:write");
  const canSend = canDecide && canTrade;
  const party = useParty(partyId);
  const recipients = useRecipients(partyId);
  const attachments = useAttachmentOptions(filesFrom);
  // #229 out-of-date: the subject shipment's flagged documents (a warning only: sending is never blocked)
  const canReadTrade = usePermission("trade:read");
  const staleShipment = filesFrom?.type === "shipment" ? filesFrom.id : null;
  const { flags: staleDocs } = useOutOfDateFlags(staleShipment, !!staleShipment && canReadTrade);
  const templates = useMessageTemplates({});
  const common = useT("common");
  const checkHistory = mode.kind === "record" && !!mode.amendment && !!partyId;
  const history = useQuery({
    queryKey: ["messages", "amendment-history", subject.id, partyId],
    enabled: checkHistory,
    refetchOnMount: "always",
    retry: false,
    queryFn: ({ signal }) => messagesApi.communicationLog({ subject_type: subject.type, subject_id: subject.id, limit: 50 }, signal),
  });
  const [acknowledged, setAcknowledged] = useState("");
  const send = useSendMessage();
  const reply = useReplyToThread();
  const qc = useQueryClient();
  const tz = getLocaleContext().timeZone;

  const [channel, setChannel] = useState<MessageChannel>(initialChannel);
  const [picked, setPicked] = useState<string[] | null>(null);
  const [templateId, setTemplateId] = useState<string>("");
  const [subjectLine, setSubjectLine] = useState<string | null>(mode.kind === "record" ? mode.amendment?.title ?? null : null);
  const [body, setBody] = useState<string | null>(mode.kind === "record" ? mode.amendment?.body ?? null : null);
  const [docs, setDocs] = useState<string[]>([]);
  const [dateReady, setDateReady] = useState(true);
  const [timeReady, setTimeReady] = useState(true);
  const [scheduled, setScheduled] = useState(false);
  const [sendAt, setSendAt] = useState<string | null>(null);
  const [confirmedAttempt, setConfirmedAttempt] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string[] | null>(null);
  const [serverIssue, setServerIssue] = useState<string | null>(null);

  const sorted = useMemo(() => sortRecipients(recipients.data ?? [], channel), [recipients.data, channel]);
  // Default recipient: the contact who wrote (reply), else the first reachable contact.
  const senderContact = senderAddress && sorted.find((r) =>
    channel === "whatsapp"
      ? r.whatsapp === senderAddress
      : r.email?.toLowerCase() === senderAddress.toLowerCase(),
  );
  const defaultContact = senderContact || (mode.kind === "reply" && channel === "whatsapp"
    ? undefined
    : sorted.find((r) => channel === "email" ? r.email : r.whatsapp));
  // For LC amendments, avoid addressing a request by alphabetical order.
  const chooseRecipient = mode.kind === "record" && mode.amendment &&
    sorted.filter((r) => channel === "email" ? r.email : r.whatsapp).length > 1;
  const contactIds = picked ?? (!chooseRecipient && defaultContact ? [defaultContact.id] : []);
  const usable = templatesFor(templates.items, channel, subject.type).sort((a, b) => Number(b.locale === party.data?.language) - Number(a.locale === party.data?.language));
  const template = usable.find((x) => x.id === templateId) ?? null;
  const rendered = useRenderedTemplate(template ? template.id : null, template ? { subject_type: subject.type, subject_id: subject.id, contact_id: contactIds[0] ?? null } : null);
  const shownSubject = subjectLine ?? rendered.data?.subject ?? defaultSubject ?? "";
  const shownBody = body ?? rendered.data?.body ?? "";

  const pending = checkHistory && history.data?.items.find((m) =>
    (m.status === "queued" || m.status === "scheduled") && m.channel === channel &&
    m.party_id === partyId && m.contacts?.some((c) => contactIds.includes(c.id)));
  const needsReview = !!pending && acknowledged !== pending.id;
  const draft: ComposerDraft = {
    subject,
    channel,
    partyId,
    contactIds,
    templateId: template?.id ?? null,
    subjectLine: channel === "email" ? subjectLine : null,
    body: template ? body : shownBody,
    documentIds: docs,
    sendAt: scheduled ? sendAt : null,
    confirmFirstContact: false,
  };
  const windowRecipients = channel === "whatsapp" && lastInbound && senderAddress
    ? sorted.map((r) => r.whatsapp === senderAddress ? { ...r, lastWhatsAppAt: lastInbound } : r)
    : sorted;
  const issues = composerIssues(draft, { recipients: windowRecipients, attachments: attachments.data ?? [], template, renderedMissing: rendered.data?.missing, renderedBody: rendered.data?.body ?? null, now });
  const incompleteSchedule = scheduled && (!sendAt || !dateReady || !timeReady);
  const blocking = blockingIssues(issues).filter((i) => !(i.code === "send_at_past" && !sendAt));
  const firstContact = issues.find((i): i is Extract<ComposerIssue, { code: "first_contact_unconfirmed" }> => i.code === "first_contact_unconfirmed");
  const total = attachmentsTotal((attachments.data ?? []).filter((a) => docs.includes(a.id)));
  const waLast = channel === "whatsapp" ? (windowRecipients.find((r) => contactIds.includes(r.id))?.lastWhatsAppAt ?? null) : null;
  const waCloses = channel === "whatsapp" ? whatsAppWindowClosesAt(waLast, now) : null;
  const approvedOnly = channel === "whatsapp" && !waCloses && !!template?.whatsapp_template_name;
  const editedTemplate = approvedOnly && body !== null && body !== rendered.data?.body;


  const issueText = (i: ComposerIssue): string => {
    const name = (id: string) => sorted.find((r) => r.id === id)?.name ?? "";
    const doc = (id: string) => (attachments.data?.find((a) => a.id === id)?.name || attachments.data?.find((a) => a.id === id)?.filename) ?? id;
    switch (i.code) {
      case "recipient_no_address":
        return t(channel === "email" ? "composer.issues.noEmail" : "composer.issues.noWhatsapp", { name: name(i.contactId) });
      case "missing_merge_fields":
        return t("composer.issues.missing", { fields: i.fields.join(", ") });
      case "whatsapp_window_closed":
        return i.withFile ? t("composer.issues.windowClosedFile") : t("composer.issues.windowClosed");
      case "whatsapp_file_type":
        return t("composer.issues.fileType", { name: doc(i.documentId) });
      case "whatsapp_file_too_large":
        return t("composer.issues.fileTooLarge", { name: doc(i.documentId), mb: i.limitMb });
      case "whatsapp_caption_too_long":
        return t("composer.issues.captionTooLong", { limit: i.limit });
      case "attachment_archived":
        return t("composer.issues.archived", { name: doc(i.documentId) });
      case "attachment_superseded":
        return t("composer.issues.superseded", { name: doc(i.documentId) });
      case "attachments_too_large":
        return t("composer.issues.tooLarge", { mb: i.limitMb });
      case "too_many_attachments":
        return t("composer.issues.tooMany", { limit: i.limit });
      case "send_at_far":
        return t("composer.issues.far", { days: i.days });
      case "template_channel":
        return t("composer.issues.templateChannel");
      case "first_contact_unconfirmed":
        return t("composer.issues.firstContact", { names: i.contactIds.map(name).join(", ") });
      default:
        return t(`composer.issues.${i.code}`);
    }
  };

  // Draft with AI: only text the person hasn't typed is offered; the drafted text goes into the same fields and nothing is sent.
  const outcome = useDraftOutcome();
  const draftCurrent = (): Record<string, unknown> => ({ channel, ...(channel === "email" && shownSubject.trim() ? { subject: shownSubject } : {}), ...(shownBody.trim() ? { body: shownBody } : {}) });
  const applyDraft = (picked: DraftField[]): DraftField[] => {
    const take = picked.filter((f) => (f.path === "subject" && channel === "email") || f.path === "body");
    for (const f of take) (f.path === "subject" ? setSubjectLine : setBody)(f.value);
    return take;
  };

  const done = (m: OutboundMessage) => {
    // The send can be undone, so the draft's outcome waits for the undo window: `saved` once it closes, `discarded` if undone (the backend takes one outcome per draft).
    const held = outcome.hold({ subject: channel === "email" ? shownSubject : undefined, body: shownBody });
    // Another operator can cancel the approval without touching this tab's local timer.
    if (held.hasDrafts && m.status === "queued" && m.undo_until) {
      holdSendOutcome(m, {
        discarded: held.discarded,
        saved: () => {
          if (Date.now() < Date.parse(m.undo_until!)) return held.saved(); // Preserve early pagehide flush.
          void approvalsApi.get(m.approval_id).then((approval) => {
            if (approval.outbox_item_id !== m.outbox_item_id) return;
            if (approval.status === "cancelled") held.discarded();
            else if (approval.status === "approved") held.saved();
          }).catch(() => {
            // Leave the outcome unclassified when the authoritative state is unavailable.
          });
        },
      });
    } else holdSendOutcome(m, held);
    rememberUndo(m.outbox_item_id, m.undo_until);
    const label = m.status === "scheduled" && m.send_at ? t("composer.scheduledToast", { time: formatTime(m.send_at) }) : t("composer.sentToast");
    // The composer closes now, so the undo runs outside its hooks (callbacks of an unmounted mutation never fire).
    const takeBack = () =>
      messagesApi
        .undo(m.outbox_item_id)
        .then(() => {
          outcomeUndone(m.outbox_item_id);
          toast(t("undo.done"), { tone: "ok" });
          return Promise.all([qc.invalidateQueries({ queryKey: ["messages"] }), qc.invalidateQueries({ queryKey: ["inbox"] }), qc.invalidateQueries({ queryKey: ["approvals"] })]);
        })
        .catch((e: unknown) => toast(errorText(e), { tone: "block" }));
    toast(label, { tone: "ok", duration: 30_000, undo: () => void takeBack() });
    onClose();
  };
  const fail = (e: unknown) => {
    const err = e as ApiError;
    if (err?.code === "lc_message_pending") void history.refetch();
    if (err?.code === "first_contact_unconfirmed") {
      setConfirming(firstContact?.contactIds ?? contactIds);
      return;
    }
    setServerIssue(errorText(e));
  };
  const submit = (confirm: boolean) => {
    if (editedTemplate || incompleteSchedule || needsReview || (checkHistory && (history.isFetching || history.isError))) return;
    setServerIssue(null);
    if (!confirm && firstContact) {
      setConfirming(firstContact.contactIds);
      return;
    }
    const final: ComposerDraft = { ...draft, confirmFirstContact: confirm };
    if (mode.kind === "reply") {
      reply.mutate(
        {
          id: mode.threadId,
          body: {
            contact_ids: final.contactIds,
            template_id: final.templateId,
            ...(channel === "email" ? { subject: shownSubject || null } : {}),
            body: final.body,
            document_ids: final.documentIds,
            send_at: final.sendAt,
            confirm_first_contact: confirm,
          },
        },
        { onSuccess: done, onError: fail },
      );
    } else {
      const payload = toMessageCreate({ ...final, subjectLine: channel === "email" ? shownSubject || null : null });
      // Retry the same confirmed request under the existing key only after reconfirmation.
      const signature = JSON.stringify({ ...payload, confirm_first_contact: true });
      if (!confirm && confirmedAttempt === signature) {
        setConfirming(contactIds);
        return;
      }
      if (confirm) setConfirmedAttempt(signature);
      const request = pending && acknowledged === pending.id
        ? { ...payload, acknowledged_message_id: pending.id }
        : payload;
      send.mutate(request, { onSuccess: done, onError: fail });
    }
  };
  const busy = send.isPending || reply.isPending;
  // "Write a message" only once the person has started; until then the disabled Send says enough.
  const shown = blocking.filter((i) => !(i.code === "body_required" && body === null && !template));

  if (!partyId)
    return (
      <div className="p-5">
        <Banner tone="warn">{t("composer.noParty")}</Banner>
      </div>
    );

  return (
    <form
      noValidate
      data-screen={mode.kind === "reply" ? "INB-04" : "MSG-01"}
      onSubmit={(e) => {
        e.preventDefault();
        if (!blocking.length) submit(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          if (!blocking.length) submit(false);
        }
      }}
      className="flex min-h-full flex-col"
    >
      <div className="flex flex-col gap-4 px-5 py-4">
        {checkHistory && history.isError && <div data-history-error="">
          <Banner tone="warn">{errorText(history.error)}</Banner>
          <Button type="button" variant="secondary" onClick={() => void history.refetch()}>{common("actions.retry")}</Button>
        </div>}
        {pending && <div data-pending-amendment="" className="flex flex-col gap-2">
          <Banner tone="warn">{pending.status_label} · {pending.subject} · {pending.preview}</Banner>
          <Checkbox checked={!needsReview} onChange={(v) => setAcknowledged(v ? pending.id : "")} label={t("composer.anotherMessage")} />
        </div>}
        {!canSend && <Banner tone="warn">{t("composer.noPermission")}</Banner>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 text-[13px] text-ink-2">
            {party.data?.country && <Flag country={party.data.country} size={14} />}
            <span className="font-medium">{party.data?.name ?? ""}</span>
          </span>
          {!channelFixed && (
            <Segmented
              size="sm"
              label={t("composer.channel")}
              value={channel}
              onChange={(c) => {
                setChannel(c);
                setPicked(null);
                setTemplateId("");
                setDocs([]);
              }}
              items={[
                { key: "email", label: t("channels.email") },

              ]}
            />
          )}
        </div>

        <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
          <legend className="mb-1.5 text-[12.5px] font-medium text-ink-3">{t("composer.to")}</legend>
          {recipients.isLoading ? (
            <span className="skeleton h-9 w-full" />
          ) : sorted.length === 0 ? (
            <p className="m-0 text-[13px] text-ink-3">{t("composer.noContacts")}</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              {sorted.map((r) => {
                const address = channel === "email" ? r.email : r.whatsapp;
                const on = contactIds.includes(r.id);
                return (
                  <li key={r.id}>
                    <Checkbox
                      checked={on}
                      disabled={!address}
                      onChange={(v) => setPicked(channel === "whatsapp" ? (v ? [r.id] : []) : v ? [...contactIds, r.id] : contactIds.filter((x) => x !== r.id))}
                      label={
                        <span className="flex flex-wrap items-baseline gap-x-2">
                          <span className="text-[13.5px] text-ink">{r.name}</span>
                          {r.role && <span className="text-[12px] text-ink-4">{r.role}</span>}
                          <span className="mono text-[12px] text-ink-4">{address ?? t("composer.noAddress")}</span>
                          {r.firstContact && <span className="rounded-full bg-warn-tint px-1.5 text-[11px] font-medium text-warn-ink">{t("composer.firstContact")}</span>}
                        </span>
                      }
                    />
                  </li>
                );
              })}
            </ul>
          )}
        </fieldset>

        {channel === "whatsapp" && (
          <p className={cn("m-0 inline-flex items-center gap-1.5 text-[12.5px]", waCloses ? "text-ok-ink" : "text-warn-ink")}>
            <IconClock size={12} />
            {waCloses ? t("composer.windowOpen", { time: formatTime(waCloses) }) : t("composer.windowClosedHint")}
          </p>
        )}

        <Select
          label={t("composer.template")}
          value={templateId}
          onChange={(v) => {
            setTemplateId(v);
            setBody(null);
            setSubjectLine(null);
          }}
          options={[{ value: "", label: t("composer.noTemplate") }, ...usable.map((x) => ({ value: x.id, label: x.name, hint: x.locale, description: x.purpose_label }))]}
        />
        {canSend && !approvedOnly && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <FormDraftButton kind="message" size="sm" subject={subject} message={lastInboundId ? { id: lastInboundId } : undefined} outcome={outcome} current={draftCurrent} apply={applyDraft} />
          </div>
        )}
        {channel === "email" && <TextInput label={t("composer.subject")} value={shownSubject} onChange={setSubjectLine} />}
        <Textarea
          label={channel === "whatsapp" && docs.length ? t("composer.caption") : t("composer.body")}
          readOnly={approvedOnly && !editedTemplate}
          value={shownBody}
          onChange={setBody}
          rows={9}
          maxRows={20}
          dir="auto"
          placeholder={template ? undefined : t("composer.bodyPlaceholder")}
          hint={approvedOnly ? t("composer.windowClosedHint") : template && body === null ? t("composer.templateHint") : undefined}
        />
        {rendered.data && rendered.data.missing.length > 0 && body === null && (
          <div className="rounded-control border border-warn-line bg-warn-tint/60 px-3 py-2 text-[12.5px] text-warn-ink">
            <p className="m-0 font-medium">{t("composer.missingTitle")}</p>
            <p className="mono m-0 mt-0.5 text-[12px]">{rendered.data.missing.join(", ")}</p>
            {mode.kind === "record" && (
              <Link href={`/${subject.type === "shipment" ? "shipments" : subject.type === "party" ? "parties" : subject.type === "sales_order" ? "sales/orders" : subject.type === "quotation" ? "sales/quotations" : "payments/invoices"}/${subject.id}`} className="mt-1 inline-block font-medium">
                {t("composer.fillRecord")}
              </Link>
            )}
          </div>
        )}

        {filesFrom && (
          <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
            <legend className="mb-1.5 flex w-full items-center justify-between text-[12.5px] font-medium text-ink-3">
              <span className="inline-flex items-center gap-1.5">
                <IconPaperclip size={12} />
                {t("composer.attachments")}
              </span>
              {docs.length > 0 && <span className={cn("tabular font-normal", total > MAX_ATTACHMENT_BYTES ? "text-block-ink" : "text-ink-4")}>{t("composer.size", { used: SIZE(total), max: "20 MB" })}</span>}
            </legend>
            {attachments.isLoading ? (
              <span className="skeleton h-8 w-full" />
            ) : (attachments.data ?? []).length === 0 ? (
              <p className="m-0 text-[13px] text-ink-3">{t("composer.noFiles")}</p>
            ) : (
              <ul className="m-0 flex max-h-44 list-none flex-col gap-1 overflow-y-auto p-0">
                {(attachments.data ?? []).map((a) => (
                  <li key={a.id}>
                    <Checkbox checked={docs.includes(a.id)} onChange={(v) => setDocs(v ? [...docs, a.id] : docs.filter((x) => x !== a.id))} label={<span className="flex gap-2 text-[13px]"><span className="text-ink-2">{a.name}</span><span className="tabular text-ink-4">{SIZE(a.sizeBytes)}</span></span>} />
                  </li>
                ))}
              </ul>
            )}
          </fieldset>
        )}
        {/* #229 out-of-date start */}
        {docs.some((id) => staleDocs.has(id)) && (
          <ul data-testid="composer-out-of-date" role="status" className="m-0 flex list-none flex-col gap-1 rounded-control border border-warn-line bg-warn-tint/60 p-3 text-[12.5px] text-warn-ink">
            {docs
              .filter((id) => staleDocs.has(id))
              .map((id) => (
                <li key={id} className="flex gap-1.5">
                  <IconAlert size={13} className="mt-0.5 shrink-0" />
                  {t("composer.outOfDate", { name: (attachments.data?.find((a) => a.id === id)?.name || attachments.data?.find((a) => a.id === id)?.filename) ?? id })}
                </li>
              ))}
          </ul>
        )}
        {/* #229 out-of-date end */}

        <div className="flex flex-col gap-2">
          <Switch checked={scheduled} onChange={(on) => {
            if (!on && incompleteSchedule) setSendAt(null);
            setDateReady(true);
            setTimeReady(true);
            setScheduled(on);
          }} label={t("composer.schedule")} size="sm" />
          {scheduled && <DateTimeInput label={t("composer.sendAt")} value={sendAt} onChange={setSendAt} onDateReady={setDateReady} onTimeReady={setTimeReady} required timeZone={tz} hint={t("composer.scheduleHint")} />}
        </div>

        {(shown.length > 0 || serverIssue) && (
          <ul role="alert" className="m-0 flex list-none flex-col gap-1 rounded-control border border-block-line bg-block-tint/50 p-3 text-[12.5px] text-block-ink">
            {serverIssue && (
              <li className="flex gap-1.5">
                <IconAlert size={13} className="mt-0.5 shrink-0" />
                {serverIssue}
              </li>
            )}
            {shown.map((i, n) => (
              <li key={`${i.code}-${n}`} className="flex gap-1.5">
                <IconAlert size={13} className="mt-0.5 shrink-0" />
                {issueText(i)}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="sticky bottom-0 mt-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-line-soft bg-panel px-5 py-3 max-md:pb-[calc(12px+env(safe-area-inset-bottom))]">
        <p className="m-0 min-w-0 text-[12px] text-ink-4 max-md:order-last max-md:w-full max-md:text-center">{t("composer.undoNote")}</p>
        <div className="flex gap-2 max-md:w-full max-md:[&>*]:flex-1">
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" variant="primary" icon={<IconSend size={13} />} disabled={editedTemplate || incompleteSchedule || !canSend || blocking.length > 0 || needsReview || (checkHistory && (history.isFetching || history.isError))} loading={busy}>
            {scheduled ? t("composer.scheduleSubmit") : channel === "email" ? t("composer.sendEmail") : t("composer.sendWhatsapp")}
          </Button>
        </div>
      </div>
      <ConfirmDialog
        open={!!confirming}
        onClose={() => setConfirming(null)}
        title={t("composer.firstContactTitle")}
        confirmLabel={t("composer.firstContactConfirm")}
        busy={busy}
        onConfirm={() => {
          setConfirming(null);
          submit(true);
        }}
      >
        <p className="m-0">{t("composer.firstContactBody")}</p>
        <ul className="m-0 mt-2 list-disc ps-5">
          {(confirming ?? []).map((id) => {
            const r = sorted.find((x) => x.id === id);
            return (
              <li key={id}>
                {r?.name} <span className="mono text-ink-4">{channel === "email" ? r?.email : r?.whatsapp}</span>
              </li>
            );
          })}
        </ul>
      </ConfirmDialog>
    </form>
  );
}
