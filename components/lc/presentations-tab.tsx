"use client";

// LC-03f Presentations: the bank submissions under this LC, a new presentation, and "Check before presenting"
// (UCP 600 dates and amount, every 46A document with enough originals, open soft clauses, scrutiny incomplete).
import Link from "next/link";
import { useMemo, useState } from "react";
import { useT } from "@/lib/i18n";
import { useAiFeature } from "@/lib/api/me";
import { Button, ButtonLink, Callout, DateInput, MoneyInput, NumberInput } from "@/components/ui";
import { AiLabel } from "@/components/ai";
import { IconPlus } from "@/components/ui/icons";
import { DateText, ErrorPanel, MoneyText, StatusText } from "@/components/patterns";
import { isEnded, presentationCheck, useLcScrutiny, useLcUtilisation, type LetterOfCredit, type PresentationIssue } from "@/lib/api/lc";
import { submissionRow, useBankSubmissions } from "@/lib/api/bank-submissions";
import { useShipmentDocuments, useShipmentInfo } from "@/lib/api/customs/lookup";
import { DayCount, Panel, useToday } from "@/components/customs/shared";
import { formatDate } from "@/lib/format";
import { BILL_TONE, isDocType } from "./labels";
import { PresentationsReceived } from "./presentations-received";

export function PresentationsTab({ lc, readOnly }: { lc: LetterOfCredit; readOnly: boolean }) {
  // An import LC (we are the applicant) has the supplier's presentations our bank notifies us of, not our own bills.
  if (lc.role === "applicant") return <PresentationsReceived lc={lc} readOnly={readOnly} />;
  return <BeneficiaryPresentations lc={lc} readOnly={readOnly} />;
}

function BeneficiaryPresentations({ lc, readOnly }: { lc: LetterOfCredit; readOnly: boolean }) {
  const t = useT("lc");
  const today = useToday();
  const bills = useBankSubmissions({ lc_id: lc.id });
  const rows = bills.items.map((b) => submissionRow(b, today));
  const eligible = lc.status === "accepted" || lc.status === "utilized";
  return (
    <div className="flex flex-col gap-5">
      <Panel
        title={t("presentations.title")}
        bodyClassName="px-0 py-0 md:px-0"
        actions={
          !readOnly && eligible ? (
            <ButtonLink size="sm" variant="secondary" href={`/bank-submissions?new=1&lc=${lc.id}`} icon={<IconPlus size={14} />}>
              {t("presentations.new")}
            </ButtonLink>
          ) : undefined
        }
      >
        {bills.query.isLoading ? (
          <div className="skeleton m-4 h-24 rounded-card" />
        ) : bills.query.isError ? (
          <ErrorPanel compact error={bills.query.error} onRetry={() => void bills.query.refetch()} />
        ) : rows.length === 0 ? (
          <p className="m-0 px-4 py-5 text-[13px] text-ink-4 md:px-5">{t("presentations.none")}</p>
        ) : (
          <ul className="m-0 flex list-none flex-col divide-y divide-hairline p-0">
            {rows.map((r) => (
              <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3 md:grid-cols-[160px_minmax(0,1fr)_160px_150px] md:px-5">
                <Link href={`/bank-submissions/${r.id}`} className="hit-y mono text-[13px] font-medium text-action hover:underline">
                  {r.ref}
                </Link>
                <span className="text-[12.5px] text-ink-3 max-md:order-3">
                  {r.shipments.join(", ")} · {r.submittedOn ? <DateText value={r.submittedOn} /> : t("presentations.notLodged")}
                  {r.openDiscrepancies > 0 && <span className="ms-2 text-block-ink">{t("bank.discrepancy.openCount", { count: r.openDiscrepancies })}</span>}
                </span>
                <MoneyText value={r.amount} className="text-end max-md:order-4" />
                <span className="flex flex-col items-end gap-0.5 max-md:order-2">
                  <StatusText tone={BILL_TONE[r.status]}>{t(`bank.status.${r.status}`)}</StatusText>
                  {r.maturity && <DayCount days={r.maturity.days} tone={r.maturity.tone} />}
                </span>
              </li>
            ))}
          </ul>
        )}
        {!readOnly && !eligible && !isEnded(lc.status) && (
          <p className="m-0 px-4 pb-4 text-[13px] text-ink-3 md:px-5">{t("presentations.acceptFirst")}</p>
        )}
      </Panel>
      {!isEnded(lc.status) && <PresentationCheck lc={lc} priorDrawings={rows.filter((r) => r.status !== "draft" && r.status !== "cancelled" && r.status !== "refused").length} />}
    </div>
  );
}

function PresentationCheck({ lc, priorDrawings }: { lc: LetterOfCredit; priorDrawings: number }) {
  const t = useT("lc");
  const today = useToday();
  const ai = useAiFeature("document_check");
  const util = useLcUtilisation(lc.id);
  const scrutiny = useLcScrutiny(lc.id);
  const shipmentLinks = (lc.links ?? []).filter((l) => l.subject_type === "shipment");
  const firstShipment = useShipmentInfo(shipmentLinks[0]?.subject_id);
  const docs = useShipmentDocuments(shipmentLinks.map((l) => l.subject_id));
  const [shipped, setShipped] = useState<string | null>(null);
  const [presentOn, setPresentOn] = useState<string | null>(today);
  const [amount, setAmount] = useState<{ amount: string; currency: string } | null>(null);
  const [originals, setOriginals] = useState<Record<string, string>>({});
  const [ran, setRan] = useState<PresentationIssue[] | null>(null);

  const bill = amount ?? { amount: util.data?.balance ?? lc.amount, currency: lc.currency };
  const shippedOn = shipped ?? firstShipment.data?.shippedOn ?? null;
  const required = lc.documents ?? [];
  const held = useMemo(() => {
    const byType = new Map<string, number>();
    for (const d of docs.data ?? []) byType.set(d.documentTypeCode, (byType.get(d.documentTypeCode) ?? 0) + (d.documentTypeCode === "BL" ? 3 : 1));
    return byType;
  }, [docs.data]);

  const run = () => {
    if (!util.data || !presentOn) return;
    const documents = required
      .map((r) => ({ document_type_code: r.document_type_code, originals: originals[r.document_type_code] !== undefined ? Number(originals[r.document_type_code] || 0) : (held.get(r.document_type_code) ?? 0) }))
      .filter((d) => d.originals > 0);
    const openSoft = (scrutiny.data?.items ?? []).filter((i) => i.flags.includes("soft_clause") && (i.decision === null || i.stale)).length;
    setRan(
      presentationCheck({
        lc,
        utilisation: { balance: util.data.balance, minimumFull: util.data.minimum_full_drawing },
        bill,
        shippedOn,
        presentOn,
        documents,
        scrutiny: scrutiny.data ? { pending: scrutiny.data.summary.pending, openSoftClauses: openSoft } : undefined,
        priorDrawings,
      }),
    );
  };

  const issueText = (i: PresentationIssue) => {
    const p = { ...i.params } as Record<string, string | number>;
    if (typeof p.document_type_code === "string" && isDocType(p.document_type_code)) p.document_type_code = t(`docType.${p.document_type_code}`);
    for (const k of ["latest", "expiry", "deadline"]) if (typeof p[k] === "string") p[k] = formatDate(String(p[k]));
    return t(`presentation.issues.${i.code}`, p as never);
  };

  return (
    <Panel title={t("presentation.title")} description={t("presentation.help")} id="lc-check">
      <div className="flex flex-col gap-4">
        <div className="grid gap-4 md:grid-cols-3">
          <DateInput label={t("presentation.shippedOn")} value={shippedOn} onChange={setShipped} hint={shipmentLinks.length ? t("presentation.fromShipment") : undefined} />
          <DateInput label={t("presentation.presentOn")} value={presentOn} onChange={setPresentOn} />
          <MoneyInput label={t("presentation.amount")} value={bill} onChange={setAmount} currencyLocked />
        </div>
        {required.length > 0 && (
          <fieldset className="m-0 border-0 p-0">
            <legend className="mb-2 p-0 text-[12.5px] font-medium text-ink-2">{t("presentation.originalsInSet")}</legend>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {required.map((r) => (
                <NumberInput
                  key={r.position}
                  label={`${isDocType(r.document_type_code) ? t(`docType.${r.document_type_code}`) : r.document_type_code}${r.originals ? ` · ${t("presentation.needs", { n: r.originals })}` : ""}`}
                  value={originals[r.document_type_code] ?? String(held.get(r.document_type_code) ?? 0)}
                  onChange={(v) => setOriginals((o) => ({ ...o, [r.document_type_code]: v }))}
                  min="0"
                  max="20"
                  steppers
                />
              ))}
            </div>
          </fieldset>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          {ai.enabled && shipmentLinks[0]?.ref ? (
            <Link href={`/shipments/${shipmentLinks[0].ref}/documents`} className="hit-y inline-flex items-center gap-2 text-[12.5px] text-action hover:underline">
              <AiLabel size="xs">{t("presentation.aiCheck")}</AiLabel>
            </Link>
          ) : (
            <span />
          )}
          <Button variant="primary" onClick={run} disabled={!util.data || !presentOn}>
            {t("presentation.run")}
          </Button>
        </div>
        {ran &&
          (ran.length === 0 ? (
            <Callout tone="ok">{t("presentation.clean")}</Callout>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-live="polite">
              {ran.map((i, k) => (
                <li key={`${i.code}-${k}`}>
                  <Callout tone={i.severity}>{issueText(i)}</Callout>
                </li>
              ))}
            </ul>
          ))}
      </div>
    </Panel>
  );
}
