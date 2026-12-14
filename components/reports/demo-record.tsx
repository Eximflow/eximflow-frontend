"use client";

import { priceHistoryFixtures } from "@/lib/api/products/fixtures";
import { useT } from "@/lib/i18n";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { getApiMode } from "@/lib/api/core/config";
import { reportHref } from "@/lib/api/reports/catalogue";
import { uid } from "@/lib/api/reports/fixtures";
import { useReportPreview } from "@/lib/api/reports/hooks";
import { cellLabel } from "@/lib/api/reports/logic";
import { RecordPageSkeleton } from "@/components/patterns";
import { ReportCell } from "./cells";
import { useReportLabels, useReportsT, useReportWorkspace } from "./context";

// Report-only fixtures have stable, namespaced IDs. Resolve them from the same
// permission-filtered dataset after a reload, never from an unrelated demo record.
const namespaces = {
  "order-book": "sor", "export-register": "inv", incentives: "inc",
  "shipment-register": "shp", lc: "lco", licences: "lic",
} as const;
type Key = keyof typeof namespaces;

export function DemoRecord({ report, id, children }: { report: Key; id: string; children: ReactNode }) {
  if (getApiMode() !== "mock" || !id.startsWith(uid(namespaces[report], 0).slice(0, -12))) return children;
  return <Snapshot key={id} report={report} id={id} />;
}

export function DemoClaim({ children }: { children: ReactNode }) {
  const params = useSearchParams();
  return <DemoRecord report="incentives" id={params.get("id") ?? ""}>{children}</DemoRecord>;
}

function Snapshot({ report, id }: { report: Key; id: string }) {
  const { tl } = useReportsT();
  const workspace = useReportWorkspace();
  const labels = useReportLabels(report, workspace.homePack);
  const query = useReportPreview(report, { limit: 100 }, { enabled: workspace.ready });
  if (query.isPending) return <RecordPageSkeleton />;
  const data = query.data;
  const rows = data?.rows.filter((r) => r.id.split(":")[0] === id) ?? [];
  const ref = data?.columns.find((c) => c.type === "ref");
  return (
    <section className="mx-auto w-full max-w-3xl space-y-4 p-5">
      <Link className="text-action" href={reportHref(report)}>{labels.title(report)}</Link>
      <h1 className="text-xl font-semibold">{ref && rows[0] ? cellLabel(rows[0].cells[ref.key]) : labels.title(report)}</h1>
      {query.isError ? <p role="alert">{tl("viewer.notAvailable.forbidden")}</p> : !rows.length && <p>{tl("viewer.empty.nothing")}</p>}
      {data && rows.map((row) => (
        <dl key={row.id} className="divide-y divide-hairline rounded-lg border border-hairline px-4">
          {data.columns.map((col) => (
            <div key={col.key} className="grid gap-1 py-2 sm:grid-cols-2">
              <dt className="text-ink-4">{labels.column(col)}</dt>
              <dd className="m-0 min-w-0">
                <ReportCell col={col} value={row.cells[col.key]} row={row} reportKey={report} labels={labels} today={data.as_of} now={Date.parse(data.generated_at)} />
              </dd>
            </div>
          ))}
        </dl>
      ))}
    </section>
  );
}

/** Historical transactions in the product demo are read-only, outside the editable sales seed. */
export function DemoPrice({ kind, id, children }: { kind: "quotation" | "sales_order"; id: string; children: ReactNode }) {
  const t = useT("products");
  if (getApiMode() !== "mock") return children;
  const row = priceHistoryFixtures().find((entry) => entry.kind === kind && entry.document_id === id);
  if (!row) return children;
  return (
    <section className="mx-auto w-full max-w-3xl space-y-3 p-5">
      <h1 className="text-xl font-semibold">{t(`prices.kinds.${kind}`)} · {row.ref}</h1>
      <p>{t("prices.buyer")} · {row.buyer_name}</p>
      <p>{t("prices.quantity")} · {row.quantity} {row.unit}</p>
      <p>{t("prices.unitPrice")} · {row.unit_price} {row.currency}</p>
      <p>{t("prices.incoterm")} · {row.incoterm} {row.incoterm_place}</p>
      <p>{t("prices.status")} · {row.status_label}</p>
    </section>
  );
}
