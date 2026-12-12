"use client";

// GTE-02 Edit terms: a draft's amount, currency, dates, parties and linked record; an active guarantee keeps the amount,
// currency and issue date fixed (the backend rule). Saves with If-Match; a stale record refreshes instead.
import { useState } from "react";
import { useT } from "@/lib/i18n";
import { Button, Callout, Combobox, DateInput, Drawer, MoneyInput, Select, useToast } from "@/components/ui";
import { usePartySearch } from "@/lib/api/customs/lookup";
import {
  LINK_KINDS,
  createIssues,
  editDraftOf,
  linkKindOf,
  updateBody,
  useAnyPartySearch,
  useLinkSearch,
  useUpdateBankGuarantee,
  type BankGuarantee,
  type CreateIssue,
  type GuaranteeField,
  type LinkKind,
} from "@/lib/api/guarantees";

type Failure = { field: GuaranteeField | null; text: string } | null;

export function EditGuaranteeDrawer({ g: live, onClose, onFailure }: { g: BankGuarantee; onClose: () => void; onFailure: (err: unknown) => Failure }) {
  const t = useT("lc");
  const toast = useToast();
  // The record as it was when the drawer opened: the form's starting values, the lock, the diff and the If-Match
  // version all come from this copy, so a change made meanwhile by someone else is a 412, never a silent overwrite.
  const [g] = useState(() => live);
  const update = useUpdateBankGuarantee(g.id);
  const start = editDraftOf(g);
  const locked = g.status !== "draft";
  const [money, setMoney] = useState({ amount: start.amount, currency: start.currency });
  const [issue, setIssue] = useState<string | null>(start.issue_date);
  const [expiry, setExpiry] = useState<string | null>(start.expiry_date);
  const [claimEnd, setClaimEnd] = useState<string | null>(start.claim_period_end);
  const [applicantQ, setApplicantQ] = useState("");
  const [applicant, setApplicant] = useState(start.applicant_id);
  const [beneficiaryQ, setBeneficiaryQ] = useState("");
  const [beneficiary, setBeneficiary] = useState(start.beneficiary_id);
  const [bankQ, setBankQ] = useState("");
  const [bank, setBank] = useState(start.issuing_bank_id);
  const [linkKind, setLinkKind] = useState<LinkKind | "">(linkKindOf(g) ?? "");
  const [linkQ, setLinkQ] = useState("");
  const [linkId, setLinkId] = useState(start.linkId);
  const [attempted, setAttempted] = useState(false);
  const [failure, setFailure] = useState<Failure>(null);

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
  const remote = (...fields: GuaranteeField[]) => (failure?.field && fields.includes(failure.field) ? failure.text : undefined);
  // A party error belongs to whichever party was changed (the applicant when neither was).
  const partyOn = (which: "applicant" | "beneficiary") => {
    const a = applicant !== start.applicant_id;
    const b = beneficiary !== start.beneficiary_id;
    return which === "applicant" ? a || !b : b;
  };
  const opts = (r: { data?: { id: string; name: string; country: string | null }[] }) => (r.data ?? []).map((p) => ({ value: p.id, label: p.name, hint: p.country ?? undefined }));
  const current = (id: string, name: string | null | undefined) => (name ? { value: id, label: name } : undefined);
  const side = g.direction === "issued" ? { applicant: t("guarantees.create.weApplicant"), beneficiary: t("guarantees.create.theirBeneficiary") } : { applicant: t("guarantees.create.theirApplicant"), beneficiary: t("guarantees.create.weBeneficiary") };
  const linkLabel = (k: LinkKind) => t(`guarantees.linkKind.${k}`);

  const save = async () => {
    setAttempted(true);
    setFailure(null);
    if (issues.length) return;
    const body = updateBody(g, draft);
    if (Object.keys(body).length === 0) {
      onClose();
      return;
    }
    try {
      await update.mutateAsync({ body, version: g.version });
      toast(t("guarantees.edit.saved"), { tone: "ok" });
      onClose();
    } catch (err) {
      const f = onFailure(err);
      if (f) setFailure(f);
    }
  };

  return (
    <Drawer
      open
      onClose={onClose}
      size="md"
      autoFocusField
      title={t("guarantees.edit.title")}
      description={locked ? t("guarantees.edit.descriptionActive") : t("guarantees.edit.description")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={update.isPending}>
            {t("shared.cancel")}
          </Button>
          <Button variant="primary" onClick={() => void save()} loading={update.isPending}>
            {t("guarantees.edit.save")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5" onKeyDown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && void save()}>
        <MoneyInput label={t("guarantees.create.amount")} value={money} onChange={setMoney} required disabled={locked} error={local("amount") ?? local("currency") ?? remote("amount", "currency")} />
        <div className="grid gap-4 md:grid-cols-3">
          <DateInput label={t("guarantees.create.issueDate")} value={issue} onChange={setIssue} required disabled={locked} error={local("issue_date")} />
          <DateInput label={t("guarantees.create.expiryDate")} value={expiry} onChange={setExpiry} required error={local("expiry_date") ?? remote("expiry_date")} />
          <DateInput label={t("guarantees.create.claimEnd")} value={claimEnd} onChange={setClaimEnd} optional error={local("claim_period_end") ?? remote("claim_period_end")} hint={t("guarantees.create.claimEndHint")} />
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <Combobox label={side.applicant} value={applicant} options={opts(applicants)} selectedOption={current(start.applicant_id, g.applicant_name)} serverFiltered onQueryChange={setApplicantQ} onChange={setApplicant} loading={applicants.isFetching} required error={local("applicant_id") ?? (partyOn("applicant") ? remote("parties") : undefined)} />
          <Combobox label={side.beneficiary} value={beneficiary} options={opts(beneficiaries)} selectedOption={current(start.beneficiary_id, g.beneficiary_name)} serverFiltered onQueryChange={setBeneficiaryQ} onChange={setBeneficiary} loading={beneficiaries.isFetching} required error={local("beneficiary_id") ?? (partyOn("beneficiary") ? remote("parties") : undefined)} />
          <Combobox label={t("guarantees.create.bank")} value={bank} options={opts(banks as { data?: { id: string; name: string; country: string | null }[] })} selectedOption={current(start.issuing_bank_id, g.issuing_bank_name)} serverFiltered onQueryChange={setBankQ} onChange={setBank} loading={banks.isFetching} required error={local("issuing_bank_id") ?? remote("issuing_bank_id")} />
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <Select
            label={t("guarantees.create.linkKind")}
            value={linkKind}
            onChange={(v) => {
              setLinkKind(v as LinkKind | "");
              setLinkId(v === (linkKindOf(g) ?? "") ? start.linkId : "");
              setLinkQ("");
            }}
            options={[{ value: "", label: t("guarantees.create.linkNone") }, ...LINK_KINDS.map((k) => ({ value: k, label: linkLabel(k) }))]}
            hint={t("guarantees.create.linkHint")}
            optional
          />
          {linkKind && (
            <Combobox
              label={t("guarantees.create.link")}
              value={linkId}
              options={(links.data ?? []).map((o) => ({ value: o.id, label: o.ref, hint: o.hint ?? undefined }))}
              selectedOption={g.linked && linkId === g.linked.id ? current(g.linked.id, g.linked.ref ?? g.linked.id) : undefined}
              serverFiltered
              onQueryChange={setLinkQ}
              onChange={setLinkId}
              loading={links.isFetching}
              required
              error={local("link") ?? remote("link")}
            />
          )}
        </div>
        {failure && !failure.field && <Callout tone="block">{failure.text}</Callout>}
      </div>
    </Drawer>
  );
}
