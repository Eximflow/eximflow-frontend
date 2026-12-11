"use client";

// SHP-03c Cargo — what is shipped: lines with product, HS code, origin, quantity, packages, weights, volume, value
// (finance only) and marks; totals underneath (weights in kg and volume in m³, converted exactly; value per
// currency). Add and edit open SHP-05; remove asks first. A packed line can't be removed (409) and says where it is.
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, ConfirmDialog, EmptyState, Flag, IconPlus, MoneyText, QuantityText, useToast } from "@/components/ui";
import { DataTable, type TableColumn } from "@/components/patterns";
import { isApiError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { useRemoveLine, useShipmentLines, type ShipmentLine } from "@/lib/api/shipments";
import { cargoTotals, taxRateText } from "@/lib/api/shipments/logic";
import { useShipT } from "../i18n";
import { useShipmentRecord } from "../record/context";
import { Section, SectionState, TabTitle } from "./section";

export function CargoTab() {
  const t = useShipT();
  const router = useRouter();
  const toast = useToast();
  const errorText = useErrorText();
  const ctx = useShipmentRecord();
  const lines = useShipmentLines(ctx.id);
  const remove = useRemoveLine(ctx.id);
  const [removing, setRemoving] = useState<ShipmentLine | null>(null);
  const rows = lines.data ?? ctx.detail.lines;
  const totals = cargoTotals(rows);
  const packed = new Set(ctx.detail.containers.flatMap((c) => (c.contents ?? []).map((x) => x.shipment_line_id)));

  const columns: TableColumn<ShipmentLine>[] = [
    { id: "no", header: t("cargo.col.no"), value: (r) => r.line_no, width: 48, cell: (r) => <span className="mono text-ink-4">{r.line_no}</span>, card: "meta" },
    {
      id: "description",
      header: t("cargo.col.description"),
      value: (r) => r.description,
      width: 240,
      minWidth: 180,
      card: "title",
      cell: (r) => (
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-ink">{r.description}</span>
          {packed.has(r.id) && <span className="text-[11.5px] text-ink-4">{t("cargo.packed")}</span>}
        </span>
      ),
    },
    { id: "hs", header: t("cargo.col.hs"), value: (r) => r.hs_code ?? "", width: 104, cell: (r) => (r.hs_code ? <span className="mono">{r.hs_code}</span> : <span className="text-ink-4">—</span>), card: "subtitle" },
    { id: "origin", header: t("cargo.col.origin"), value: (r) => r.origin_country ?? "", width: 80, hidden: true, cell: (r) => (r.origin_country ? <span className="inline-flex items-center gap-1.5"><Flag country={r.origin_country} size={14} />{r.origin_country}</span> : <span className="text-ink-4">—</span>), card: "hidden" },
    { id: "quantity", header: t("cargo.col.quantity"), align: "end", value: (r) => Number(r.quantity), width: 120, cell: (r) => <QuantityText value={r.quantity} unit={r.quantity_unit} />, card: "badge" },
    { id: "packages", header: t("cargo.col.packages"), align: "end", value: (r) => r.packages_count ?? 0, width: 104, cell: (r) => (r.packages_count ? <span className="tabular-nums">{r.packages_count} {r.package_type?.toLowerCase() ?? ""}</span> : <span className="text-ink-4">—</span>), card: "meta" },
    { id: "net", header: t("cargo.col.net"), align: "end", value: (r) => Number(r.net_weight ?? 0), width: 110, hidden: true, cell: (r) => (r.net_weight ? <QuantityText value={r.net_weight} unit={r.weight_unit ?? "KGM"} /> : <span className="text-ink-4">—</span>), card: "hidden" },
    { id: "gross", header: t("cargo.col.gross"), align: "end", value: (r) => Number(r.gross_weight ?? 0), width: 110, hidden: true, cell: (r) => (r.gross_weight ? <QuantityText value={r.gross_weight} unit={r.weight_unit ?? "KGM"} /> : <span className="text-ink-4">—</span>), card: "meta" },
    { id: "volume", header: t("cargo.col.volume"), align: "end", value: (r) => Number(r.volume ?? 0), width: 100, hidden: true, cell: (r) => (r.volume ? <QuantityText value={r.volume} unit={r.volume_unit ?? "MTQ"} /> : <span className="text-ink-4">—</span>), card: "hidden" },
    { id: "value", header: t("cargo.col.value"), align: "end", value: (r) => Number(r.value_amount ?? 0), width: 132, cell: (r) => (r.value_amount && r.value_currency ? <MoneyText amount={r.value_amount} currency={r.value_currency} hidden={!ctx.canFinance} size="sm" /> : <span className="text-ink-4">—</span>), card: "meta" },
    { id: "taxRate", header: t("cargo.col.taxRate"), align: "end", value: (r) => Number(r.tax_rate_pct ?? -1), width: 96, hidden: true, cell: (r) => <TaxRateCell value={r.tax_rate_pct} notStated={t("cargo.taxRateNotStated")} />, card: "meta" },
    { id: "marks", header: t("cargo.col.marks"), value: (r) => r.marks_and_numbers ?? "", width: 160, hidden: true, cell: (r) => <span className="truncate text-ink-3">{r.marks_and_numbers ?? "—"}</span>, card: "hidden" },
  ];

  // Phone card: the grid's default card plus the tax rate on its meta line (a hidden column never reaches the default card).
  const renderCard = (r: ShipmentLine) => (
    <span className="flex min-w-0 flex-1 flex-col gap-1">
      <span className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 flex-col text-[14px] font-medium text-ink">
          <span className="truncate">{r.description}</span>
          {packed.has(r.id) && <span className="text-[11.5px] font-normal text-ink-4">{t("cargo.packed")}</span>}
        </span>
        <span className="mono shrink-0 text-[13px] text-ink-4">{r.line_no}</span>
      </span>
      {r.hs_code && <span className="mono min-w-0 truncate text-[13px] text-ink-2">{r.hs_code}</span>}
      <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-[12.5px] text-ink-3">
        <QuantityText value={r.quantity} unit={r.quantity_unit} />
        <span className="flex min-w-0 items-center gap-1">
          <span className="text-ink-4">{t("cargo.col.taxRate")}</span>
          <TaxRateCell value={r.tax_rate_pct} notStated={t("cargo.taxRateNotStated")} />
        </span>
      </span>
    </span>
  );

  const doRemove = () => {
    if (!removing) return;
    const line = removing;
    remove.mutate(
      { lineId: line.id },
      {
        onSuccess: () => {
          toast(t("cargo.removed", { no: line.line_no }), { tone: "ok" });
          setRemoving(null);
        },
        onError: (err) => {
          setRemoving(null);
          const packedErr = isApiError(err) && err.status === 409;
          toast(errorText(err), { tone: "block", action: packedErr ? { label: t("cargo.openContainers"), onClick: () => router.push(ctx.href("containers")) } : undefined });
        },
      },
    );
  };

  const add = ctx.canWrite ? (
    <Button size="sm" variant="action" icon={<IconPlus size={13} />} onClick={() => ctx.open({ kind: "line" })}>
      {t("cargo.addLine")}
    </Button>
  ) : undefined;

  return (
    <div className="flex flex-col gap-4" data-screen="SHP-03c">
      <TabTitle screen="SHP-03c">{t("cargo.title")}</TabTitle>
      <Section title={t("cargo.title")} count={rows.length} actions={add} bodyClassName="p-0 md:p-0">
        <SectionState loading={lines.isLoading && !rows.length} error={lines.error} onRetry={() => lines.refetch()} />
        {!lines.isLoading && rows.length === 0 ? (
          <EmptyState drawing="doc" compact title={t("cargo.empty.title")} action={add}>
            {t("cargo.empty.body")}
          </EmptyState>
        ) : (
          rows.length > 0 && (
            <DataTable
              label={t("cargo.title")}
              rows={rows}
              columns={columns}
              getRowId={(r) => r.id}
              sorting="client"
              fill={false}
              footer={false}
              className="[&>[role=table]]:min-h-0"
              persistKey="shipment-cargo-v2"
              renderCard={renderCard}
              onRowOpen={ctx.canWrite ? (r) => ctx.open({ kind: "line", line: r }) : undefined}
              rowActions={
                ctx.canWrite
                  ? (r) => [
                      { id: "edit", label: t("cargo.edit"), onSelect: () => ctx.open({ kind: "line", line: r }) },
                      { id: "remove", label: t("cargo.remove"), tone: "danger", onSelect: () => setRemoving(r), disabled: packed.has(r.id), disabledReason: packed.has(r.id) ? t("cargo.packed") : undefined },
                    ]
                  : undefined
              }
            />
          )
        )}
        {rows.length > 0 && (
          <dl className="m-0 grid grid-cols-2 gap-x-6 gap-y-2 border-t border-line bg-subtle/50 px-4 py-3 text-[13px] sm:grid-cols-3 md:flex md:flex-wrap md:gap-x-8 md:px-5">
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-4">{t("cargo.totals.title")}</dt>
              <dd className="m-0 text-ink">{t("cargo.totals.lines", { count: totals.lines })}</dd>
            </div>
            {totals.quantities.map((q) => (
              <div key={q.unit}>
                <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-4">{t("cargo.col.quantity")}</dt>
                <dd className="m-0">
                  <QuantityText value={q.value} unit={q.unit} className="text-ink" />
                </dd>
              </div>
            ))}
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-4">{t("cargo.totals.packages")}</dt>
              <dd className="m-0 tabular-nums text-ink">{totals.packages}</dd>
            </div>
            {totals.net_kg && (
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-4">{t("cargo.totals.net")}</dt>
                <dd className="m-0">
                  <QuantityText value={totals.net_kg} unit="KGM" className="text-ink" />
                </dd>
              </div>
            )}
            {totals.gross_kg && (
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-4">{t("cargo.totals.gross")}</dt>
                <dd className="m-0">
                  <QuantityText value={totals.gross_kg} unit="KGM" className="text-ink" />
                </dd>
              </div>
            )}
            {totals.cbm && (
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-4">{t("cargo.totals.volume")}</dt>
                <dd className="m-0">
                  <QuantityText value={totals.cbm} unit="MTQ" className="text-ink" />
                </dd>
              </div>
            )}
            {totals.value.map((v) => (
              <div key={v.currency}>
                <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-4">{t("cargo.totals.value")}</dt>
                <dd className="m-0">
                  <MoneyText amount={v.amount} currency={v.currency} hidden={!ctx.canFinance} className="font-semibold" />
                </dd>
              </div>
            ))}
          </dl>
        )}
        {totals.unconverted.length > 0 && <p className="m-0 border-t border-hairline px-4 py-2 text-[12px] text-warn-ink md:px-5">{t("cargo.totals.unconverted", { count: totals.unconverted.length, lines: totals.unconverted.join(", ") })}</p>}
      </Section>
      <ConfirmDialog open={!!removing} onClose={() => setRemoving(null)} onConfirm={doRemove} busy={remove.isPending} tone="danger" title={t("cargo.removeTitle", { no: removing?.line_no ?? "" })} confirmLabel={t("cargo.removeConfirm", { no: removing?.line_no ?? "" })}>
        {t("cargo.removeBody", { description: removing?.description ?? "" })}
      </ConfirmDialog>
    </div>
  );
}

function TaxRateCell({ value, notStated }: { value: string | null | undefined; notStated: string }) {
  const text = taxRateText(value);
  return text ? <span className="tabular-nums">{text}</span> : <span className="text-ink-4">{notStated}</span>;
}
