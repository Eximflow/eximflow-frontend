"use client";

// §5.7 Document surfaces — reference implementation: a generated proforma invoice and a received commercial invoice.
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { formatDecimal, sumDecimals } from "../decimal";
import { GeneratedDocumentSurface } from "../documents/generated";
import { ReceivedDocumentReview } from "../documents/received";
import { mockDoc, mockPreview, type GenerateRequest } from "../documents/data";
import { RecordForm, useForm, type FieldSpec, type FormValues } from "../form/form";
import { usePatternsT } from "../i18n";

const DOC_ID = "doc_demo_pi_0142";
const REQUEST: GenerateRequest = { type: "PI", sales_order_id: "so_demo_0142", ai_assist: false };

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Print-like HTML for the demo preview (the real one comes from the API's templates). */
function renderProforma(v: FormValues, version: number, locked: boolean): string {
  const lines = [
    ["Polyvinyl alcohol 17-88, granules", "390530", "18.400 MT", "1,450.00", "26,680.00"],
    ["Titanium dioxide rutile R-902", "320611", "4.000 MT", "2,875.50", "11,214.45"],
  ];
  const total = sumDecimals(["26680.00", "11214.45", String(v.freight || "0")], 2);
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  body{font:13px/1.5 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#1f2a3a;margin:0;padding:56px 60px}
  h1{font-size:22px;letter-spacing:.04em;margin:0 0 4px} .muted{color:#71717a} table{width:100%;border-collapse:collapse;margin-top:28px}
  th{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:#71717a;text-align:left;border-bottom:1px solid #e8e8e3;padding:8px 6px}
  td{border-bottom:1px solid #f0f0ec;padding:9px 6px} .r{text-align:right;font-variant-numeric:tabular-nums}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-top:28px} .k{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:#71717a}
  .tot{margin-left:auto;width:280px;margin-top:18px} .tot div{display:flex;justify-content:space-between;padding:4px 0} .big{font-size:16px;font-weight:600;border-top:1px solid #1f2a3a;margin-top:6px;padding-top:8px!important}
  .stamp{position:absolute;top:56px;right:60px;border:2px solid ${locked ? "#15803d" : "#b45309"};color:${locked ? "#15803d" : "#b45309"};padding:4px 10px;border-radius:6px;font-weight:600;letter-spacing:.08em;font-size:12px}
  </style></head><body>
  <div class="stamp">${locked ? "FINAL" : "DRAFT"} · v${version}</div>
  <h1>PROFORMA INVOICE</h1><div class="muted">PI-26-0142 · ${esc(v.doc_date)}</div>
  <div class="grid"><div><div class="k">Seller</div><b>Demo Exports Pvt Ltd</b><br>Plot 14, MIDC, Navi Mumbai, India</div>
  <div><div class="k">Buyer</div><b>${esc(v.buyer)}</b><br>${esc(v.buyer_address)}</div></div>
  <div class="grid"><div><div class="k">Terms</div>${esc(v.incoterm)} · ${esc(v.payment_terms)}</div><div><div class="k">Validity</div>${esc(v.valid_days)} days</div></div>
  <table><thead><tr><th>Description</th><th>HS</th><th class="r">Quantity</th><th class="r">Unit price</th><th class="r">Amount (USD)</th></tr></thead><tbody>
  ${lines.map((l) => `<tr><td>${l[0]}</td><td>${l[1]}</td><td class="r">${l[2]}</td><td class="r">${l[3]}</td><td class="r">${l[4]}</td></tr>`).join("")}
  </tbody></table>
  <div class="tot"><div><span class="muted">Freight</span><span class="r">${formatDecimal(String(v.freight || "0"), { scale: 2 })}</span></div>
  <div class="big"><span>Total USD</span><span class="r">${formatDecimal(total, { scale: 2 })}</span></div></div>
  ${v.notes ? `<p style="margin-top:28px" class="muted">${esc(v.notes)}</p>` : ""}
  </body></html>`;
}

const INITIAL: FormValues = {
  buyer: "Demo Chemie GmbH",
  buyer_address: "Am Sandtorkai 7, 20457 Hamburg, Germany",
  doc_date: "2026-12-02",
  incoterm: "CIF Hamburg",
  payment_terms: "45 days after B/L",
  valid_days: "30",
  freight: "1850.00",
  freight_currency: "USD",
  notes: "",
};

function GeneratedDemo() {
  const t = usePatternsT();
  const client = useQueryClient();
  const fields: FieldSpec[] = [
    { name: "buyer", label: t("docDemo.buyer"), type: "text", required: true, section: t("docDemo.parties") },
    { name: "buyer_address", label: t("docDemo.address"), type: "textarea", span: 2, section: t("docDemo.parties") },
    { name: "doc_date", label: t("docDemo.date"), type: "date", required: true, section: t("docDemo.terms") },
    { name: "valid_days", label: t("docDemo.validity"), type: "number", unit: t("docDemo.days"), section: t("docDemo.terms") },
    { name: "incoterm", label: t("docDemo.incoterm"), type: "text", section: t("docDemo.terms") },
    { name: "payment_terms", label: t("docDemo.paymentTerms"), type: "text", section: t("docDemo.terms") },
    { name: "freight", label: t("docDemo.freight"), type: "money", currencies: ["USD"], section: t("docDemo.terms") },
    { name: "notes", label: t("docDemo.notes"), type: "textarea", span: 2, section: t("docDemo.terms") },
  ];
  const form = useForm(fields, INITIAL);
  const [doc, setDoc] = useState(() => {
    const d = mockDoc(DOC_ID);
    const cur = d.versions.find((v) => v.is_current)!;
    return { version: cur.version, locked: d.locked, lockedAt: cur.locked_at };
  });
  const refresh = () => {
    const d = mockDoc(DOC_ID);
    const cur = d.versions.find((v) => v.is_current)!;
    setDoc({ version: cur.version, locked: d.locked, lockedAt: cur.locked_at });
    void client.invalidateQueries({ queryKey: ["documents"] });
  };
  // The demo's "API": the preview renders the form's current values.
  useEffect(() => {
    mockPreview.render = () => renderProforma(form.values, doc.version, doc.locked);
  }, [form.values, doc]);
  return (
    <GeneratedDocumentSurface
      title={t("docDemo.piTitle")}
      documentId={DOC_ID}
      docNumber="PI-26-0142"
      version={doc.version}
      locked={doc.locked}
      lockedAt={doc.lockedAt}
      request={REQUEST}
      previewKey={JSON.stringify([form.values, doc])}
      onFinalized={refresh}
      onRevised={refresh}
      form={(locked) => <RecordForm fields={fields} form={form} disabled={locked} />}
    />
  );
}

export function DocumentsDemo() {
  const t = usePatternsT();
  const [tab, setTab] = useState<"generated" | "received">("generated");
  return (
    <div className="flex flex-col gap-5 px-4 py-5 md:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="m-0 text-[20px] font-semibold">{t("docDemo.title")}</h1>
          <p className="m-0 max-w-2xl text-[13.5px] text-ink-3">{t("docDemo.intro")}</p>
        </div>
        <div role="tablist" aria-label={t("docDemo.title")} className="flex rounded-control bg-canvas p-[3px]">
          {(["generated", "received"] as const).map((k) => (
            <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)} className={cn("h-8 rounded-md px-3 text-[13px] touch:h-11", tab === k ? "bg-panel font-medium text-ink shadow-tab" : "text-ink-3")}>
              {t(`docDemo.${k}`)}
            </button>
          ))}
        </div>
      </div>
      {tab === "generated" ? <GeneratedDemo /> : <ReceivedDocumentReview documentId="doc_demo_ci_4471" title={t("docDemo.ciTitle")} />}
    </div>
  );
}
