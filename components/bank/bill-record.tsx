"use client";

// BNK-01 Bank submission record: the bill with its moves (lodge, forwarded, payment, refused, cancelled), the
// documents and covering letter (BNK-02), the bank's discrepancies (BNK-03) and acceptance and maturity (BNK-04).
import Link from "next/link";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { versionOf } from "@/lib/api/core/etag";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { Banner, Button, ButtonLink, Callout, DateInput, KeyValueList, MoneyInput, Select, Tag, TextInput, Textarea, useToast } from "@/components/ui";
import { IconPlus } from "@/components/ui/icons";
import { DateText, FieldList, HistoryList, InlineField, MoneyText, NotStated, RecordPage, StatusText, useRecordWrite, type RecordAction } from "@/components/patterns";
import {
  BANK_DOMAIN,
  acceptanceRefusal,
  allowedMoves,
  bankKeys,
  bankSubmissionsApi,
  canAccept,
  coveringLetter,
  discrepancyFees,
  discrepancyMoves,
  discrepancyUpdateRefusal,
  editableFields,
  isOpenDiscrepancy,
  isTerminal,
  moveForm,
  newDiscrepancyRefusal,
  openDiscrepancyCount,
  shortfall,
  submissionRow,
  suggestedMaturity,
  useAcceptBankSubmission,
  useAddBankDiscrepancy,
  useBankSubmission,
  useTransitionBankSubmission,
  useUpdateBankDiscrepancy,
  type BankDiscrepancy,
  type BankSubmission,
  type BankSubmissionStatus,
  type DiscrepancyResolution,
  type SubmissionTarget,
} from "@/lib/api/bank-submissions";
import { useShipmentInfo } from "@/lib/api/customs/lookup";
import { DayCount, PaddedDialog, Panel, errorCode, filled, useAnyPermission, useToday } from "@/components/customs/shared";
import { BILL_TONE, DOC_TYPES, isDocType } from "@/components/lc/labels";
import type { Tone } from "@/lib/api/core/types";
import { formatMoney } from "@/lib/format";

const DISC_TONE: Record<DiscrepancyResolution, Tone> = { open: "block", waiver_sought: "warn", corrected: "ok", waived: "ok", refused: "block" };

export function BillRecord({ id }: { id: string }) {
  const t = useT("lc");
  const today = useToday();
  const canWrite = useAnyPermission("trade:write", "finance:write");
  const q = useBankSubmission(id);
  const b = q.data;
  const firstShipment = useShipmentInfo(b?.shipments?.[0]?.shipment_id);
  const [move, setMove] = useState<SubmissionTarget | null>(null);
  const [accepting, setAccepting] = useState(false);
  const [disc, setDisc] = useState<{ mode: "add" } | { mode: "resolve"; row: BankDiscrepancy } | null>(null);
  const write = useBillWrite(b);
  useBreadcrumb(b ? b.ref : null);

  const row = b ? submissionRow(b, today) : null;
  const moves = b ? allowedMoves(b.status, b.route, b.tenor_days) : [];
  const ro = !canWrite || (b ? isTerminal(b.status) : false);
  const short = b ? shortfall(b) : null;

  const primary = ((): RecordAction | null => {
    if (!b || !canWrite) return null;
    if (b.status === "draft") return { label: t("bank.moves.submitted"), onClick: () => setMove("submitted") };
    if (canAccept(b.status, b.route, b.tenor_days)) return { label: t("bank.moves.accepted"), onClick: () => setAccepting(true) };
    if (moves.includes("settled")) return { label: t("bank.moves.settled"), onClick: () => setMove("settled"), disabledReason: b.open_discrepancies ? t("bank.issues.open_discrepancies") : null };
    return null;
  })();
  const primaryTarget: BankSubmissionStatus | null = b?.status === "draft" ? "submitted" : b && canAccept(b.status, b.route, b.tenor_days) ? "accepted" : moves.includes("settled") ? "settled" : null;
  const secondary: RecordAction[] = moves
    .filter((m) => m !== primaryTarget && m !== "accepted")
    .map((m) => ({ label: t(`bank.moves.${m as SubmissionTarget}`), hidden: !canWrite, onClick: () => setMove(m as SubmissionTarget), tone: m === "refused" || m === "cancelled" ? ("danger" as const) : undefined }));
  if (b && !isTerminal(b.status) && b.status !== "draft") secondary.push({ label: t("bank.discrepancy.add"), icon: <IconPlus size={14} />, hidden: !canWrite, onClick: () => setDisc({ mode: "add" }) });

  return (
    <>
      <RecordPage
        screen="BNK-01"
        noun={t("bank.record.noun")}
        loading={q.isLoading}
        error={q.error}
        onRetry={() => void q.refetch()}
        back={{ label: t("bank.register.title"), href: "/bank-submissions" }}
        header={
          b && row
            ? {
                ref: b.ref,
                title: b.drawee_name ?? (b.lc_number ? t("bank.letter.underLc", { number: b.lc_number }) : (b.bank_name ?? b.ref)),
                party: b.bank_name ? { name: b.bank_name, role: t("bank.create.bank") } : null,
                status: row.bucket === "overdue" ? <StatusText tone="block">{t("bank.register.buckets.overdue")}</StatusText> : <StatusText tone={BILL_TONE[b.status]}>{t(`bank.status.${b.status}`)}</StatusText>,
                facts: [
                  { label: t("bank.register.columns.amount"), value: <MoneyText value={{ amount: b.amount, currency: b.currency }} /> },
                  { label: t("bank.register.columns.route"), value: t(`bank.route.${b.route}`) },
                  { label: t("bank.create.tenor"), value: b.tenor_text || (b.tenor_days ? t("create.days", { n: b.tenor_days }) : t("bank.record.atSight")) },
                  { label: t("bank.register.columns.submitted"), value: <DateText value={b.submitted_on} /> },
                  ...(row.maturity ? [{ label: t("bank.register.columns.maturity"), value: <span className="flex flex-col leading-tight"><DateText value={row.maturity.on} /><DayCount days={row.maturity.days} tone={row.maturity.tone} /></span> }] : []),
                  ...(b.settled_amount ? [{ label: t("bank.record.received"), value: <MoneyText value={{ amount: b.settled_amount, currency: b.currency }} /> }] : []),
                ],
                primary,
                secondary,
              }
            : { ref: "", title: "" }
        }
        banners={
          b ? (
            <>
              {b.open_discrepancies > 0 && <Banner tone="block">{t("bank.discrepancy.openCount", { count: b.open_discrepancies })}</Banner>}
              {short && <Banner tone="warn">{t("bank.record.shortfall", { amount: formatMoney(short) })}</Banner>}
              {isTerminal(b.status) && b.status_reason && <Banner tone="info">{b.status_reason}</Banner>}
              {(b.warnings ?? []).map((w) => (
                <Banner key={w.code} tone="warn">
                  {w.code === "presented_after_expiry" || w.code === "late_presentation" ? t(`bank.warnings.${w.code}`) : w.message}
                </Banner>
              ))}
            </>
          ) : undefined
        }
        tabs={
          b
            ? [
                { id: "overview", label: t("bank.record.tabs.overview"), content: <Overview b={b} ro={ro} write={write} /> },
                { id: "documents", label: t("bank.record.tabs.documents"), count: b.documents?.length ?? 0, content: <Documents b={b} /> },
                {
                  id: "discrepancies",
                  label: t("bank.record.tabs.discrepancies"),
                  count: b.discrepancies?.length ?? 0,
                  content: <Discrepancies b={b} ro={!canWrite} onAdd={() => setDisc({ mode: "add" })} onResolve={(r) => setDisc({ mode: "resolve", row: r })} />,
                },
                { id: "history", label: t("tabs.history"), content: <HistoryList subject={{ type: "bank_submission", id }} /> },
              ]
            : []
        }
        rail={
          b
            ? {
                deadlines: row?.maturity && b.status === "accepted" ? [{ id: "maturity", label: t("bank.register.columns.maturity"), at: row.maturity.on }] : [],
                related: [
                  ...(b.lc_id && b.lc_number ? [{ id: b.lc_id, ref: b.lc_number, label: t("bank.register.columns.lc"), type: "letter_of_credit", href: `/letters-of-credit/${b.lc_id}` }] : []),
                  ...(b.shipments ?? []).map((s) => ({ id: s.shipment_id, ref: s.ref, label: t("links.shipment"), type: "shipment", href: `/shipments/${s.ref}` })),
                ],
              }
            : undefined
        }
      />
      {write.dialog}
      {b && move && <MoveDialog b={b} to={move} onClose={() => setMove(null)} />}
      {b && accepting && <AcceptanceDialog b={b} blDate={firstShipment.data?.shippedOn ?? null} onClose={() => setAccepting(false)} />}
      {b && disc && <DiscrepancyDialog b={b} state={disc} onClose={() => setDisc(null)} />}
    </>
  );
}

function useBillWrite(b: BankSubmission | undefined) {
  const t = useT("lc");
  const client = useQueryClient();
  return useRecordWrite<BankSubmission>({
    record: b,
    noun: t("bank.record.noun"),
    fields: [
      { key: "bank_reference", label: t("bank.register.columns.bankRef") },
      { key: "counterparty_bank", label: t("bank.create.counterpartyBank") },
      { key: "notes", label: t("bank.create.notes") },
      { key: "tenor_text", label: t("bank.create.tenor") },
    ],
    save: (patch, ifMatch) => bankSubmissionsApi.update(b!.id, patch as never, versionOf(ifMatch) ?? b!.version),
    reload: () => bankSubmissionsApi.get(b!.id),
    onSaved: (saved) => {
      client.setQueryData(bankKeys.detail(saved.id), saved);
      void client.invalidateQueries({ queryKey: BANK_DOMAIN });
    },
  });
}

function Overview({ b, ro, write }: { b: BankSubmission; ro: boolean; write: ReturnType<typeof useBillWrite> }) {
  const t = useT("lc");
  const editable = editableFields(b.status);
  const can = (f: string) => !ro && (editable === null || editable.includes(f));
  const save = (field: keyof BankSubmission) => async (v: string) => {
    const r = await write.save({ [field]: v || null } as Partial<BankSubmission>);
    if (!r) throw new Error(t("terms.notSaved"));
  };
  const letter = coveringLetter(b);
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <Panel title={t("bank.record.terms")} bodyClassName="px-4 py-1 md:px-5">
        <FieldList>
          <InlineField label={t("bank.register.columns.bankRef")} value={b.bank_reference ?? ""} display={b.bank_reference ? <span className="mono">{b.bank_reference}</span> : <NotStated />} readOnly={!can("bank_reference")} onSave={save("bank_reference")} />
          <InlineField label={t("bank.create.counterpartyBank")} value={b.counterparty_bank ?? ""} display={b.counterparty_bank ?? <NotStated />} readOnly={!can("counterparty_bank")} onSave={save("counterparty_bank")} />
          <InlineField label={t("bank.create.tenor")} value={b.tenor_text ?? ""} display={b.tenor_text ?? <NotStated />} readOnly={!can("tenor_text")} onSave={save("tenor_text")} />
          <InlineField label={t("bank.create.notes")} value={b.notes ?? ""} display={b.notes ?? <NotStated />} field={{ type: "textarea", maxLength: 2000 }} readOnly={!can("notes")} onSave={save("notes")} />
        </FieldList>
        {editable !== null && !ro && <p className="m-0 py-3 text-[12px] text-ink-4">{t("bank.issues.submission_locked")}</p>}
      </Panel>
      <Panel title={t("bank.record.parties")}>
        <KeyValueList
          items={filled([
            { key: "bank", label: t("bank.create.bank"), value: b.bank_name },
            { key: "drawee", label: t("bank.create.drawee"), value: b.drawee_name },
            { key: "account", label: t("bank.create.account"), value: b.credit_account_label },
            { key: "lc", label: t("bank.register.columns.lc"), value: b.lc_id && b.lc_number ? <Link className="hit-y mono text-action hover:underline" href={`/letters-of-credit/${b.lc_id}`}>{b.lc_number}</Link> : null },
            { key: "shipments", label: t("bank.register.columns.shipments"), value: (b.shipments ?? []).length ? <span className="mono">{(b.shipments ?? []).map((s) => s.ref).join(", ")}</span> : null },
            { key: "accepted", label: t("bank.acceptance.date"), value: b.acceptance_date ? <DateText value={b.acceptance_date} /> : null },
            { key: "acceptanceRef", label: t("bank.acceptance.ref"), value: b.acceptance_ref, mono: !!b.acceptance_ref },
            { key: "settled", label: t("bank.record.settledOn"), value: b.settled_on ? <DateText value={b.settled_on} /> : null },
          ])}
        />
      </Panel>
      <Panel
        title={t("bank.create.coveringLetter")}
        className="xl:col-span-2"
        description={t("bank.record.letterHint")}
        actions={
          <ButtonLink size="sm" variant="secondary" href={`/print/bank-covering-letter/${encodeURIComponent(b.id)}?source=bank_submission`}>
            {t("bank.record.generateLetter")}
          </ButtonLink>
        }
      >
        <div className="flex flex-col gap-3 text-[13px]">
          <p className="m-0 font-medium text-ink">{t(`bank.letter.heading.${letter.heading}`, { ref: letter.ref, amount: formatMoney(letter.amount), tenor: letter.tenor })}</p>
          {letter.lcNumber && <p className="m-0 text-ink-3">{t("bank.letter.underLc", { number: letter.lcNumber })}</p>}
          <div className="flex flex-col gap-1">
            <span className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-ink-4">{t("bank.letter.enclosures")}</span>
            <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
              {letter.enclosures.map((e, i) => (
                <li key={b.documents?.[i].document_id}>
                  <Tag>
                    {isDocType(e.documentTypeCode) ? t(`docType.${e.documentTypeCode}`) : e.documentTypeCode} · {e.originals ?? "—"}/{e.copies ?? "—"}
                  </Tag>
                </li>
              ))}
            </ul>
          </div>
          <ol className="m-0 flex list-decimal flex-col gap-1 ps-5 text-ink-2 marker:text-[12px] marker:text-ink-4">
            {letter.instructions.map((k) => (
              <li key={k}>{t(`bank.instructions.${k}`)}</li>
            ))}
          </ol>
        </div>
      </Panel>
    </div>
  );
}

function Documents({ b }: { b: BankSubmission }) {
  const t = useT("lc");
  const docs = b.documents ?? [];
  if (!docs.length) return <Callout tone="info">{t("bank.record.noDocuments")}</Callout>;
  return (
    <div className="overflow-x-auto rounded-card border border-hairline bg-panel shadow-raise">
      <table className="w-full min-w-[560px] border-collapse text-[13px]">
        <caption className="sr-only">{t("bank.create.documents")}</caption>
        <thead>
          <tr className="border-b border-hairline text-[12px] text-ink-4">
            <th scope="col" className="px-4 py-2 text-start font-medium">{t("bank.record.document")}</th>
            <th scope="col" className="px-4 py-2 text-start font-medium">{t("bank.record.type")}</th>
            <th scope="col" className="px-4 py-2 text-end font-medium">{t("bank.create.originals")}</th>
            <th scope="col" className="px-4 py-2 text-end font-medium">{t("bank.create.copies")}</th>
          </tr>
        </thead>
        <tbody>
          {docs.map((d) => (
            <tr key={d.document_id} className="border-b border-hairline last:border-0">
              <td className="px-4 py-2.5">
                <Link href={`/documents/${d.document_id}`} className="hit-y text-action hover:underline">
                  {d.file_name}
                </Link>
              </td>
              <td className="px-4 py-2.5 text-ink-2">{isDocType(d.document_type_code) ? t(`docType.${d.document_type_code}`) : d.document_type_code}</td>
              <td className="mono px-4 py-2.5 text-end">{d.originals ?? "—"}</td>
              <td className="mono px-4 py-2.5 text-end">{d.copies ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Discrepancies({ b, ro, onAdd, onResolve }: { b: BankSubmission; ro: boolean; onAdd: () => void; onResolve: (r: BankDiscrepancy) => void }) {
  const t = useT("lc");
  const rows = b.discrepancies ?? [];
  const fees = discrepancyFees(rows);
  const canAdd = !ro && !newDiscrepancyRefusal(b, b.submitted_on ?? "9999-12-31");
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="m-0 text-[13px] text-ink-3">
          {t("bank.discrepancy.openCount", { count: openDiscrepancyCount(rows) })}
          {fees.length > 0 && (
            <>
              {" · "}
              {t("bank.discrepancy.fees")}{" "}
              {fees.map((f) => (
                <MoneyText key={f.currency} value={f} className="ms-1" />
              ))}
            </>
          )}
        </p>
        {canAdd && (
          <Button size="sm" variant="secondary" icon={<IconPlus size={14} />} onClick={onAdd}>
            {t("bank.discrepancy.add")}
          </Button>
        )}
      </div>
      {rows.length === 0 ? (
        <Callout tone="ok">{t("bank.discrepancy.none")}</Callout>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-col gap-2 rounded-card border border-hairline bg-panel p-4 shadow-raise">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="m-0 text-[13.5px] font-medium text-ink">{r.description}</p>
                <StatusText tone={DISC_TONE[r.status]}>{t(`bank.discrepancy.status.${r.status}`)}</StatusText>
              </div>
              <p className="m-0 flex flex-wrap gap-x-3 text-[12.5px] text-ink-4">
                {r.document_type_code && <span>{isDocType(r.document_type_code) ? t(`docType.${r.document_type_code}`) : r.document_type_code}</span>}
                <span>
                  {t("bank.discrepancy.raisedOn")} <DateText value={r.raised_on} />
                </span>
                {r.fee_amount && r.fee_currency && <MoneyText value={{ amount: r.fee_amount, currency: r.fee_currency }} />}
                {r.resolved_on && (
                  <span>
                    {t("bank.discrepancy.resolvedOn")} <DateText value={r.resolved_on} />
                  </span>
                )}
              </p>
              {r.resolution_note && <p className="m-0 text-[12.5px] text-ink-3">{r.resolution_note}</p>}
              {!ro && isOpenDiscrepancy(r.status) && (
                <div className="flex justify-end">
                  <Button size="sm" variant="secondary" onClick={() => onResolve(r)}>
                    {t("bank.discrepancy.resolve")}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function MoveDialog({ b, to, onClose }: { b: BankSubmission; to: SubmissionTarget; onClose: () => void }) {
  const t = useT("lc");
  const errorText = useErrorText();
  const toast = useToast();
  const today = useToday();
  const go = useTransitionBankSubmission(b.id);
  const form = moveForm(to);
  const [date, setDate] = useState<string | null>(today);
  const [reference, setReference] = useState(b.bank_reference ?? "");
  const [amount, setAmount] = useState({ amount: b.amount, currency: b.currency });
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const short = form.amount ? shortfall({ amount: b.amount, settled_amount: amount.amount || null, currency: b.currency }) : null;

  const save = async () => {
    setError(null);
    if (form.reason && !reason.trim()) return setError(t("shared.reasonRequired"));
    if ((to === "submitted" || to === "settled") && !date) return setError(t("bank.record.dateRequired"));
    try {
      await go.mutateAsync({ body: { to, date: form.date ? date : null, reference: form.reference ? reference || null : null, amount: form.amount ? amount.amount : null, reason: form.reason ? reason : null }, version: b.version });
      toast(t("bank.record.moved", { status: t(`bank.status.${to}`) }), { tone: "ok" });
      onClose();
    } catch (err) {
      setError(errorCode(err) === "open_discrepancies" ? t("bank.issues.open_discrepancies") : errorText(err));
    }
  };

  return (
    <PaddedDialog
      open
      onClose={onClose}
      size="sm"
      title={t(`bank.moves.${to}`)}
      description={`${b.ref} · ${formatMoney({ amount: b.amount, currency: b.currency })}`}
      dismissible={!go.isPending}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={go.isPending}>
            {t("shared.cancel")}
          </Button>
          <Button variant={to === "refused" || to === "cancelled" ? "dangerSolid" : "primary"} onClick={() => void save()} loading={go.isPending}>
            {t(`bank.moves.${to}`)}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4" onKeyDown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && void save()}>
        {form.date && <DateInput label={t("bank.moves.date")} value={date} onChange={setDate} max={today} required={to === "submitted" || to === "settled"} />}
        {form.reference && <TextInput label={t("bank.moves.reference")} value={reference} onChange={setReference} optional hint={t("bank.record.referenceHint")} />}
        {form.amount && <MoneyInput label={t("bank.moves.amount")} value={amount} onChange={setAmount} currencyLocked hint={short ? t("bank.record.shortfall", { amount: formatMoney(short) }) : undefined} />}
        {form.reason && <Textarea label={t("bank.moves.reason")} value={reason} onChange={setReason} rows={2} required autoFocus />}
        {to === "submitted" && <p className="m-0 text-[12.5px] text-ink-4">{t("bank.record.lodgeNote")}</p>}
        {error && <Callout tone="block">{error}</Callout>}
      </div>
    </PaddedDialog>
  );
}

// BNK-04 Acceptance and maturity
function AcceptanceDialog({ b, blDate, onClose }: { b: BankSubmission; blDate: string | null; onClose: () => void }) {
  const t = useT("lc");
  const errorText = useErrorText();
  const toast = useToast();
  const today = useToday();
  const accept = useAcceptBankSubmission(b.id);
  const [date, setDate] = useState<string | null>(today);
  const suggested = date ? suggestedMaturity({ tenorDays: b.tenor_days, tenorText: b.tenor_text, acceptanceDate: date, blDate }) : null;
  const [maturity, setMaturity] = useState<string | null>(null);
  const [ref, setRef] = useState("");
  const [error, setError] = useState<string | null>(null);
  const due = maturity ?? suggested;
  const refusal = date && due ? acceptanceRefusal(b, { date, maturity: due, today, openDiscrepancies: b.open_discrepancies }) : null;

  const save = async () => {
    setError(null);
    if (!date || !due) return setError(t("bank.record.dateRequired"));
    if (refusal) return setError(t(`bank.acceptance.refusals.${refusal}`));
    try {
      await accept.mutateAsync({ body: { date, maturity: due, ref: ref || null }, version: b.version });
      toast(t("bank.acceptance.saved"), { tone: "ok" });
      onClose();
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <PaddedDialog
      open
      onClose={onClose}
      size="sm"
      title={t("bank.acceptance.title")}
      description={`${b.ref} · ${b.tenor_text || t("create.days", { n: b.tenor_days })}`}
      dismissible={!accept.isPending}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={accept.isPending}>
            {t("shared.cancel")}
          </Button>
          <Button variant="primary" onClick={() => void save()} loading={accept.isPending}>
            {t("bank.moves.accepted")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <DateInput label={t("bank.acceptance.date")} value={date} onChange={setDate} required max={today} />
        <DateInput label={t("bank.acceptance.maturity")} value={due} onChange={setMaturity} required hint={suggested ? t("bank.acceptance.suggested", { tenor: b.tenor_text || t("create.days", { n: b.tenor_days }) }) : undefined} />
        <TextInput label={t("bank.acceptance.ref")} value={ref} onChange={setRef} optional />
        {refusal && <Callout tone="block">{t(`bank.acceptance.refusals.${refusal}`)}</Callout>}
        {error && !refusal && <Callout tone="block">{error}</Callout>}
        <p className="m-0 text-[12.5px] text-ink-4">{t("bank.acceptance.taskNote")}</p>
      </div>
    </PaddedDialog>
  );
}

// BNK-03 Discrepancy
function DiscrepancyDialog({ b, state, onClose }: { b: BankSubmission; state: { mode: "add" } | { mode: "resolve"; row: BankDiscrepancy }; onClose: () => void }) {
  const t = useT("lc");
  const errorText = useErrorText();
  const toast = useToast();
  const today = useToday();
  const add = useAddBankDiscrepancy(b.id);
  const update = useUpdateBankDiscrepancy(b.id);
  const row = state.mode === "resolve" ? state.row : null;
  const [description, setDescription] = useState("");
  const [doc, setDoc] = useState("");
  const [fee, setFee] = useState<{ amount: string; currency: string }>({ amount: row?.fee_amount ?? "", currency: row?.fee_currency ?? b.currency });
  const [raisedOn, setRaisedOn] = useState<string | null>(today);
  const moves = row ? discrepancyMoves(row.status) : [];
  const [status, setStatus] = useState<DiscrepancyResolution>(moves[0] ?? "waiver_sought");
  const [resolvedOn, setResolvedOn] = useState<string | null>(today);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const busy = add.isPending || update.isPending;

  const save = async () => {
    setError(null);
    try {
      if (!row) {
        if (!description.trim()) return setError(t("bank.discrepancy.describe"));
        const refusal = newDiscrepancyRefusal(b, raisedOn ?? today);
        if (refusal) return setError(t(`bank.discrepancy.refusals.${refusal}`));
        await add.mutateAsync({ description: description.trim(), document_type_code: doc || null, fee_amount: fee.amount || null, fee_currency: fee.amount ? fee.currency : null, raised_on: raisedOn ?? today });
        toast(t("bank.discrepancy.recorded"), { tone: "ok" });
      } else {
        const open = isOpenDiscrepancy(status);
        const patch = { status, resolved_on: open ? null : resolvedOn, resolution_note: note || null, fee_amount: fee.amount || null, fee_currency: fee.amount ? fee.currency : null };
        const refusal = discrepancyUpdateRefusal(row, patch, today);
        if (refusal) return setError(t(`bank.discrepancy.refusals.${refusal}`));
        await update.mutateAsync({ discrepancyId: row.id, body: patch, version: row.version });
        toast(t("bank.discrepancy.updated", { status: t(`bank.discrepancy.status.${status}`) }), { tone: "ok" });
      }
      onClose();
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <PaddedDialog
      open
      onClose={onClose}
      size="md"
      title={row ? t("bank.discrepancy.resolve") : t("bank.discrepancy.add")}
      description={row ? row.description : b.ref}
      dismissible={!busy}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t("shared.cancel")}
          </Button>
          <Button variant="primary" onClick={() => void save()} loading={busy}>
            {row ? t("bank.discrepancy.saveResolution") : t("bank.discrepancy.add")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {!row ? (
          <>
            <Textarea label={t("bank.discrepancy.description")} value={description} onChange={setDescription} rows={3} required autoFocus />
            <div className="grid gap-4 md:grid-cols-2">
              <Select label={t("bank.discrepancy.document")} value={doc} onChange={setDoc} options={DOC_TYPES.map((d) => ({ value: d, label: t(`docType.${d}`) }))} placeholder={t("bank.discrepancy.anyDocument")} optional />
              <DateInput label={t("bank.discrepancy.raisedOn")} value={raisedOn} onChange={setRaisedOn} required max={today} />
            </div>
          </>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            <Select label={t("bank.discrepancy.resolution")} value={status} onChange={(v) => setStatus(v as DiscrepancyResolution)} options={moves.map((m) => ({ value: m, label: t(`bank.discrepancy.status.${m}`) }))} />
            {!isOpenDiscrepancy(status) && <DateInput label={t("bank.discrepancy.resolvedOn")} value={resolvedOn} onChange={setResolvedOn} required max={today} />}
            <Textarea label={t("amendments.note")} value={note} onChange={setNote} rows={2} optional className="md:col-span-2" />
          </div>
        )}
        <MoneyInput label={t("bank.discrepancy.fee")} value={fee} onChange={setFee} optional hint={t("bank.discrepancy.feeHint")} />
        {error && <Callout tone="block">{error}</Callout>}
      </div>
    </PaddedDialog>
  );
}
