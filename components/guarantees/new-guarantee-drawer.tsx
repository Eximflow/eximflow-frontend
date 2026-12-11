"use client";

// GTE-01 New guarantee: direction, instrument, purpose, rules, amount, dates, parties, issuing bank and at most one
// linked record. Saves a draft; activating it is a separate move on the record.
import { useState } from "react";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { Button, Callout, Combobox, DateInput, Drawer, MoneyInput, Segmented, Select, TextInput, Textarea, useToast } from "@/components/ui";
import { usePartySearch } from "@/lib/api/customs/lookup";
import { errorCode } from "@/components/customs/shared";
import {
  FIELD_OF_CODE,
  GUARANTEE_DIRECTIONS,
  GUARANTEE_INSTRUMENTS,
  GUARANTEE_PURPOSES,
  GUARANTEE_RULES,
  LINK_KINDS,
  createIssues,
  linkFields,
  useAnyPartySearch,
  useCreateBankGuarantee,
  useLinkSearch,
  type BankGuarantee,
  type CreateIssue,
  type GuaranteeDirection,
  type GuaranteeField,
  type GuaranteeInstrument,
  type GuaranteePurpose,
  type GuaranteeRules,
  type LinkKind,
} from "@/lib/api/guarantees";

export function NewGuaranteeDrawer({ onClose, onCreated }: { onClose: () => void; onCreated: (g: BankGuarantee) => void }) {
  const t = useT("lc");
  const errorText = useErrorText();
  const toast = useToast();
  const create = useCreateBankGuarantee();
  const [direction, setDirection] = useState<GuaranteeDirection>("issued");
  const [instrument, setInstrument] = useState<GuaranteeInstrument>("guarantee");
  const [purpose, setPurpose] = useState<GuaranteePurpose>("advance_payment");
  const [rules, setRules] = useState<GuaranteeRules>("none");
  const [money, setMoney] = useState({ amount: "", currency: "USD" });
  const [issue, setIssue] = useState<string | null>(null);
  const [expiry, setExpiry] = useState<string | null>(null);
  const [claimEnd, setClaimEnd] = useState<string | null>(null);
  const [applicantQ, setApplicantQ] = useState("");
  const [applicant, setApplicant] = useState("");
  const [beneficiaryQ, setBeneficiaryQ] = useState("");
  const [beneficiary, setBeneficiary] = useState("");
  const [bankQ, setBankQ] = useState("");
  const [bank, setBank] = useState("");
  const [ourRef, setOurRef] = useState("");
  const [bankRef, setBankRef] = useState("");
  const [linkKind, setLinkKind] = useState<LinkKind | "">("");
  const [linkQ, setLinkQ] = useState("");
  const [linkId, setLinkId] = useState("");
  const [notes, setNotes] = useState("");
  const [attempted, setAttempted] = useState(false);
  const [serverField, setServerField] = useState<{ field: GuaranteeField; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const applicants = useAnyPartySearch(applicantQ);
  const beneficiaries = useAnyPartySearch(beneficiaryQ);
  const banks = usePartySearch("bank", bankQ);
  const links = useLinkSearch(linkKind || null, linkQ);

  const draft = { amount: money.amount, currency: money.currency, issue_date: issue, expiry_date: expiry, claim_period_end: claimEnd, applicant_id: applicant, beneficiary_id: beneficiary, issuing_bank_id: bank, linkKind: linkKind || null, linkId };
  const issues = createIssues(draft);
  const local = (f: CreateIssue["field"]) => {
    const i = attempted ? issues.find((x) => x.field === f) : undefined;
    return i ? t(`guarantees.issues.${i.code}`) : undefined;
  };
  const remote = (...fields: GuaranteeField[]) => (serverField && fields.includes(serverField.field) ? serverField.text : undefined);
  const opts = (r: { data?: { id: string; name: string; country: string | null }[] }) => (r.data ?? []).map((p) => ({ value: p.id, label: p.name, hint: p.country ?? undefined }));
  const side = direction === "issued" ? { applicant: t("guarantees.create.weApplicant"), beneficiary: t("guarantees.create.theirBeneficiary") } : { applicant: t("guarantees.create.theirApplicant"), beneficiary: t("guarantees.create.weBeneficiary") };

  const save = async () => {
    setAttempted(true);
    setError(null);
    setServerField(null);
    if (issues.length) return;
    try {
      const g = await create.mutateAsync({
        direction,
        instrument,
        purpose,
        rules,
        amount: money.amount,
        currency: money.currency,
        issue_date: issue!,
        expiry_date: expiry!,
        claim_period_end: claimEnd,
        applicant_id: applicant,
        beneficiary_id: beneficiary,
        issuing_bank_id: bank,
        our_ref: ourRef.trim() || null,
        bank_ref: bankRef.trim() || null,
        notes: notes.trim() || null,
        ...linkFields(linkKind || null, linkId),
      });
      const ref = g.our_ref ?? g.bank_ref;
      toast(ref ? t("guarantees.create.created", { ref }) : t("guarantees.create.createdNoRef"), { tone: "ok" });
      onCreated(g);
    } catch (err) {
      const field = FIELD_OF_CODE[errorCode(err) ?? ""];
      if (field) setServerField({ field, text: errorText(err) });
      else setError(errorText(err));
    }
  };

  return (
    <Drawer
      open
      onClose={onClose}
      size="md"
      autoFocusField
      title={t("guarantees.create.title")}
      description={t("guarantees.create.description")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={create.isPending}>
            {t("shared.cancel")}
          </Button>
          <Button variant="primary" onClick={() => void save()} loading={create.isPending}>
            {t("guarantees.create.save")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5" onKeyDown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && void save()}>
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium text-ink-2">{t("guarantees.create.direction")}</span>
          <Segmented<GuaranteeDirection> label={t("guarantees.create.direction")} value={direction} onChange={setDirection} items={GUARANTEE_DIRECTIONS.map((d) => ({ key: d, label: t(`guarantees.direction.${d}`) }))} />
          <span className="text-[12px] text-ink-4">{t(`guarantees.create.directionHint.${direction}`)}</span>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <Select label={t("guarantees.columns.instrument")} value={instrument} onChange={(v) => setInstrument(v as GuaranteeInstrument)} options={GUARANTEE_INSTRUMENTS.map((i) => ({ value: i, label: t(`guarantees.instrument.${i}`) }))} />
          <Select label={t("guarantees.columns.purpose")} value={purpose} onChange={(v) => setPurpose(v as GuaranteePurpose)} options={GUARANTEE_PURPOSES.map((p) => ({ value: p, label: t(`guarantees.purpose.${p}`) }))} />
          <Select label={t("guarantees.create.rules")} value={rules} onChange={(v) => setRules(v as GuaranteeRules)} options={GUARANTEE_RULES.map((r) => ({ value: r, label: t(`guarantees.rules.${r}`) }))} />
          <MoneyInput label={t("guarantees.create.amount")} value={money} onChange={setMoney} required error={local("amount") ?? local("currency") ?? remote("amount", "currency")} />
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          <DateInput label={t("guarantees.create.issueDate")} value={issue} onChange={setIssue} required error={local("issue_date")} />
          <DateInput label={t("guarantees.create.expiryDate")} value={expiry} onChange={setExpiry} required error={local("expiry_date") ?? remote("expiry_date")} />
          <DateInput label={t("guarantees.create.claimEnd")} value={claimEnd} onChange={setClaimEnd} optional error={local("claim_period_end") ?? remote("claim_period_end")} hint={t("guarantees.create.claimEndHint")} />
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <Combobox label={side.applicant} value={applicant} options={opts(applicants)} serverFiltered onQueryChange={setApplicantQ} onChange={setApplicant} loading={applicants.isFetching} required error={local("applicant_id") ?? remote("parties")} />
          <Combobox label={side.beneficiary} value={beneficiary} options={opts(beneficiaries)} serverFiltered onQueryChange={setBeneficiaryQ} onChange={setBeneficiary} loading={beneficiaries.isFetching} required error={local("beneficiary_id")} />
          <Combobox label={t("guarantees.create.bank")} value={bank} options={opts(banks as { data?: { id: string; name: string; country: string | null }[] })} serverFiltered onQueryChange={setBankQ} onChange={setBank} loading={banks.isFetching} required error={local("issuing_bank_id") ?? remote("issuing_bank_id")} />
          <TextInput label={t("guarantees.create.ourRef")} value={ourRef} onChange={setOurRef} optional />
          <TextInput label={t("guarantees.create.bankRef")} value={bankRef} onChange={setBankRef} optional />
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <Select
            label={t("guarantees.create.linkKind")}
            value={linkKind}
            onChange={(v) => {
              setLinkKind(v as LinkKind | "");
              setLinkId("");
              setLinkQ("");
            }}
            options={[{ value: "", label: t("guarantees.create.linkNone") }, ...LINK_KINDS.map((k) => ({ value: k, label: t(`guarantees.linkKind.${k}`) }))]}
            hint={t("guarantees.create.linkHint")}
            optional
          />
          {linkKind && <Combobox label={t("guarantees.create.link")} value={linkId} options={(links.data ?? []).map((o) => ({ value: o.id, label: o.ref, hint: o.hint ?? undefined }))} serverFiltered onQueryChange={setLinkQ} onChange={setLinkId} loading={links.isFetching} required error={local("link") ?? remote("link")} />}
        </div>
        <Textarea label={t("guarantees.create.notes")} value={notes} onChange={setNotes} rows={2} optional />
        {error && <Callout tone="block">{error}</Callout>}
        <p className="m-0 text-[12.5px] text-ink-4">{t("guarantees.create.draftHint")}</p>
      </div>
    </Drawer>
  );
}
