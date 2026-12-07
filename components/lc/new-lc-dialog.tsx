"use client";

// LC-02 New letter of credit: paste the MT700 to pre-fill (live preview of terms, documents, conditions and
// buyer-controlled clauses), or enter the terms by hand; optionally link an order or shipment. AI twin: read an LC
// PDF into the paste box (document_reading); nothing saves itself.
import { useMemo, useState } from "react";
import { ApiError } from "@/lib/api/core/errors";
import { useT, type T } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { useAiFeature } from "@/lib/api/me";
import { cn } from "@/lib/cn";
import { Button, Callout, Combobox, FileDrop, Pill, Segmented, Tag, useToast } from "@/components/ui";
import { AiLabel } from "@/components/ai";
import { RecordForm, formatDecimal, useForm, type FieldSpec } from "@/components/patterns";
import { termIssues, tryParseMt700, useCreateLetterOfCredit, type LCCreateInput, type LetterOfCredit, type ParsedLC } from "@/lib/api/lc";
import { readSwiftDocument } from "@/lib/api/lc/read";
import { useSalesOrderSearch, type ShipmentOption } from "@/lib/api/customs/lookup";
import { ShipmentPicker } from "@/components/customs/shipment-picker";
import { PaddedDialog, errorCode } from "@/components/customs/shared";
import { isDocType } from "./labels";

type Mode = "paste" | "manual";

export function NewLcDialog({ open, onClose, onCreated, shipment: initialShipment }: { open: boolean; onClose: () => void; onCreated: (lc: LetterOfCredit) => void; shipment?: ShipmentOption | null }) {
  const t = useT("lc");
  const errorText = useErrorText();
  const toast = useToast();
  const ai = useAiFeature("document_reading");
  const create = useCreateLetterOfCredit();
  const [mode, setMode] = useState<Mode>("paste");
  const [text, setText] = useState("");
  const [reading, setReading] = useState<{ busy: boolean; confidence?: number; error?: string }>({ busy: false });
  const [shipment, setShipment] = useState<ShipmentOption | null>(initialShipment ?? null);
  const [orderId, setOrderId] = useState("");
  const [orderQ, setOrderQ] = useState("");
  const orders = useSalesOrderSearch(orderQ, open);
  const [error, setError] = useState<string | null>(null);
  const parsed = useMemo(() => (text.trim() ? tryParseMt700(text) : null), [text]);

  const tr = (k: string) => t(`terms.fields.${k as "lc_number"}`);
  const fields = useMemo<FieldSpec[]>(
    () => [
      { name: "lc_number", label: tr("lc_number"), type: "text", required: true, section: t("terms.groups.dates"), autoComplete: "off" },
      { name: "issue_date", label: tr("issue_date"), type: "date", section: t("terms.groups.dates") },
      { name: "expiry_date", label: tr("expiry_date"), type: "date", required: true, section: t("terms.groups.dates") },
      { name: "expiry_place", label: tr("expiry_place"), type: "text", section: t("terms.groups.dates") },
      { name: "latest_shipment_date", label: tr("latest_shipment_date"), type: "date", section: t("terms.groups.dates") },
      { name: "presentation_days", label: tr("presentation_days"), type: "number", min: "1", max: "999", unit: t("terms.days"), section: t("terms.groups.dates") },
      { name: "amount", label: tr("amount"), type: "money", required: true, currencyField: "currency", currencies: ["USD", "EUR", "GBP", "AED", "JPY", "CNY", "AUD", "SGD", "INR", "KRW", "BRL", "VND", "ZAR"], section: t("terms.groups.amount") },
      { name: "tolerance_plus_pct", label: tr("tolerance_plus_pct"), type: "decimal", scale: 2, unit: "%", section: t("terms.groups.amount") },
      { name: "tolerance_minus_pct", label: tr("tolerance_minus_pct"), type: "decimal", scale: 2, unit: "%", section: t("terms.groups.amount") },
      { name: "applicant", label: tr("applicant"), type: "textarea", section: t("terms.groups.parties") },
      { name: "issuing_bank", label: tr("issuing_bank"), type: "textarea", section: t("terms.groups.parties") },
      { name: "partial_shipments", label: tr("partial_shipments"), type: "select", options: TERMS(t), section: t("terms.groups.shipment") },
      { name: "transhipment", label: tr("transhipment"), type: "select", options: TERMS(t), section: t("terms.groups.shipment") },
      { name: "port_of_loading", label: tr("port_of_loading"), type: "text", section: t("terms.groups.shipment") },
      { name: "port_of_discharge", label: tr("port_of_discharge"), type: "text", section: t("terms.groups.shipment") },
      { name: "goods_description", label: tr("goods_description"), type: "textarea", span: 2, section: t("terms.groups.goods") },
      { name: "documents_required_text", label: tr("documents_required_text"), type: "textarea", span: 2, section: t("terms.groups.documents"), help: t("create.clauseHint") },
      { name: "additional_conditions_text", label: tr("additional_conditions_text"), type: "textarea", span: 2, section: t("terms.groups.conditions"), help: t("create.clauseHint") },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t],
  );
  const form = useForm(fields, { currency: "USD", presentation_days: "21", tolerance_plus_pct: "0", tolerance_minus_pct: "0" });

  const links = () => ({ sales_order_id: orderId || null, shipment_id: shipment?.id ?? null });

  const save = async () => {
    setError(null);
    let body: LCCreateInput;
    if (mode === "paste") {
      if (!parsed) return setError(t("create.pasteFirst"));
      if (!parsed.ok) return setError(t("create.unreadable", { reason: parsed.reason }));
      body = { mt700: text, role: "beneficiary", ...links() } as LCCreateInput;
    } else {
      if (!form.validateAll()) return;
      const v = form.values;
      const terms: Record<string, unknown> = {};
      for (const f of fields) {
        const raw = v[f.name];
        if (raw === undefined || raw === null || raw === "") continue;
        terms[f.name] = f.name === "presentation_days" ? Number(raw) : raw;
      }
      terms.currency = v.currency;
      const issues = termIssues(terms);
      if (issues.length) {
        setError(issues.map((i) => `${tr(i.field)}: ${t(`terms.issues.${i.code}`)}`).join(" · "));
        return;
      }
      body = { ...(terms as Partial<LCCreateInput>), role: "beneficiary", ...links() } as LCCreateInput;
    }
    try {
      const lc = await create.mutateAsync(body);
      toast(t("create.created", { number: lc.lc_number ?? t("shared.notStated") }), { tone: "ok" });
      setText("");
      form.reset();
      onCreated(lc);
    } catch (err) {
      const code = errorCode(err);
      if (err instanceof ApiError && err.status === 409 && !code) setError(t("create.numberTaken"));
      else if (code === "mt700_unreadable") setError(errorText(err));
      else setError(errorText(err));
    }
  };

  const readPdf = async (file: File) => {
    setReading({ busy: true });
    try {
      const r = await readSwiftDocument(file, "mt700");
      setText(r.text);
      setMode("paste");
      setReading({ busy: false, confidence: r.confidence });
    } catch (err) {
      setReading({ busy: false, error: errorText(err) });
    }
  };

  const orderOptions = (orders.data ?? []).map((o) => ({ value: o.id, label: o.ref, hint: o.customer ?? undefined }));

  return (
    <PaddedDialog
      open={open}
      onClose={onClose}
      size="xl"
      title={t("create.title")}
      description={t("create.description")}
      dismissible={!create.isPending}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={create.isPending}>
            {t("shared.cancel")}
          </Button>
          <Button variant="primary" onClick={() => void save()} loading={create.isPending} disabled={mode === "paste" && !parsed?.ok}>
            {t("create.save")}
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
        <Segmented<Mode> label={t("create.how")} value={mode} onChange={setMode} items={[{ key: "paste", label: t("create.paste") }, { key: "manual", label: t("create.manual") }]} />
        {mode === "paste" ? (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div className="flex min-w-0 flex-col gap-3">
              <label htmlFor="mt700-text" className="text-[13px] font-medium text-ink-2">
                {t("create.pasteLabel")}
              </label>
              <textarea
                id="mt700-text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                spellCheck={false}
                dir="ltr"
                placeholder={t("create.pastePlaceholder")}
                aria-describedby="mt700-hint"
                className="mono min-h-[300px] w-full resize-y rounded-control border border-control bg-panel px-3 py-2.5 text-[12.5px] leading-[1.55] text-ink outline-none focus:border-action focus:shadow-[0_0_0_3px_var(--color-action-tint)] lg:min-h-[420px]"
              />
              <p id="mt700-hint" className="m-0 text-[12.5px] text-ink-4">
                {t("create.pasteHint")}
              </p>
              {ai.enabled && (
                <div className="flex flex-col gap-2 rounded-card border border-dashed border-line p-3">
                  <AiLabel>{t("create.readPdf")}</AiLabel>
                  <FileDrop compact multiple={false} accept=".pdf,image/*" onFiles={(f) => f[0] && void readPdf(f[0])} disabled={reading.busy} title={reading.busy ? t("create.reading") : t("create.dropPdf")} hint={t("create.dropPdfHint")} />
                  {reading.confidence !== undefined && <p className="m-0 text-[12px] text-ink-3">{t("create.readDone", { pct: Math.round(reading.confidence * 100) })}</p>}
                  {reading.error && <p className="m-0 text-[12px] text-block-ink">{reading.error}</p>}
                </div>
              )}
            </div>
            <Mt700Preview parsed={parsed} />
          </div>
        ) : (
          <RecordForm fields={fields} form={form} disabled={create.isPending} />
        )}
        <fieldset className="m-0 grid gap-4 border-0 border-t border-hairline p-0 pt-4 md:grid-cols-2">
          <legend className="mb-3 p-0 pt-4 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-ink-4">{t("create.link")}</legend>
          <Combobox label={t("links.salesOrder")} value={orderId} options={orderOptions} serverFiltered onQueryChange={setOrderQ} onChange={setOrderId} clearable optional loading={orders.isFetching} />
          <ShipmentPicker label={t("links.shipment")} value={shipment} onChange={setShipment} direction="export" />
        </fieldset>
        {error && <Callout tone="block">{error}</Callout>}
      </div>
    </PaddedDialog>
  );
}

const TERMS = (t: T<"lc">) => [
  { value: "allowed", label: t("terms.shipmentTerm.allowed") },
  { value: "not_allowed", label: t("terms.shipmentTerm.not_allowed") },
  { value: "conditional", label: t("terms.shipmentTerm.conditional") },
];

/** What the MT700 says, as it will be saved: the key terms, the 46A documents and 47A conditions, risky clauses. */
export function Mt700Preview({ parsed }: { parsed: ReturnType<typeof tryParseMt700> | null }) {
  const t = useT("lc");
  if (!parsed) {
    return (
      <div className="flex min-h-[200px] flex-col items-center justify-center gap-1 rounded-card border border-dashed border-line bg-subtle px-6 text-center">
        <p className="m-0 text-[13.5px] font-medium text-ink-2">{t("create.preview")}</p>
        <p className="m-0 max-w-[36ch] text-[12.5px] text-ink-4">{t("create.previewEmpty")}</p>
      </div>
    );
  }
  if (!parsed.ok) return <Callout tone="block">{t("create.unreadable", { reason: parsed.reason })}</Callout>;
  return <PreviewBody lc={parsed.value} />;
}

function PreviewBody({ lc }: { lc: ParsedLC }) {
  const t = useT("lc");
  const risky = lc.documents.filter((d) => d.is_risky).length + lc.conditions.filter((c) => c.is_risky).length;
  const term = (v: ParsedLC["partial_shipments"]) => (v ? t(`terms.shipmentTerm.${v}`) : t("shared.notStated"));
  return (
    <section aria-label={t("create.preview")} className="flex min-w-0 flex-col gap-4 rounded-card border border-hairline bg-subtle p-4" aria-live="polite">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="mono text-[15px] font-semibold text-ink">{lc.lc_number}</span>
        <span className="mono text-[15px] font-semibold text-ink">
          {formatDecimal(lc.amount, { scale: 2 })} <span className="text-[12px] text-ink-4">{lc.currency}</span>
        </span>
      </header>
      <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-2.5 text-[12.5px]">
        <PreviewItem label={t("terms.fields.expiry_date")} value={`${lc.expiry_date}${lc.expiry_place ? ` · ${lc.expiry_place}` : ""}`} />
        <PreviewItem label={t("terms.fields.latest_shipment_date")} value={lc.latest_shipment_date ?? t("shared.notStated")} />
        <PreviewItem label={t("create.tolerance")} value={`+${lc.tolerance_plus_pct}% / −${lc.tolerance_minus_pct}%`} />
        <PreviewItem label={t("terms.fields.presentation_days")} value={t("create.days", { n: lc.presentation_days })} />
        <PreviewItem label={t("terms.fields.partial_shipments")} value={term(lc.partial_shipments)} />
        <PreviewItem label={t("terms.fields.transhipment")} value={term(lc.transhipment)} />
        <PreviewItem label={t("terms.fields.applicant")} value={lc.applicant?.split("\n")[0] ?? t("shared.notStated")} wide />
      </dl>
      {risky > 0 && <Callout tone="warn">{t("create.riskyFound", { count: risky })}</Callout>}
      <div className="flex flex-col gap-2">
        <h3 className="m-0 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-ink-4">{t("create.documents", { count: lc.documents.length })}</h3>
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {lc.documents.map((d) => (
            <li key={d.position} className={cn("flex flex-wrap items-center gap-1.5 rounded-control border px-2.5 py-1.5 text-[12.5px]", d.is_risky ? "border-warn-line bg-warn-tint" : "border-hairline bg-panel")}>
              <span className="mono text-ink-4">{d.position}</span>
              <span className="font-medium text-ink">{isDocType(d.document_type_code) ? t(`docType.${d.document_type_code}`) : d.document_type_code}</span>
              {d.originals !== null && <Tag>{t("documents.originals", { n: d.originals })}</Tag>}
              {d.copies !== null && <Tag>{t("documents.copies", { n: d.copies })}</Tag>}
              {d.full_set && <Tag>{t("documents.fullSet")}</Tag>}
              {d.is_risky && <Pill tone="warn">{t("documents.softClause")}</Pill>}
            </li>
          ))}
        </ul>
      </div>
      {lc.conditions.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="m-0 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-ink-4">{t("create.conditions", { count: lc.conditions.length })}</h3>
          <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
            {lc.conditions.map((c) => (
              <li key={c.position}>
                <Pill tone={c.is_risky ? "warn" : "neutral"}>{t(`conditionKind.${c.kind}`)}</Pill>
              </li>
            ))}
          </ul>
        </div>
      )}
      {lc.warnings.length > 0 && (
        <Callout tone="warn" title={t("create.warnings")}>
          <ul className="m-0 list-none p-0">
            {lc.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </Callout>
      )}
    </section>
  );
}

function PreviewItem({ label, value, wide }: { label: string; value: string; wide?: boolean }) {
  return (
    <div className={cn("flex min-w-0 flex-col", wide && "col-span-2")}>
      <dt className="text-ink-4">{label}</dt>
      <dd className="m-0 truncate text-ink">{value}</dd>
    </div>
  );
}
