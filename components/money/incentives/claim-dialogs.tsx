"use client";

// INC-02 Update claim — manual status, amounts, scrip/scroll, credit, deadline, declaration facts (pack fields).
import Link from "next/link";
import { useState } from "react";
import { subjectHref } from "@/components/shell/subject-links";
import { Button, Callout, Checkbox, CurrencyPicker, DateInput, MoneyInput, Select, TextInput, Textarea, useToast } from "@/components/ui";
import { MANUAL_STATUSES, claimUpdateBody, incentiveUpdateProblem, nextStatuses, useCreateIncentive, useUpdateIncentive, type Incentive, type IncentiveStatus } from "@/lib/api/incentives";
import { useShipmentRefs } from "@/lib/api/payments";
import { packTerm } from "@/lib/packs";
import { formatMoney } from "@/lib/format";
import { useErrorText } from "@/lib/i18n/errors";
import { BlockerFixLink } from "./blocker-fix"; // #366
import { Dialog, StatusPill, useHomePack, useMoneyT, useProceedsT, useWorkspaceDay } from "../shared";

/** Where a claimed amount came from: copied from the recorded shipping bill, or typed by a person. Nothing for no amount. */
export function ClaimSource({ claim: c }: { claim: Pick<Incentive, "claimed_amount" | "claimed_amount_source" | "declaration_ref" | "amounts_visible"> }) {
  const t = useProceedsT();
  if (!c.amounts_visible || c.claimed_amount === null) return null;
  const label = c.claimed_amount_source === "declaration" ? t("incentive.source.declaration", { ref: c.declaration_ref ?? "" }) : c.claimed_amount_source === "person" ? t("incentive.source.person") : null;
  return label ? <span className="text-[11.5px] text-ink-4">{label}</span> : null;
}

export const claimTone = (s: IncentiveStatus) => (s === "received" ? "ok" : s === "blocked" || s === "rejected" ? "block" : s === "expired" ? "neutral" : s === "eligible" ? "info" : "warn");

const BOOLEAN_FIELDS = new Set(["rodtep_claimed", "drawback_claimed", "egm_filed"]);
const KNOWN_FIELDS = ["rodtep_claimed", "drawback_claimed", "egm_filed", "invoice_value", "invoice_currency", "drawback_sr_no"] as const;
type KnownField = (typeof KNOWN_FIELDS)[number];

export function UpdateClaimDialog({ claim: c, readOnly, onClose }: { claim: Incentive; readOnly?: boolean; onClose: () => void }) {
  const t = useProceedsT();
  const tm = useMoneyT();
  const errorText = useErrorText();
  const toast = useToast();
  const pack = useHomePack();
  const update = useUpdateIncentive();
  const declaration = packTerm(pack.code, "exportDeclaration", pack.pack);
  const [status, setStatus] = useState<IncentiveStatus>(c.status);
  const [claimed, setClaimed] = useState(c.claimed_amount ?? "");
  const [received, setReceived] = useState(c.received_amount ?? "");
  const [scrip, setScrip] = useState(c.scrip_ref ?? "");
  const [deadline, setDeadline] = useState<string | null>(c.claim_deadline);
  const [declRef, setDeclRef] = useState(c.declaration_ref ?? "");
  const [declDate, setDeclDate] = useState<string | null>(c.declaration_date);
  const [notes, setNotes] = useState(c.notes ?? "");
  const [facts, setFacts] = useState<Record<string, unknown>>({ ...(c.declaration_data ?? {}) });
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const currency = c.currency ?? "";
  const fromShippingBill = c.claimed_amount_source === "declaration" && c.claimed_amount !== null;
  const factsChanged = JSON.stringify(facts) !== JSON.stringify(c.declaration_data ?? {});

  const body = claimUpdateBody(c, { status, claimed, received, scrip, deadline, declRef, declDate, notes, facts });
  const claimedChanged = "claimed_amount" in body;
  // Blockers are re-checked by the server with the new facts; until then the current ones stand.
  const p = incentiveUpdateProblem(c, body, factsChanged ? [] : c.blockers);
  const err = (f: string) => (touched && p?.field === f ? tm(`rules.${p.key}`, p.params ?? {}) : undefined);
  const options = [c.status, ...nextStatuses(c.status)].filter((s, i, a) => a.indexOf(s) === i);
  const label = (k: string) => ((KNOWN_FIELDS as readonly string[]).includes(k) ? t(`incentive.fields.${k as KnownField}`) : k.replace(/_/g, " "));

  async function submit() {
    setTouched(true);
    if (p) return;
    setError(null);
    try {
      const saved = await update.mutateAsync({ id: c.id, version: c.version, body });
      toast(t("incentive.saved", { status: t(`incentive.status.${saved.status}`) }), { tone: "ok" });
      onClose();
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={t("incentive.updateTitle", { programme: c.programme_name, ref: c.declaration_ref ?? "" })}
      description={<StatusPill tone={claimTone(c.status)}>{t(`incentive.status.${c.status}`)}</StatusPill>}
      footer={
        readOnly ? (
          <Button variant="primary" onClick={onClose}>
            {t("common.done")}
          </Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button variant="primary" onClick={submit} loading={update.isPending}>
              {t("incentive.save")}
            </Button>
          </>
        )
      }
    >
      <form noValidate className="flex flex-col gap-5" onSubmit={(e) => (e.preventDefault(), void submit())}>
        {c.blockers.length > 0 && (
          <Callout tone="block" title={t("incentive.blockersTitle", { count: c.blockers.length })}>
            <ul className="m-0 flex list-disc flex-col gap-1 ps-4">
              {c.blockers.map((b) => (
                <li key={b.code}>
                  {b.message} <BlockerFixLink claim={c} blocker={b} />
                </li>
              ))}
            </ul>
            {c.amendment_approval_id ? (
              <Link href={subjectHref("approval", c.amendment_approval_id) ?? "/approvals"} className="hit-y mt-2 inline-block text-[13px] font-medium text-action hover:underline">
                {t("incentive.openAmendment")}
              </Link>
            ) : c.blockers.some((b) => b.action === "amend_declaration") ? (
              <p className="m-0 mt-2 text-[12.5px]">{t("incentive.askBrokerHint")}</p>
            ) : null}
          </Callout>
        )}
        <fieldset disabled={readOnly} className="m-0 grid gap-3 border-0 p-0 sm:grid-cols-2">
          <Select
            label={t("incentive.statusLabel")}
            value={status}
            onChange={(v) => setStatus(v as IncentiveStatus)}
            options={options.map((s) => ({ value: s, label: t(`incentive.status.${s}`), disabled: s !== c.status && !MANUAL_STATUSES.has(s) }))}
            error={err("status")}
            hint={!MANUAL_STATUSES.has(c.status) ? t("incentive.statusComputedHint") : undefined}
          />
          <DateInput label={t("incentive.claimDeadline")} value={deadline} onChange={setDeadline} />
          <MoneyInput label={t("incentive.claimed")} optional currencyLocked value={{ amount: claimed, currency }} onChange={(m) => setClaimed(m.amount)} error={err("claimed_amount")} hint={fromShippingBill && claimedChanged && claimed !== "" ? t("incentive.source.replaceHint", { amount: formatMoney({ amount: c.claimed_amount!, currency }, { display: "code" }) }) : undefined} />
          <MoneyInput label={t("incentive.receivedAmount")} optional currencyLocked value={{ amount: received, currency }} onChange={(m) => setReceived(m.amount)} error={err("received_amount")} hint={status === "received" ? t("incentive.receivedHint") : undefined} />
          <TextInput className="sm:col-span-2" label={t("incentive.scrip")} optional mono value={scrip} onChange={setScrip} />
        </fieldset>
        <fieldset disabled={readOnly} className="m-0 flex flex-col gap-3 rounded-card border border-line-soft p-3">
          <legend className="eyebrow px-1">{t("incentive.declarationFacts", { term: declaration })}</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextInput label={t("incentive.declarationRef", { term: declaration })} mono value={declRef} onChange={setDeclRef} />
            <DateInput label={t("incentive.declarationDate")} value={declDate} onChange={setDeclDate} />
            {c.declaration_fields.map((k) =>
              BOOLEAN_FIELDS.has(k) ? (
                <Checkbox key={k} className="sm:col-span-2" checked={facts[k] === true} onChange={(v) => setFacts((f) => ({ ...f, [k]: v }))} label={label(k)} />
              ) : (
                <TextInput key={k} label={label(k)} mono value={String(facts[k] ?? "")} onChange={(v) => setFacts((f) => ({ ...f, [k]: v }))} />
              ),
            )}
          </div>
          {factsChanged && <p className="m-0 text-[12px] text-ink-4">{t("incentive.factsRecheck")}</p>}
        </fieldset>
        <Textarea label={t("incentive.notes")} optional value={notes} onChange={setNotes} maxLength={1000} disabled={readOnly} />
        {touched && p && !p.field && <Callout tone="block">{tm(`rules.${p.key}`, p.params ?? {})}</Callout>}
        {touched && p && p.field === "currency" && <Callout tone="block">{tm(`rules.${p.key}`, p.params ?? {})}</Callout>}
        {error && <Callout tone="block">{error}</Callout>}
      </form>
    </Dialog>
  );
}

export function NewClaimDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useProceedsT();
  const errorText = useErrorText();
  const pack = useHomePack();
  const { baseCurrency } = useWorkspaceDay();
  const shipments = useShipmentRefs();
  const create = useCreateIncentive();
  const [programme, setProgramme] = useState("");
  const [shipment, setShipment] = useState("");
  const [expected, setExpected] = useState("");
  const [currency, setCurrency] = useState(baseCurrency);
  const [deadline, setDeadline] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setProgramme(pack.programmes[0]?.code ?? "");
      setShipment("");
      setExpected("");
      setCurrency(baseCurrency);
      setDeadline(null);
      setError(null);
    }
  }
  async function submit() {
    if (!programme || !shipment) return;
    setError(null);
    try {
      await create.mutateAsync({ programme_code: programme, shipment_id: shipment, expected_amount: expected || null, currency: expected ? currency : null, claim_deadline: deadline });
      onClose();
    } catch (e) {
      setError(errorText(e));
    }
  }
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      title={t("incentive.new")}
      description={t("incentive.newDescription")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={submit} loading={create.isPending} disabled={!programme || !shipment}>
            {t("incentive.create")}
          </Button>
        </>
      }
    >
      <form noValidate className="flex flex-col gap-3" onSubmit={(e) => (e.preventDefault(), void submit())}>
        <Select label={t("incentive.programme")} required value={programme} onChange={setProgramme} options={pack.programmes.map((p) => ({ value: p.code, label: p.name }))} />
        <Select label={t("incentive.shipment")} required value={shipment} onChange={setShipment} options={(shipments.data ?? []).map((s) => ({ value: s.id, label: s.ref, hint: s.customer_name ?? undefined }))} placeholder={t("incentive.chooseShipment")} />
        <div className="grid grid-cols-[minmax(0,1fr)_8rem] gap-2">
          <MoneyInput label={t("incentive.expected")} optional currencyLocked value={{ amount: expected, currency }} onChange={(m) => setExpected(m.amount)} />
          <CurrencyPicker label={t("common.currency")} value={currency} onChange={setCurrency} />
        </div>
        <DateInput label={t("incentive.claimDeadline")} optional value={deadline} onChange={setDeadline} />
        {error && <Callout tone="block">{error}</Callout>}
      </form>
    </Dialog>
  );
}
