"use client";

import { supportsServiceRead } from "@/lib/api/core/service-availability";

// POR-02 Partner portal: shipments (CHA, forwarder) · POR-05 Buyer portal · POR-06 Supplier portal
import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { cn } from "@/lib/cn";
import { EmptyState, Flag, MoneyText, PhasePill, Select, Skeleton, TextInput } from "@/components/ui";
import { IconChevronRight, IconSearch } from "@/components/ui/icons";
import { ErrorPanel, StatusText } from "@/components/patterns";
import { useT } from "@/lib/i18n";
import { formatDate, formatDateTime } from "@/lib/format";
import { usePortalInvoices, usePortalOrders, usePortalPurchaseOrders, usePortalShipment, usePortalShipments, type PortalInvoice, type PortalSession, type PortalShipment } from "@/lib/api/portals";
import { invoiceState, invoiceTone, poTone } from "@/lib/api/portals/logic";
import { sumByCurrency } from "@/lib/api/risk/decimal";
import { DocumentRows, Panel, useMilestoneLabel } from "./kit";
import { PortalFrame, tabsFor, type PortalTab } from "./portal-frame";

const dateShort = (d: string) => formatDate(d, { day: "numeric", month: "short", year: "numeric" });
const PHASES: PortalShipment["phase"][] = ["planning", "pre_shipment", "in_transit", "post_shipment", "closed"];

function Loading() {
  return (
    <div className="flex flex-col gap-3" aria-busy="true">
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-24" rounded="card" />
      ))}
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-card border border-hairline bg-panel">
      <EmptyState title={String(children)} drawing="ship" compact />
    </div>
  );
}

/** POR-02 / POR-05 shipments: cards up to 1024 px, a table above. */
function ShipmentsTab({ session }: { session: PortalSession }) {
  const t = useT("portals");
  const label = useMilestoneLabel();
  const [q, setQ] = useState("");
  const [phase, setPhase] = useState("");
  const list = usePortalShipments({ q: q || undefined, phase: (phase || undefined) as PortalShipment["phase"] | undefined });
  const partner = session.user.kind === "cha" || session.user.kind === "forwarder";
  const rows = list.items;
  return (
    <section aria-labelledby="ps-title" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="ps-title" className="m-0 text-[16px] font-semibold text-ink">
          {t("portal.shipments.title", { count: rows.length })}
        </h2>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <TextInput label={t("portal.shipments.search")} labelHidden value={q} onChange={setQ} placeholder={t("portal.shipments.search")} leading={<IconSearch size={14} />} clearable className="min-w-0 flex-1 sm:w-64" />
          <Select label={t("portal.shipments.phase")} labelHidden value={phase} onChange={setPhase} options={[{ value: "", label: t("portal.shipments.allPhases") }, ...PHASES.map((p) => ({ value: p, label: t(`portal.phase.${p}`) }))]} className="w-full sm:w-44" />
        </div>
      </div>
      {list.query.isLoading ? (
        <Loading />
      ) : list.query.error ? (
        <ErrorPanel error={list.query.error} onRetry={() => list.query.refetch()} />
      ) : rows.length === 0 ? (
        <Empty>{q || phase ? t("portal.shipments.noMatch") : t("portal.empty.shipments")}</Empty>
      ) : (
        <>
          <ul className="m-0 flex list-none flex-col gap-2.5 p-0 lg:hidden">
            {rows.map((s) => (
              <li key={s.id}>
                <Link href={`/portal/shipments/${s.id}`} className="press flex flex-col gap-2 rounded-card border border-hairline bg-panel p-4 shadow-raise hover:border-line">
                  <span className="flex items-center justify-between gap-2">
                    <span className="mono text-[14px] font-semibold text-ink">{s.ref}</span>
                    <PhasePill phase={s.phase} />
                  </span>
                  <span className="flex items-center gap-1.5 text-[13px] text-ink-2">
                    <Flag country={s.origin.country} size={13} /> {s.origin.name} <span className="text-ink-4">→</span> <Flag country={s.destination.country} size={13} /> {s.destination.name}
                  </span>
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-ink-4">
                    {s.etd && <span>{t("portal.shipments.etd", { date: dateShort(s.etd) })}</span>}
                    {s.eta && <span>{t("portal.shipments.eta", { date: dateShort(s.eta) })}</span>}
                    {s.latest_milestone && <span>{label(s.latest_milestone.code)}</span>}
                  </span>
                  {partner && (s.open_requests > 0 || s.pending_uploads > 0) && (
                    <span className="flex flex-wrap gap-2">
                      {s.open_requests > 0 && <StatusText tone="warn">{t("portal.shipments.waiting", { count: s.open_requests })}</StatusText>}
                      {s.pending_uploads > 0 && <StatusText tone="info">{t("portal.shipments.inReview", { count: s.pending_uploads })}</StatusText>}
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
          <div className="overflow-hidden rounded-card border border-hairline bg-panel shadow-raise max-lg:hidden">
            <table className="w-full border-collapse text-[13px]">
              <caption className="sr-only">{t("portal.nav.shipments")}</caption>
              <thead>
                <tr className="border-b border-hairline bg-subtle text-[12px] text-ink-4">
                  <th className="px-4 py-2.5 text-start font-medium">{t("portal.shipments.ref")}</th>
                  <th className="px-3 py-2.5 text-start font-medium">{t("portal.shipments.route")}</th>
                  <th className="px-3 py-2.5 text-start font-medium">{t("portal.shipments.dates")}</th>
                  <th className="px-3 py-2.5 text-start font-medium">{t("portal.shipments.phase")}</th>
                  <th className="px-3 py-2.5 text-start font-medium">{t("portal.shipments.latest")}</th>
                  {partner && <th className="whitespace-nowrap px-3 py-2.5 text-start font-medium">{t("portal.requestState.open")}</th>}
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => (
                  <tr key={s.id} className="group relative border-b border-hairline last:border-0 hover:bg-subtle">
                    <td className="px-4 py-3">
                      <Link href={`/portal/shipments/${s.id}`} className="mono whitespace-nowrap font-semibold text-ink after:absolute after:inset-0 hover:underline">
                        {s.ref}
                      </Link>
                      {s.buyer_po_ref && session.user.kind === "buyer" && <div className="text-[12px] text-ink-4">{t("portal.shipments.yourPo", { ref: s.buyer_po_ref })}</div>}
                    </td>
                    <td className="px-3 py-3">
                      <span className="flex items-center gap-1.5 whitespace-nowrap">
                        <Flag country={s.origin.country} size={13} /> {s.origin.name} <span className="text-ink-4">→</span> <Flag country={s.destination.country} size={13} /> {s.destination.name}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 tabular text-ink-3">
                      {s.etd ? dateShort(s.etd) : "—"} → {s.eta ? dateShort(s.eta) : "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      <PhasePill phase={s.phase} />
                    </td>
                    <td className="min-w-[180px] px-3 py-3 text-ink-3">{s.latest_milestone ? `${label(s.latest_milestone.code)} · ${formatDateTime(s.latest_milestone.actual_at)}` : "—"}</td>
                    {partner && <td className="whitespace-nowrap px-3 py-3">{s.open_requests > 0 ? <StatusText tone="warn">{t("portal.shipments.requests", { count: s.open_requests })}</StatusText> : s.pending_uploads > 0 ? <StatusText tone="info">{t("portal.shipments.inReview", { count: s.pending_uploads })}</StatusText> : <span className="text-ink-4">—</span>}</td>}
                    <td className="pe-3 text-ink-4">
                      <IconChevronRight size={14} className="rtl:-scale-x-100" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

function OrdersTab() {
  const t = useT("portals");
  const q = usePortalOrders();
  if (q.query.isLoading) return <Loading />;
  if (q.query.error) return <ErrorPanel error={q.query.error} onRetry={() => q.query.refetch()} />;
  const rows = q.items;
  if (!rows.length) return <Empty>{t("portal.empty.orders")}</Empty>;
  return (
    <section aria-labelledby="po-title" className="flex flex-col gap-3">
      <h2 id="po-title" className="m-0 text-[16px] font-semibold text-ink">
        {t("portal.orders.title", { count: rows.length })}
      </h2>
      <ul className="m-0 grid list-none gap-3 p-0 md:grid-cols-2">
        {rows.map((o) => (
          <li key={o.id} className="flex flex-col gap-3 rounded-card border border-hairline bg-panel p-4 shadow-raise">
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 flex-col">
                <span className="text-[12px] text-ink-4">{t("portal.orders.yourPo")}</span>
                <span className="mono truncate text-[15px] font-semibold text-ink">{o.buyer_po_ref}</span>
                <span className="mono text-[12px] text-ink-4">{t("portal.orders.ourRef", { ref: o.ref })}</span>
              </div>
              <StatusText tone={o.status === "completed" ? "ok" : o.status === "confirmed" ? "info" : "warn"}>{t(`portal.orderStatus.${o.status}`)}</StatusText>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <MoneyText amount={o.total.amount} currency={o.total.currency} size="lg" />
              <span className="text-[12.5px] text-ink-4">
                {o.incoterm} · {dateShort(o.order_date)}
              </span>
            </div>
            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-[12px] text-ink-4">
                <span>{t("portal.orders.shipped", { pct: o.shipped_pct })}</span>
                {o.next_eta && <span>{t("portal.orders.nextEta", { date: dateShort(o.next_eta) })}</span>}
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-sunken" role="progressbar" aria-valuenow={o.shipped_pct} aria-valuemin={0} aria-valuemax={100} aria-label={t("portal.orders.shipped", { pct: o.shipped_pct })}>
                <div className="h-full rounded-full bg-action" style={{ width: `${o.shipped_pct}%` }} />
              </div>
            </div>
            {o.shipment_refs.length > 0 && <span className="flex flex-wrap gap-1.5 text-[12px]">{o.shipment_refs.map((r) => <span key={r} className="mono rounded-chip border border-hairline bg-subtle px-1.5 py-0.5 text-ink-3">{r}</span>)}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

function ShipmentDocs({ id }: { id: string }) {
  const t = useT("portals");
  const q = usePortalShipment(id);
  const s = q.data;
  if (q.isLoading) return <Skeleton className="h-28" rounded="card" />;
  if (!s) return null;
  return (
    <Panel title={<span className="mono">{s.ref}</span>} actions={<Link href={`/portal/shipments/${s.id}`} className="hit-y text-[13px] text-action hover:underline">{t("portal.documents.openShipment")}</Link>}>
      {s.documents.length ? <DocumentRows docs={s.documents} downloadLabel={t("share.public.download")} /> : <p className="m-0 py-1 text-[13px] text-ink-4">{t("portal.documents.none")}</p>}
    </Panel>
  );
}

function DocumentsTab() {
  const t = useT("portals");
  const list = usePortalShipments({});
  if (list.query.isLoading) return <Loading />;
  if (!list.items.length) return <Empty>{t("portal.empty.shipments")}</Empty>;
  return (
    <section aria-labelledby="pd-title" className="flex flex-col gap-3">
      <h2 id="pd-title" className="m-0 text-[16px] font-semibold text-ink">
        {t("portal.nav.documents")}
      </h2>
      {list.items.map((s) => (
        <ShipmentDocs key={s.id} id={s.id} />
      ))}
    </section>
  );
}

function InvoicesTab() {
  const t = useT("portals");
  const q = usePortalInvoices();
  const rows = useMemo(() => q.items.map((i): PortalInvoice => ({ ...i, ...invoiceState(i) })), [q.items]);
  const totals = useMemo(() => sumByCurrency(rows.filter((r) => r.status !== "paid").map((r) => r.balance)), [rows]);
  if (q.query.isLoading) return <Loading />;
  if (q.query.error) return <ErrorPanel error={q.query.error} onRetry={() => q.query.refetch()} />;
  if (!rows.length) return <Empty>{t("portal.empty.invoices")}</Empty>;
  return (
    <section aria-labelledby="pi-title" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="pi-title" className="m-0 text-[16px] font-semibold text-ink">
          {t("portal.invoices.title", { count: rows.length })}
        </h2>
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[13px] text-ink-3">
          <span>{t("portal.invoices.open")}</span>
          {totals.map((m) => (
            <MoneyText key={m.currency} amount={m.amount} currency={m.currency} />
          ))}
        </div>
      </div>
      <ul className="m-0 flex list-none flex-col gap-2.5 p-0 lg:hidden">
        {rows.map((i) => (
          <li key={i.id} className={cn("flex flex-col gap-2 rounded-card border bg-panel p-4 shadow-raise", i.status === "overdue" ? "border-block-line" : "border-hairline")}>
            <span className="flex items-center justify-between gap-2">
              <span className="mono font-semibold text-ink">{i.number}</span>
              <StatusText tone={invoiceTone(i.status)}>{t(`portal.invoiceStatus.${i.status}`)}</StatusText>
            </span>
            <span className="text-[12.5px] text-ink-4">{t("portal.invoices.dueLine", { order: i.order_ref, due: dateShort(i.due_on) })}</span>
            <span className="flex items-baseline justify-between gap-2">
              <span className="text-[12.5px] text-ink-4">{t("portal.invoices.balance")}</span>
              <MoneyText amount={i.balance.amount} currency={i.balance.currency} size="lg" />
            </span>
          </li>
        ))}
      </ul>
      <div className="overflow-hidden rounded-card border border-hairline bg-panel shadow-raise max-lg:hidden">
        <table className="w-full border-collapse text-[13px]">
          <caption className="sr-only">{t("portal.nav.invoices")}</caption>
          <thead>
            <tr className="border-b border-hairline bg-subtle text-[12px] text-ink-4">
              <th className="px-4 py-2.5 text-start font-medium">{t("portal.invoices.number")}</th>
              <th className="px-3 py-2.5 text-start font-medium">{t("portal.invoices.order")}</th>
              <th className="px-3 py-2.5 text-start font-medium">{t("portal.invoices.issued")}</th>
              <th className="px-3 py-2.5 text-start font-medium">{t("portal.invoices.due")}</th>
              <th className="px-3 py-2.5 text-end font-medium">{t("portal.invoices.amount")}</th>
              <th className="px-3 py-2.5 text-end font-medium">{t("portal.invoices.paid")}</th>
              <th className="px-3 py-2.5 text-end font-medium">{t("portal.invoices.balance")}</th>
              <th className="px-4 py-2.5 text-start font-medium">{t("portal.invoices.status")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((i) => (
              <tr key={i.id} className="border-b border-hairline last:border-0">
                <td className="mono px-4 py-3 font-medium text-ink">{i.number}</td>
                <td className="mono px-3 py-3 text-ink-3">{i.order_ref}</td>
                <td className="px-3 py-3 tabular text-ink-3">{dateShort(i.issued_on)}</td>
                <td className={cn("px-3 py-3 tabular", i.status === "overdue" ? "font-medium text-block-ink" : "text-ink-3")}>{dateShort(i.due_on)}</td>
                <td className="px-3 py-3 text-end">
                  <MoneyText amount={i.amount.amount} currency={i.amount.currency} />
                </td>
                <td className="px-3 py-3 text-end">
                  <MoneyText amount={i.paid.amount} currency={i.paid.currency} />
                </td>
                <td className="px-3 py-3 text-end font-medium">
                  <MoneyText amount={i.balance.amount} currency={i.balance.currency} />
                </td>
                <td className="px-4 py-3">
                  <StatusText tone={invoiceTone(i.status)}>{t(`portal.invoiceStatus.${i.status}`)}</StatusText>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function PurchaseOrdersTab() {
  const t = useT("portals");
  const q = usePortalPurchaseOrders();
  const rows = useMemo(() => [...q.items].sort((a, b) => Number(b.status === "sent") - Number(a.status === "sent") || a.required_by.localeCompare(b.required_by)), [q.items]);
  if (q.query.isLoading) return <Loading />;
  if (q.query.error) return <ErrorPanel error={q.query.error} onRetry={() => q.query.refetch()} />;
  if (!rows.length) return <Empty>{t("portal.empty.purchaseOrders")}</Empty>;
  return (
    <section aria-labelledby="ppo-title" className="flex flex-col gap-3">
      <h2 id="ppo-title" className="m-0 text-[16px] font-semibold text-ink">
        {t("portal.pos.title", { count: rows.length })}
      </h2>
      <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
        {rows.map((po) => (
          <li key={po.id}>
            <Link href={`/portal/purchase-orders/${po.id}`} className={cn("press grid gap-3 rounded-card border bg-panel p-4 shadow-raise hover:border-line md:grid-cols-[1.2fr_1fr_1fr_auto] md:items-center", po.status === "sent" ? "border-action/30" : "border-hairline")}>
              <span className="flex min-w-0 flex-col">
                <span className="mono text-[15px] font-semibold text-ink">{po.ref}</span>
                <span className="text-[12.5px] text-ink-4">{t("portal.pos.ordered", { date: dateShort(po.order_date) })}</span>
              </span>
              <span className="flex min-w-0 flex-col text-[13px]">
                <span className="text-ink-2">{t("portal.pos.requiredBy", { date: dateShort(po.required_by) })}</span>
                <span className="truncate text-[12.5px] text-ink-4">
                  {po.incoterm} · {po.delivery_place}
                </span>
                {po.promised_date && <span className={cn("text-[12.5px]", po.promised_late ? "font-medium text-warn-ink" : "text-ink-4")}>{po.promised_late ? t("portal.promisedLate") : t("portal.pos.promised", { date: dateShort(po.promised_date) })}</span>}
              </span>
              <MoneyText amount={po.total.amount} currency={po.total.currency} size="lg" />
              <span className="flex items-center gap-2">
                <StatusText tone={poTone(po.status)}>{t(`portal.poStatus.${po.status}`)}</StatusText>
                <IconChevronRight size={14} className="text-ink-4 rtl:-scale-x-100" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

// The Documents tab loads shipment details for each row in the shipment list.
const requiredReads: Record<PortalTab, string[]> = {
  orders: ["/portal/orders"],
  shipments: ["/portal/shipments"],
  documents: ["/portal/shipments", "/portal/shipments/{shipment_id}"],
  invoices: ["/portal/invoices"],
  purchase_orders: ["/portal/purchase-orders"],
};

export function PortalScreen() {
  const settings = useT("settings");
  const t = useT("portals");
  const params = useSearchParams();
  const requested = params.get("tab") as PortalTab | null;
  return (
    <PortalFrame active="auto">
      {(s) => {
        const tabs = tabsFor(s);
        const tab = requested && tabs.includes(requested) ? requested : tabs[0];
        if (!tab || !requiredReads[tab].every(supportsServiceRead)) {
          return <p role="status">{settings("integrations.notAvailable")}</p>;
        }
        const screen = s.user.kind === "buyer" ? "POR-05" : s.user.kind === "supplier" ? "POR-06" : "POR-02";
        return (
          <div data-screen={screen} className="flex flex-col gap-5">
            <div className="flex flex-col gap-0.5">
              <h1 className="m-0 text-[22px] font-semibold tracking-[-0.015em] text-ink">{t("portal.greeting", { name: s.user.name.split(" ")[0] })}</h1>
              <p className="m-0 text-[13.5px] text-ink-3">{t(`portal.intro.${s.user.kind}`, { company: s.workspace.name })}</p>
            </div>
            {tab === "shipments" && <ShipmentsTab session={s} />}
            {tab === "orders" && <OrdersTab />}
            {tab === "documents" && <DocumentsTab />}
            {tab === "invoices" && <InvoicesTab />}
            {tab === "purchase_orders" && <PurchaseOrdersTab />}
          </div>
        );
      }}
    </PortalFrame>
  );
}
