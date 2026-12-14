"use client";

// BNK-02 New bank submission: route (LC, D/P, D/A, direct), the LC and its balance, our bank and account, the
// drawee, the shipments (amount prefilled), the documents with originals and copies, amount and tenor. Saves a
// draft; lodging with the bank is a separate move on the bill (the person's action, nothing automatic).
import { useState } from "react";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { Button, Callout, Checkbox, Combobox, MoneyInput, MultiSelect, NumberInput, Segmented, Select, TextInput, Textarea, useToast } from "@/components/ui";
import { formatDecimal } from "@/components/patterns";
import { BANK_ROUTES, newBillIssues, prefillAmount, useCreateBankSubmission, type BankRoute, type BankSubmission, type NewBillIssue, type SubmissionDocumentIn } from "@/lib/api/bank-submissions";
import { isEnded, useLettersOfCredit } from "@/lib/api/lc";
import { useBankAccounts, useLinkedShipments, usePartySearch, useShipmentDocuments, useShipmentSearch, type ShipmentOption } from "@/lib/api/customs/lookup";
import { useInvoiceValues } from "@/lib/api/customs/invoice-values";
import { getApiMode } from "@/lib/api/core/config";
import { PaddedDialog } from "@/components/customs/shared";
import { shipmentOption } from "@/components/customs/shipment-picker";
import { isDocType } from "@/components/lc/labels";

export function NewBillDialog({ open, onClose, onCreated, lcId, shipmentId }: { open: boolean; onClose: () => void; onCreated: (b: BankSubmission) => void; lcId?: string | null; shipmentId?: string | null }) {
  const t = useT("lc");
  const errorText = useErrorText();
  const toast = useToast();
  const create = useCreateBankSubmission();
  const lcs = useLettersOfCredit({ limit: 200, role: "beneficiary" });
  const accounts = useBankAccounts();
  const [route, setRoute] = useState<BankRoute>(lcId ? "lc" : "dp");
  const [lc, setLc] = useState(lcId ?? "");
  const [bankQ, setBankQ] = useState("");
  const [bank, setBank] = useState("");
  const banks = usePartySearch("bank", bankQ, open);
  const [draweeQ, setDraweeQ] = useState("");
  const [drawee, setDrawee] = useState("");
  const drawees = usePartySearch("customer", draweeQ, open);
  const [account, setAccount] = useState("");
  const [counterparty, setCounterparty] = useState("");
  const [shipQ, setShipQ] = useState("");
  const shipSearch = useShipmentSearch(shipQ, "export", open);
  const [picked, setPicked] = useState<ShipmentOption[]>([]);
  const [shipmentsTouched, setShipmentsTouched] = useState(false);
  const [docs, setDocs] = useState<Record<string, { on: boolean; originals: string; copies: string }>>({});
  const [amount, setAmount] = useState<{ amount: string; currency: string } | null>(null);
  const [tenorDays, setTenorDays] = useState("0");
  const [tenorText, setTenorText] = useState("");
  const [notes, setNotes] = useState("");
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lcRec = lcs.items.find((l) => l.id === lc) ?? null;
  // A linked shipment can be older than the first page of the search menu.
  const linkedIds = (route === "lc" ? lcRec?.links ?? [] : []).filter((l) => l.subject_type === "shipment").map((l) => l.subject_id);
  if (shipmentId) linkedIds.push(shipmentId);
  const linked = useLinkedShipments(open && !shipmentsTouched ? linkedIds : []);
  const loadingLinks = linked.some((q) => q.isPending);
  const linkError = linked.find((q) => q.error)?.error;
  const shipments = shipmentsTouched ? picked : linked.flatMap(({ data }) => (data?.direction === "export" ? [data] : []));
  const shipDocs = useShipmentDocuments(shipments.map((s) => s.id));
  const selected = shipDocs.data?.filter((d) => docs[d.id]?.on ?? true);
  const invoices = useInvoiceValues(shipments.map((s) => s.id), selected);
  const mockDirectory = getApiMode() === "mock" && !shipDocs.data?.some((d) => d.generated);
  const prefill = loadingLinks || linkError || shipDocs.isFetching || shipDocs.error ? null : prefillAmount(
    mockDirectory && shipments.every((s) => s.currency && s.value)
      ? shipments.map((s) => ({ currency: s.currency!, value: s.value! }))
      : invoices.values.map((v) => ({ currency: v.currency, value: v.drawn })),
  );
  const value = amount ?? (route === "lc" && lcRec ? { amount: prefill?.currency === lcRec.currency ? prefill.amount : "", currency: lcRec.currency } : (prefill ?? { amount: "", currency: "USD" }));

  const documents: SubmissionDocumentIn[] = (shipDocs.data ?? [])
    .filter((d) => d.documentTypeCode !== "CUSTOMS_CHECKLIST")
    .filter((d) => docs[d.id]?.on ?? true)
    .map((d) => ({ document_id: d.id, originals: Number(docs[d.id]?.originals ?? (d.documentTypeCode === "BL" ? "3" : "1")), copies: Number(docs[d.id]?.copies ?? "1") }));

  const input = {
    route,
    lc_id: route === "lc" ? lc || null : null,
    bank_id: bank,
    drawee_id: route === "dp" || route === "da" ? drawee || null : null,
    credit_account_id: account || null,
    counterparty_bank: counterparty || null,
    shipment_ids: shipments.map((s) => s.id),
    documents,
    amount: value.amount,
    currency: value.currency,
    tenor_days: Number(tenorDays || 0),
    tenor_text: tenorText || null,
    notes: notes || null,
  };
  const issues = newBillIssues(input, lcRec && lcRec.balance ? { status: lcRec.status, currency: lcRec.currency, balance: lcRec.balance } : null);
  const issueText = (i: NewBillIssue) =>
    i.code === "lc_amount_exceeded" ? t("bank.issues.lc_amount_exceeded", { available: `${formatDecimal(i.available ?? "0", { scale: 2 })} ${lcRec?.currency ?? ""}` }) : i.code === "lc_currency" ? t("bank.issues.lc_currency", { currency: i.currency }) : t(`bank.issues.${i.code}`);
  const fieldError = (f: NewBillIssue["field"]) => {
    const i = attempted ? issues.find((x) => x.field === f) : undefined;
    return i ? issueText(i) : undefined;
  };
  const bankMissing = attempted && !bank;

  const save = async () => {
    setAttempted(true);
    setError(null);
    if (issues.length || !bank || loadingLinks || shipDocs.isFetching || invoices.loading || linkError) return;
    try {
      const b = await create.mutateAsync(input);
      toast(t("bank.create.created", { ref: b.ref }), { tone: "ok" });
      onCreated(b);
    } catch (err) {
      setError(errorText(err));
    }
  };

  const lcOptions = lcs.items.filter((l) => !isEnded(l.status) && (l.status === "accepted" || l.status === "utilized" || l.id === lcId)).map((l) => ({ value: l.id, label: l.lc_number ?? t("shared.notStated"), hint: `${l.balance ? formatDecimal(l.balance, { scale: 2 }) : formatDecimal(l.amount, { scale: 2 })} ${l.currency}` }));

  return (
    <PaddedDialog
      open={open}
      onClose={onClose}
      size="lg"
      title={t("bank.create.title")}
      description={t("bank.create.description")}
      dismissible={!create.isPending}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={create.isPending}>
            {t("shared.cancel")}
          </Button>
          <Button variant="primary" onClick={() => void save()} disabled={loadingLinks || shipDocs.isFetching || invoices.loading || !!linkError} loading={create.isPending}>
            {t("bank.create.save")}
          </Button>
        </>
      }
    >
      <div
        className="flex flex-col gap-5"
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void save();
        }}
      >
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium text-ink-2">{t("bank.create.route")}</span>
          <Segmented<BankRoute> label={t("bank.create.route")} value={route} onChange={setRoute} items={BANK_ROUTES.map((r) => ({ key: r, label: t(`bank.route.${r}`) }))} />
          <span className="text-[12px] text-ink-4">{t(`bank.routeLong.${route}`)}</span>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {route === "lc" && (
            <Select label={t("bank.create.lc")} value={lc} onChange={setLc} options={lcOptions} placeholder={t("bank.create.chooseLc")} required error={fieldError("lc_id")} hint={lcRec?.balance ? t("bank.create.lcBalance", { balance: `${formatDecimal(lcRec.balance, { scale: 2 })} ${lcRec.currency}` }) : undefined} />
          )}
          <Combobox label={t("bank.create.bank")} value={bank} options={(banks.data ?? []).map((p) => ({ value: p.id, label: p.name, hint: p.country }))} serverFiltered onQueryChange={setBankQ} onChange={setBank} loading={banks.isFetching} required error={bankMissing ? t("bank.create.bankRequired") : undefined} />
          {(route === "dp" || route === "da") && (
            <Combobox label={t("bank.create.drawee")} value={drawee} options={(drawees.data ?? []).map((p) => ({ value: p.id, label: p.name, hint: p.country }))} serverFiltered onQueryChange={setDraweeQ} onChange={setDrawee} loading={drawees.isFetching} required error={fieldError("drawee_id")} />
          )}
          <Select label={t("bank.create.account")} value={account} onChange={setAccount} options={(accounts.data ?? []).map((a) => ({ value: a.id, label: a.label, hint: a.currency }))} placeholder={t("bank.create.chooseAccount")} optional />
          {route !== "direct" && <TextInput label={t("bank.create.counterpartyBank")} value={counterparty} onChange={setCounterparty} optional />}
        </div>
        <MultiSelect
          label={t("bank.create.shipments")}
          value={shipments.map((s) => s.id)}
          options={(shipSearch.data ?? []).map(shipmentOption)}
          selectedOptions={shipments.map(shipmentOption)}
          serverFiltered
          onQueryChange={setShipQ}
          loading={shipSearch.isFetching || loadingLinks}
          onChange={(ids) => {
            setShipmentsTouched(true);
            const pool = [...shipments, ...(shipSearch.data ?? [])];
            setPicked(ids.map((id) => pool.find((s) => s.id === id)).filter((s): s is ShipmentOption => !!s));
          }}
          required
          error={linkError ? errorText(linkError) : fieldError("shipment_ids")}
        />
        {shipments.length > 0 && (
          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
            <legend className="mb-2 p-0 text-[13px] font-medium text-ink-2">{t("bank.create.documents")}</legend>
            {(shipDocs.data ?? []).filter((d) => d.documentTypeCode !== "CUSTOMS_CHECKLIST").length === 0 ? (
              <p className="m-0 text-[12.5px] text-ink-4">{t("bank.create.noDocuments")}</p>
            ) : (
              <ul className="m-0 flex list-none flex-col divide-y divide-hairline rounded-card border border-hairline p-0">
                {(shipDocs.data ?? [])
                  .filter((d) => d.documentTypeCode !== "CUSTOMS_CHECKLIST")
                  .map((d) => {
                    const st = docs[d.id] ?? { on: true, originals: d.documentTypeCode === "BL" ? "3" : "1", copies: "1" };
                    const set = (p: Partial<typeof st>) => setDocs((x) => ({ ...x, [d.id]: { ...st, ...p } }));
                    return (
                      <li key={d.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
                        <Checkbox checked={st.on} onChange={(v) => set({ on: v })} label={d.fileName} description={isDocType(d.documentTypeCode) ? t(`docType.${d.documentTypeCode}`) : d.documentTypeCode} className="min-w-0 flex-1 basis-60" />
                        {st.on && (
                          <div className="flex gap-2">
                            <NumberInput label={t("bank.create.originals")} value={st.originals} onChange={(v) => set({ originals: v })} min="0" max="9" className="w-24" />
                            <NumberInput label={t("bank.create.copies")} value={st.copies} onChange={(v) => set({ copies: v })} min="0" max="9" className="w-24" />
                          </div>
                        )}
                      </li>
                    );
                  })}
              </ul>
            )}
          </fieldset>
        )}
        <div className="grid gap-4 md:grid-cols-[minmax(0,1.3fr)_minmax(0,0.7fr)_minmax(0,1fr)]">
          <MoneyInput label={t("bank.create.amount")} value={value} onChange={setAmount} currencyLocked={route === "lc" && !!lcRec} required error={fieldError("amount") ?? fieldError("currency")} hint={prefill && !amount && value.amount ? t("bank.create.prefilled") : undefined} />
          <NumberInput label={t("bank.create.tenorDays")} value={tenorDays} onChange={setTenorDays} min="0" max="720" error={fieldError("tenor_days")} />
          <TextInput label={t("bank.create.tenor")} value={tenorText} onChange={setTenorText} placeholder={t("bank.create.tenorPlaceholder")} optional />
        </div>
        <Textarea label={t("bank.create.notes")} value={notes} onChange={setNotes} rows={2} optional />
        {error && <Callout tone="block">{error}</Callout>}
        <p className="m-0 text-[12.5px] text-ink-4">{t("bank.create.lodgeHint")}</p>
      </div>
    </PaddedDialog>
  );
}
