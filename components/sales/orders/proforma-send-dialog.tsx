"use client";

// PI-02 Send proforma — the PI document to the buyer; the person's send is the approval, with an undo window.
import { useState } from "react";
import { useErrorText } from "@/lib/i18n/errors";
import { Button, Checkbox, Dialog, DialogBody, IconPaperclip, Segmented, TextInput, Textarea, useToast } from "@/components/ui";
import type { SalesOrder } from "@/lib/api/sales";
import { useSendProforma } from "@/lib/api/sales-orders";
import { useUndoSend } from "@/lib/api/quotations";
import { useBuyerContacts } from "@/lib/api/sales/directory";
import { useSalesT } from "../shared";

export function ProformaSendDialog({ open, onClose, so }: { open: boolean; onClose: () => void; so: SalesOrder }) {
  const t = useSalesT();
  const toast = useToast();
  const errorText = useErrorText();
  const send = useSendProforma();
  const undo = useUndoSend();
  const contacts = useBuyerContacts(so.customer_id);
  const pi = so.pi_number ?? "";
  const [channel, setChannel] = useState<"email" | "whatsapp">("email");
  const [picked, setPicked] = useState<string[] | null>(null);
  const [subject, setSubject] = useState(t("proforma.defaultSubject", { pi, ref: so.ref }));
  const [body, setBody] = useState(t("proforma.defaultBody", { pi }));
  const [error, setError] = useState<string | null>(null);
  const recipients = picked ?? (contacts.data ?? []).map((c) => c.id);

  const submit = async () => {
    if (!recipients.length) {
      setError(t("send.noRecipients"));
      return;
    }
    setError(null);
    try {
      const m = await send.mutateAsync({ so, channel, contactIds: recipients, subject: channel === "email" ? subject : null, body });
      onClose();
      const ms = m.undo_until ? Math.max(5_000, Date.parse(m.undo_until) - Date.now()) : 8_000;
      toast(t("send.scheduledTo", { ref: pi, who: (contacts.data ?? []).filter((c) => recipients.includes(c.id)).map((c) => c.name).join(", ") || t("send.theBuyer") }), {
        tone: "ok",
        duration: ms,
        undo: m.outbox_item_id ? () => void undo.mutateAsync(m.outbox_item_id as string).then(() => toast(t("proforma.undone"), { tone: "info" })) : undefined,
      });
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={t("proforma.sendTitle", { pi })}
      description={t("send.description")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={() => void submit()} loading={send.isPending} disabled={!so.pi_number || contacts.isLoading}>
            {t("actions.approveAndSend")}
          </Button>
        </>
      }
    >
      <DialogBody className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <fieldset className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0">
            <legend className="mb-1.5 text-[12.5px] font-medium text-ink-2">{t("send.recipients")}</legend>
            {contacts.data?.length ? (
              <div className="flex flex-wrap gap-3">
                {contacts.data.map((c) => (
                  <Checkbox key={c.id} checked={recipients.includes(c.id)} onChange={(on) => setPicked(on ? [...recipients, c.id] : recipients.filter((x) => x !== c.id))} label={c.name} description={c.email ?? undefined} />
                ))}
              </div>
            ) : (
              <span className="text-[13px] text-warn-ink">{contacts.isLoading ? t("common.loading") : t("send.noContacts")}</span>
            )}
          </fieldset>
          <Segmented
            label={t("send.channel")}
            value={channel}
            onChange={setChannel}
            items={[
              { key: "email", label: t("send.email") },

            ]}
          />
        </div>
        {channel === "email" && <TextInput label={t("send.subject")} value={subject} onChange={setSubject} />}
        <Textarea label={t("send.message")} value={body} onChange={setBody} rows={5} maxLength={4000} />
        <p className="m-0 flex items-center gap-2 text-[12.5px] text-ink-3">
          <IconPaperclip size={14} />
          {t("send.attachment", { name: `${pi}.pdf` })}
        </p>
        {error && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {error}
          </p>
        )}
      </DialogBody>
    </Dialog>
  );
}
