"use client";

// QUO-02 "Approve & send": the person's send is the approval. The message is queued with the PDF attached and
// an undo window ("Sending in 0:58 · Undo"), then the quotation is marked sent, so a refused message (e.g. a first
// contact not yet confirmed) never leaves the quotation sent. Nothing goes out on its own.
import { useState } from "react";
import { useT } from "@/lib/i18n";
import { useQuoteAddress } from "./use-quote-address";
import { ApiError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { Button, Checkbox, ConfirmDialog, Dialog, DialogBody, IconPaperclip, Segmented, TextInput, Textarea, useToast } from "@/components/ui";
import { MessageStillQueuedError, useSendQuotation, useUndoSend } from "@/lib/api/quotations";
import { sendReadiness } from "@/lib/api/quotations/logic";
import { useBuyerContacts } from "@/lib/api/sales/directory";
import type { Quotation } from "@/lib/api/sales/types";
import { ProblemList, useSalesT, useToday } from "../shared";

export function SendQuotationDialog({ open, onClose, q, onSent }: { open: boolean; onClose: () => void; q: Quotation; onSent?: () => void }) {
  const t = useSalesT();
  const toast = useToast();
  const errorText = useErrorText();
  const today = useToday();
  const send = useSendQuotation();
  const undo = useUndoSend();
  const contacts = useBuyerContacts(q.customer_id);
  const partyT = useT("parties");
  const address = useQuoteAddress(q.customer_id);
  const missing = [
    ...(address.missing ? [partyT("addresses.fields.line1")] : []),
    ...(!q.payment_terms?.trim() ? [t("fields.paymentTerms")] : []),
  ];
  const label = q.revision > 1 ? `${q.ref} r${q.revision}` : q.ref;
  const [channel, setChannel] = useState<"email" | "whatsapp">("email");
  const [picked, setPicked] = useState<string[] | null>(null);
  const [subject, setSubject] = useState(t("send.defaultSubject", { ref: label }));
  const [body, setBody] = useState(t("send.defaultBody", { ref: label, validUntil: q.valid_until ?? "—" }));
  const [noMessage, setNoMessage] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // First message to a contact: the person confirms, then it is sent again with `confirm_first_contact`.
  const [confirming, setConfirming] = useState<{ id: string; name: string | null }[] | null>(null);
  const readiness = sendReadiness(q, today);
  const recipients = picked ?? (contacts.data ?? []).map((c) => c.id);

  const submit = async (confirm = false) => {
    setError(null);
    if (!noMessage && !recipients.length) {
      setError(t("send.noRecipients"));
      return;
    }
    try {
      const r = await send.mutateAsync({
        id: q.id,
        version: q.version,
        message: noMessage ? null : { channel, contact_ids: recipients, subject: channel === "email" ? subject : null, body, document_ids: q.document ? [q.document.document_id] : undefined, confirm_first_contact: confirm },
      });
      onClose();
      onSent?.();
      if (r.message) {
        const outbox = r.message.outbox_item_id;
        const ms = r.message.undo_until ? Math.max(5_000, Date.parse(r.message.undo_until) - Date.now()) : 8_000;
        toast(t("send.scheduledTo", { ref: label, who: r.message.contacts.map((c) => c.name).filter(Boolean).join(", ") || t("send.theBuyer") }), {
          tone: "ok",
          duration: ms,
          undo: outbox ? () => void undo.mutateAsync(outbox).then(() => toast(t("send.undone"), { tone: "info" })) : undefined,
        });
      } else {
        toast(t("send.markedSent", { ref: label }), { tone: "ok" });
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === "first_contact_unconfirmed") {
        // Only the contacts the server says are new, as the shipping-instruction send does.
        const named = ((err.problem.details?.contacts as { id: string; name?: string | null }[] | undefined) ?? []).filter((c) => c?.id);
        setConfirming(named.map((c) => ({ id: c.id, name: c.name ?? contacts.data?.find((x) => x.id === c.id)?.name ?? null })));
        return;
      }
      if (err instanceof MessageStillQueuedError) {
        // The quotation is not sent but its message is: say so, with the way to call it back.
        const item = err.outboxItemId;
        setError(`${errorText(err.refusal)} ${t("send.stillQueued")}`);
        toast(t("send.stillQueued"), { tone: "block", duration: 30_000, undo: () => void undo.mutateAsync(item).then(() => toast(t("send.undone"), { tone: "info" })) });
        return;
      }
      setError(errorText(err));
    }
  };

  return (
    <>
      <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={t("send.title", { ref: label })}
      description={t("send.description")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          {/* Until the buyer's contacts arrive there is nobody to send to: wait rather than refuse. */}
          <Button variant="primary" onClick={() => void submit()} loading={send.isPending} disabled={!readiness.ready || (!noMessage && contacts.isLoading)}>
            {noMessage ? t("actions.markSent") : t("actions.approveAndSend")}
          </Button>
        </>
      }
    >
      <DialogBody className="flex flex-col gap-4">
        {missing.length > 0 && (
          <p role="status" className="m-0 rounded-control bg-warn-tint px-3 py-2 text-[13px] text-warn-ink">
            {t("quotation.missing", { what: missing.join(", ") })}
          </p>
        )}
        {!readiness.ready && <ProblemList problems={readiness.problems} tone="block" />}
        <Checkbox checked={noMessage} onChange={setNoMessage} label={t("send.noMessage")} description={t("send.noMessageHint")} />
        {!noMessage && (
          <>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <fieldset className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0">
                <legend className="mb-1.5 text-[12.5px] font-medium text-ink-2">{t("send.recipients")}</legend>
                {contacts.isLoading ? (
                  <span className="text-[13px] text-ink-4">{t("common.loading")}</span>
                ) : contacts.data?.length ? (
                  <div className="flex flex-wrap gap-3">
                    {contacts.data.map((c) => (
                      <Checkbox
                        key={c.id}
                        checked={recipients.includes(c.id)}
                        onChange={(on) => setPicked(on ? [...recipients, c.id] : recipients.filter((x) => x !== c.id))}
                        label={c.name}
                        description={c.email ?? undefined}
                      />
                    ))}
                  </div>
                ) : (
                  <span className="text-[13px] text-warn-ink">{t("send.noContacts")}</span>
                )}
              </fieldset>
              <Segmented
                label={t("send.channel")}
                value={channel}
                onChange={setChannel}
                items={[
                  { key: "email", label: t("send.email") },
                  { key: "whatsapp", label: t("send.whatsapp") },
                ]}
              />
            </div>
            {channel === "email" && <TextInput label={t("send.subject")} value={subject} onChange={setSubject} />}
            <Textarea label={t("send.message")} value={body} onChange={setBody} rows={5} maxLength={4000} />
            <p className="m-0 flex items-center gap-2 text-[12.5px] text-ink-3">
              <IconPaperclip size={14} />
              {t("send.attachment", { name: `${label}.pdf` })}
            </p>
          </>
        )}
        {error && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {error}
          </p>
        )}
      </DialogBody>
    </Dialog>
      <ConfirmDialog
        open={!!confirming}
        onClose={() => setConfirming(null)}
        title={t("send.firstContactTitle")}
        confirmLabel={t("send.firstContactConfirm")}
        busy={send.isPending}
        onConfirm={() => {
          setConfirming(null);
          void submit(true);
        }}
      >
        <p className="m-0">{t("send.firstContactBody")}</p>
        <ul className="m-0 mt-2 list-disc ps-5">
          {(confirming ?? []).map((c) => {
            const email = contacts.data?.find((x) => x.id === c.id)?.email;
            return (
              <li key={c.id}>
                {c.name ?? t("send.unnamedContact")} {email && <span className="mono text-ink-4">{email}</span>}
              </li>
            );
          })}
        </ul>
      </ConfirmDialog>
    </>
  );
}
