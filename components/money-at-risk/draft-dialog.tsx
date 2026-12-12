"use client";

// #248: "Draft next step" on an item at risk. The draft is an approval that waits in Approvals; nothing is sent here.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useId, useMemo, useState } from "react";
import { isApiError, type ApiError } from "@/lib/api/core/errors";
import { moneyAtRiskKeys, type MoneyAtRiskDraftChannel, type MoneyAtRiskDraftResult, type MoneyAtRiskLine } from "@/lib/api/money-at-risk";
import { useDraftMoneyAtRisk, useDraftRecipient } from "@/lib/api/money-at-risk/hooks";
import { AiMark } from "@/components/ai/mark";
import { Button, Dialog, PartyPicker, Segmented, Select, Textarea, useToast, type Option } from "@/components/ui";
import { IconMail } from "@/components/ui/icons";
import { useMoneyT } from "./use-money-t";

const NOTE_MAX = 500;

/** The button on an item, the dialog behind it, and (after a draft) the link to it in Approvals. Needs `finance:write`: the screen only mounts it then. */
export function DraftNextStep({ line }: { line: MoneyAtRiskLine }) {
  const t = useMoneyT();
  const [open, setOpen] = useState(false);
  const [made, setMade] = useState<MoneyAtRiskDraftResult | null>(null);
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1" data-draft-next="">
      <Button variant="secondary" size="sm" icon={<IconMail size={13} />} onClick={() => setOpen(true)}>
        {t("ai.draftNext")}
      </Button>
      {made && (
        <span data-draft-made="" className="flex items-center gap-1.5 text-[12.5px] text-ink-3">
          {made.ai_drafted && <AiMark size={13} title={t("ai.suggestedBy")} />}
          <Link href={`/approvals?id=${made.approval_id}`} className="hit font-medium">
            {t("ai.drafted")}
          </Link>
        </span>
      )}
      {open && (
        <DraftDialog
          line={line}
          onClose={() => setOpen(false)}
          onDrafted={(r) => {
            setMade(r);
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}

function DraftDialog({ line, onClose, onDrafted }: { line: MoneyAtRiskLine; onClose: () => void; onDrafted: (r: MoneyAtRiskDraftResult) => void }) {
  const t = useMoneyT();
  const toast = useToast();
  const router = useRouter();
  const client = useQueryClient();
  const draft = useDraftMoneyAtRisk();
  const [partyId, setPartyId] = useState(line.suggested_party_id ?? "");
  const [contactId, setContactId] = useState("");
  // The channel starts on the party's preferred one (the backend's own default) until the person picks.
  const [pickedChannel, setPickedChannel] = useState<MoneyAtRiskDraftChannel | null>(null);
  const channelLabelId = useId();
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<{ party?: string; contact?: string; form?: string }>({});
  const recipient = useDraftRecipient(partyId || null);
  const channel: MoneyAtRiskDraftChannel = pickedChannel ?? (recipient.data?.preferred_channel === "whatsapp" ? "whatsapp" : "email");
  // Only the contacts that have an address on the chosen channel can be picked.
  const options = useMemo<Option[]>(
    () => [
      { value: "", label: t("ai.contactAny") },
      ...(recipient.data?.contacts ?? [])
        .filter((c) => (channel === "email" ? c.email : c.whatsapp))
        .map((c) => ({ value: c.id, label: c.name, description: (channel === "email" ? c.email : c.whatsapp) ?? undefined })),
    ],
    [recipient.data, channel, t],
  );
  const channelName = t(channel === "email" ? "ai.channelEmail" : "ai.channelWhatsapp");

  const run = () => {
    if (!partyId || draft.isPending) return;
    setErrors({});
    draft.mutate(
      { path: { item_key: line.key }, body: { party_id: partyId, contact_id: contactId || null, channel, note: note.trim() || null }, idempotencyKey: false },
      {
        onSuccess: (r) => {
          toast(t("ai.drafted"), {
            tone: "ok",
            description: t(r.ai_drafted ? "ai.suggestedBy" : "ai.fromTemplate"),
            action: { label: t("ai.openApprovals"), onClick: () => router.push(`/approvals?id=${r.approval_id}`) },
          });
          onDrafted(r);
        },
        onError: (err) => {
          if (!isApiError(err)) return setErrors({ form: t("ai.failed") });
          const e: ApiError = err;
          if (e.kind === "forbidden") setErrors({ form: t("ai.noPermission") });
          else if (e.status === 404 && e.code === "item_not_found") {
            onClose();
            toast(t("ai.noLongerAtRisk"), { tone: "warn" });
            void client.invalidateQueries({ queryKey: moneyAtRiskKeys.all });
          } else if (e.code === "no_contact") setErrors({ contact: t(contactId ? "ai.noContactAddress" : "ai.noContact", { channel: channelName }) });
          else if (e.code === "party_unavailable" || e.fieldErrors.party_id) setErrors({ party: t("ai.partyUnavailable") });
          else setErrors({ form: e.message || t("ai.failed") });
        },
      },
    );
  };

  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      dismissible={!draft.isPending}
      title={t("ai.draftTitle")}
      description={t("ai.draftDescription")}
      className="max-md:h-[calc(var(--dvh)*0.92)] max-md:[&>div]:h-full"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={draft.isPending}>
            {t("ai.cancel")}
          </Button>
          <Button variant="primary" onClick={run} loading={draft.isPending} disabled={!partyId}>
            {t("ai.submit")}
          </Button>
        </>
      }
    >
      <form
        noValidate
        data-draft-form=""
        className="flex flex-col gap-4 px-5 py-4"
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
      >
        <PartyPicker
          label={t("ai.recipient")}
          value={partyId}
          onChange={(v) => {
            setPartyId(v);
            setPickedChannel(null);
            setContactId("");
            setErrors({});
          }}
          allowCreate={false}
          placeholder={t("ai.recipientPlaceholder")}
          error={errors.party}
        />
        <div role="group" aria-labelledby={channelLabelId} className="flex flex-col gap-1.5">
          <span id={channelLabelId} className="text-[13px] font-medium text-ink-2">
            {t("ai.channel")}
          </span>
          <Segmented
            label={t("ai.channel")}
            value={channel}
            onChange={(c) => {
              setPickedChannel(c);
              setContactId("");
              setErrors((e) => ({ ...e, contact: undefined }));
            }}
            items={[
              { key: "email", label: t("ai.channelEmail") },
              { key: "whatsapp", label: t("ai.channelWhatsapp") },
            ]}
          />
        </div>
        <Select label={t("ai.contact")} optional value={contactId} onChange={setContactId} options={options} disabled={!partyId} error={errors.contact} />
        <div className="flex flex-col gap-1">
          <Textarea label={t("ai.note")} optional value={note} onChange={setNote} rows={3} maxLength={NOTE_MAX} />
          <span data-note-count="" className="self-end text-[12px] text-ink-3">
            {t("ai.noteCount", { count: note.length, max: NOTE_MAX })}
          </span>
        </div>
        {errors.form && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {errors.form}
          </p>
        )}
      </form>
    </Dialog>
  );
}
