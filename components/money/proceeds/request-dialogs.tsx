"use client";

// RLS-05 dialogs: raise a request, send its letter for approval, record the bank's decision; plus the pack's allowed
// kinds and the backend's warnings. A small module of its own so the register can offer "Ask the bank" without the screen.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Callout, DateInput, MoneyInput, MultiSelect, PartyPicker, Segmented, TextInput, Textarea, useToast } from "@/components/ui";
import { subjectHref } from "@/components/shell/subject-links";
import { useContacts } from "@/lib/api/parties/hooks";
import type { RealisationRequest, RealisationRequestKind, RealisationRequestStatus, RealisationRequestWarning, RequestDraft } from "@/lib/api/proceeds/api";
import { useCreateRealisationRequest, useRealisations, useSendRealisationRequest, useUpdateRealisationRequest } from "@/lib/api/proceeds/hooks";
import { invoiceRequestProblem, realisationRequestProblem } from "@/lib/api/proceeds/logic";
import { ApiError } from "@/lib/api/core/errors";
import { packTerm } from "@/lib/packs";
import { useErrorText } from "@/lib/i18n/errors";
import { Dialog, useHomePack, useMoneyT, useProceedsT, useWorkspaceDay } from "../shared";

const KINDS: readonly RealisationRequestKind[] = ["extension", "write_off", "reduction"];

/** The backend's refusals (contract error codes) that have their own words in `money.rules.*`. */
const KNOWN_CODES = ["letter_missing", "letter_not_final", "request_not_draft", "request_not_in_pack", "bank_party_role"] as const;
type KnownCode = (typeof KNOWN_CODES)[number];

/** One sentence for a failed request action: our translated words for the known codes, else the generic error copy. */
export function useRequestError(): (err: unknown) => { text: string; code: string | undefined } {
  const tm = useMoneyT();
  const errorText = useErrorText();
  return (err) => {
    const code = err instanceof ApiError ? err.code : undefined;
    const known = KNOWN_CODES.find((c) => c === code) as KnownCode | undefined;
    return { text: known ? tm(`rules.${known}`) : errorText(err), code };
  };
}

/** The request kinds the home pack has rules for (empty: "Your country pack has no request rules yet"). */
export function useAllowedRequestKinds(): { kinds: RealisationRequestKind[]; loading: boolean } {
  const pack = useHomePack();
  const rules = pack.pack?.realisation?.requests ?? [];
  return { kinds: KINDS.filter((k) => rules.some((r) => r.kind === k)), loading: pack.loading };
}

/** A request waiting for its approval: the letter was proposed for sending and the email is not delivered yet. */
export const isWaitingForApproval = (r: Pick<RealisationRequest, "status" | "approval_id">) => r.status === "draft" && !!r.approval_id;

/** The backend's advisory warnings, each with the pack's source link. */
export function RequestWarnings({ warnings }: { warnings: readonly RealisationRequestWarning[] }) {
  const t = useProceedsT();
  if (!warnings.length) return null;
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[12.5px] text-warn-ink">
      {warnings.map((w, i) => {
        const source = w.sources.find((s) => /^https?:\/\//.test(s));
        return (
          <li key={`${w.code}-${w.limit}-${i}`}>
            {t(w.code === "above_pack_limit" ? "request.warn.above_pack_limit" : "request.warn.limit_not_checked", { label: w.label })}
            {source && (
              <>
                {" ("}
                <a href={source} target="_blank" rel="noreferrer" className="text-action hover:underline">
                  {t("request.warn.source")}
                  <span className="sr-only"> {t("request.warn.newTab")}</span>
                </a>
                {")"}
              </>
            )}
            {w.actual && <span className="text-ink-3"> {t("request.warn.detail", { actual: w.actual, limit: w.limit_value, unit: w.unit })}</span>}
          </li>
        );
      })}
    </ul>
  );
}

export function NewRequestDialog({
  open,
  preselect,
  initialKind,
  onClose,
  // --- #353 countdown
  prefill,
  prefillCurrency,
  onCreated,
  // --- end #353
}: {
  open: boolean;
  preselect?: string | null;
  initialKind?: string | null;
  onClose: () => void;
  // --- #353 countdown
  /** A drafted body (the Countdown's "Draft extension"): the form opens filled with it; the person edits and confirms. */
  prefill?: RequestDraft["body"] | null;
  /** The draft's currency (an invoice-targeted write-off has no record to read it from). */
  prefillCurrency?: string;
  /** Called with the new request once created (before the dialog closes). */
  onCreated?: (request: RealisationRequest) => void;
  // --- end #353
}) {
  const t = useProceedsT();
  const tm = useMoneyT();
  const requestError = useRequestError();
  const toast = useToast();
  const pack = useHomePack();
  const { kinds } = useAllowedRequestKinds();
  const realisations = useRealisations({ status: ["open"], limit: 200 }, { enabled: open });
  const create = useCreateRealisationRequest();
  const [kind, setKind] = useState<RealisationRequestKind>("extension");
  const [ids, setIds] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const [date, setDate] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setKind(prefill?.kind ?? kinds.find((k) => k === initialKind) ?? kinds[0] ?? "extension");
      setIds(prefill?.realisation_ids?.length ? prefill.realisation_ids : preselect ? [preselect] : []);
      setReason(prefill?.reason ?? "");
      setDate(prefill?.requested_date ?? null);
      setAmount(prefill?.amount ?? "");
      setTouched(false);
      setError(null);
    }
  }
  const declaration = packTerm(pack.code, "exportDeclaration", pack.pack);
  const targets = realisations.items.filter((r) => ids.includes(r.id));
  // --- #353 countdown: a draft that names invoices only (the backend's write-off, an extension with nothing received yet)
  const invoiceMode = !!prefill && !prefill.realisation_ids?.length && prefill.invoice_ids.length > 0;
  // --- end #353
  const currency = prefillCurrency ?? targets[0]?.currency ?? realisations.items[0]?.currency ?? pack.pack?.default_currency ?? "";
  const form = { kind, realisation_ids: ids, reason, requested_date: kind === "extension" ? date : null, amount: kind === "extension" ? null : amount || null };
  const p = invoiceMode ? invoiceRequestProblem(form, currency) : realisationRequestProblem(form, targets); // #353
  const err = (f: string) => (touched && p?.field === f ? tm(`rules.${p.key}`, p.params ?? {}) : undefined);

  async function submit() {
    setTouched(true);
    if (p) return;
    setError(null);
    try {
      const fromRecords = [...new Set(targets.map((x) => x.invoice_id))];
      const r = await create.mutateAsync({ ...form, invoice_ids: invoiceMode || (!fromRecords.length && prefill) ? (prefill?.invoice_ids ?? fromRecords) : fromRecords }); // #353: invoice-only drafts keep their invoices
      onCreated?.(r); // #353
      toast(t("request.createdToast", { ref: r.ref }), { tone: r.warnings.length ? "warn" : "ok", description: t("request.letterNote") });
      onClose();
    } catch (e) {
      setError(requestError(e).text);
    }
  }
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="md"
      title={t("request.new")}
      description={t("request.description")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={submit} loading={create.isPending}>
            {t("request.draftLetter")}
          </Button>
        </>
      }
    >
      <form noValidate className="flex flex-col gap-3" onSubmit={(e) => (e.preventDefault(), void submit())}>
        <Segmented label={t("request.kindLabel")} value={kind} onChange={setKind} items={kinds.map((k) => ({ key: k, label: t(`request.kind.${k}`) }))} />
        {invoiceMode && <p className="m-0 text-[12.5px] text-ink-3">{t("countdown.invoiceDraftNote", { count: prefill?.invoice_ids.length ?? 0 })}</p>}
        {!invoiceMode && (
        <MultiSelect
          label={t("request.declarations", { term: declaration })}
          required
          value={ids}
          onChange={setIds}
          options={realisations.items.map((r) => ({ value: r.id, label: r.declaration_ref ?? r.invoice_ref ?? r.id, hint: r.invoice_ref ?? undefined, description: r.deadline ? t("request.deadlineHint", { date: r.deadline }) : undefined }))}
          error={err("realisation_ids")}
        />
        )}
        {kind === "extension" ? (
          <DateInput label={t("request.newDeadline")} required value={date} onChange={setDate} error={err("requested_date")} />
        ) : (
          <MoneyInput label={kind === "write_off" ? t("request.writeOffAmount") : t("request.reductionAmount")} required currencyLocked value={{ amount, currency }} onChange={(m) => setAmount(m.amount)} error={err("amount")} />
        )}
        <Textarea label={t("request.reason")} required value={reason} onChange={setReason} maxLength={1000} error={err("reason")} placeholder={t("request.reasonPlaceholder")} />
        {error && <Callout tone="block">{error}</Callout>}
      </form>
    </Dialog>
  );
}

/** Pick the bank (a party with the bank role) and its contacts, then propose sending the finalised letter for approval. */
export function SendRequestDialog({ request: r, onClose }: { request: RealisationRequest; onClose: () => void }) {
  const t = useProceedsT();
  const requestError = useRequestError();
  const toast = useToast();
  const router = useRouter();
  const send = useSendRealisationRequest();
  const [bank, setBank] = useState("");
  const [contacts, setContacts] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<{ text: string; code: string | undefined } | null>(null);
  const list = useContacts(bank || null);
  async function submit() {
    setTouched(true);
    if (!bank || !contacts.length) return;
    setError(null);
    try {
      const sent = await send.mutateAsync({ id: r.id, version: r.version, body: { bank_party_id: bank, contact_ids: contacts, message: message.trim() || null } });
      const approval = sent.approval_id;
      toast(t("request.sentToast"), { tone: "ok", description: t("request.sentToastBody"), action: approval ? { label: t("request.openApproval"), onClick: () => router.push(subjectHref("approval", approval) ?? "/approvals") } : undefined });
      onClose();
    } catch (e) {
      setError(requestError(e));
    }
  }
  const letterHref = subjectHref("document", r.letter_document_id);
  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      title={t("request.sendTitle", { ref: r.ref })}
      description={t("request.sendDescription")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={submit} loading={send.isPending}>
            {t("request.sendAction")}
          </Button>
        </>
      }
    >
      <form noValidate className="flex flex-col gap-3" onSubmit={(e) => (e.preventDefault(), void submit())}>
        <PartyPicker
          label={t("request.bank")}
          required
          role="bank"
          allowCreate={false}
          value={bank}
          onChange={(v) => (setBank(v), setContacts([]))}
          error={touched && !bank ? t("request.bankRequired") : undefined}
        />
        <MultiSelect
          label={t("request.contacts")}
          required
          value={contacts}
          onChange={setContacts}
          disabled={!bank}
          loading={list.isLoading}
          options={(list.data ?? []).map((c) => ({ value: c.id, label: c.name, description: [c.title, c.email].filter(Boolean).join(" · ") }))}
          error={touched && bank && !contacts.length ? t("request.contactsRequired") : undefined}
        />
        <Textarea label={t("request.message")} optional value={message} onChange={setMessage} maxLength={1000} />
        {error && (
          <Callout tone="block">
            {error.text}
            {error.code === "letter_not_final" && letterHref && (
              <>
                {" "}
                <Link href={letterHref} className="text-action hover:underline">
                  {t("request.openLetter")}
                </Link>
              </>
            )}
          </Callout>
        )}
      </form>
    </Dialog>
  );
}

/** Record the bank's answer (approved or rejected), or withdraw the request. */
export function DecideRequestDialog({ request: r, to, onClose }: { request: RealisationRequest; to: RealisationRequestStatus; onClose: () => void }) {
  const t = useProceedsT();
  const requestError = useRequestError();
  const { today } = useWorkspaceDay();
  const update = useUpdateRealisationRequest();
  const [bankRef, setBankRef] = useState(r.bank_reference ?? "");
  const [date, setDate] = useState<string | null>(today);
  const [note, setNote] = useState("");
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const decision = to === "approved" || to === "rejected";
  const missingRef = to === "approved" && !bankRef.trim();
  async function submit() {
    setTouched(true);
    if (missingRef) return;
    setError(null);
    try {
      await update.mutateAsync({
        id: r.id,
        version: r.version,
        body: { status: to, ...(decision ? { bank_reference: bankRef.trim() || null, decided_on: date, decision_note: note.trim() || null } : {}) },
      });
      onClose();
    } catch (e) {
      setError(requestError(e).text);
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={t(`request.to.${to}`)}
      description={t(`request.toHint.${to}`)}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant={to === "withdrawn" || to === "rejected" ? "dangerSolid" : "primary"} onClick={submit} loading={update.isPending}>
            {t(`request.to.${to}`)}
          </Button>
        </>
      }
    >
      <form noValidate className="flex flex-col gap-3" onSubmit={(e) => (e.preventDefault(), void submit())}>
        {decision && (
          <>
            <TextInput label={t("request.bankReference")} required={to === "approved"} optional={to !== "approved"} mono value={bankRef} onChange={setBankRef} error={touched && missingRef ? t("request.bankReferenceRequired") : undefined} />
            <DateInput label={t("request.decidedOn")} value={date} onChange={setDate} max={today} />
            <Textarea label={t("request.decisionNote")} optional value={note} onChange={setNote} maxLength={500} />
          </>
        )}
        {error && <Callout tone="block">{error}</Callout>}
      </form>
    </Dialog>
  );
}
