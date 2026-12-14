"use client";

// LC-03e Utilisation: amount, tolerance, maximum with tolerance, least full drawing (UCP 600 art. 30), drawn,
// settled, balance; the drawings; the linked orders and shipments.
// LC-06 Link LC: link sales orders and shipments; unlink (refused while a live bill covers the shipment).
import Link from "next/link";
import { useState } from "react";
import { ApiError } from "@/lib/api/core/errors";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { Button, Callout, Combobox, IconButton, RefChip, useToast } from "@/components/ui";
import { IconPlus, IconTrash } from "@/components/ui/icons";
import { DateText, DependentsList, MoneyText, NotStated, StatusText } from "@/components/patterns";
import { isEnded, useLcUtilisation, useLinkLetterOfCredit, useUnlinkLetterOfCredit, type LCLink, type LetterOfCredit } from "@/lib/api/lc";
import { useSalesOrderSearch, type ShipmentOption } from "@/lib/api/customs/lookup";
import { ShipmentPicker } from "@/components/customs/shipment-picker";
import { PaddedDialog, DayCount, Panel, UsageBar, errorCode } from "@/components/customs/shared";
import { dayTone, daysUntil } from "@/lib/api/lc";
import { BILL_TONE } from "./labels";
import { formatDecimal } from "@/lib/format";

export function UtilisationTab({ today, lc, readOnly, onLink }: { today: string; lc: LetterOfCredit; readOnly: boolean; onLink: () => void }) {
  const t = useT("lc");
  const q = useLcUtilisation(lc.id);
  const u = q.data;
  // The API's cached day counts can be from another date at workspace midnight.
  const shipmentDays = daysUntil(u?.latest_shipment_date, today);
  const expiryDays = daysUntil(u?.expiry_date, today);
  if (q.isLoading || !u) return <div className="skeleton h-64 w-full rounded-card" />;
  const m = (amount: string) => ({ amount, currency: u.currency });
  const figures = [
    { label: t("utilisation.amount"), value: <MoneyText value={m(u.amount)} /> },
    { label: t("utilisation.tolerance"), value: <span className="mono">+{u.tolerance_plus_pct}% / −{u.tolerance_minus_pct}%</span> },
    { label: t("utilisation.maximum"), value: <MoneyText value={m(u.maximum_amount)} /> },
    { label: t("utilisation.minimumFull"), value: <MoneyText value={m(u.minimum_full_drawing)} />, hint: u.partial_shipments === "not_allowed" ? t("utilisation.minimumHint") : undefined },
    { label: t("utilisation.drawn"), value: <MoneyText value={m(u.drawn_amount)} /> },
    { label: t("utilisation.settled"), value: <MoneyText value={m(u.settled_amount)} /> },
  ];
  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <section className="flex flex-col justify-between gap-4 rounded-card border border-hairline bg-panel p-5 shadow-raise" aria-labelledby="lc-balance">
          <div className="flex flex-col gap-1">
            <span id="lc-balance" className="eyebrow text-ink-4">
              {t("utilisation.balance")}
            </span>
            <span className="mono text-[28px] font-semibold leading-tight tracking-[-0.01em] text-ink">
              <MoneyText value={m(u.balance)} />
            </span>
          </div>
          <div className="flex flex-col gap-1.5">
            <UsageBar kind="progress" pct={Number(u.utilised_pct)} label={t("utilisation.utilised", { pct: formatDecimal(u.utilised_pct, 2) })} />
            <span className="text-[12.5px] text-ink-3">{t("utilisation.utilised", { pct: formatDecimal(u.utilised_pct, 2) })}</span>
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-[12.5px]">
            {u.latest_shipment_date && (
              <span className="flex items-center gap-1.5">
                <span className="text-ink-4">{t("countdown.latest_shipment")}</span>
                <DateText value={u.latest_shipment_date} />
                <DayCount days={shipmentDays} tone={dayTone(shipmentDays)} />
              </span>
            )}
            <span className="flex items-center gap-1.5">
              <span className="text-ink-4">{t("countdown.expiry")}</span>
              <DateText value={u.expiry_date} />
              <DayCount days={expiryDays} tone={dayTone(expiryDays)} />
            </span>
          </div>
        </section>
        <Panel title={t("utilisation.figures")}>
          <dl className="m-0 grid grid-cols-2 gap-x-6 gap-y-4 md:grid-cols-3">
            {figures.map((f) => (
              <div key={f.label} className="flex min-w-0 flex-col gap-0.5">
                <dt className="text-[12px] text-ink-4">{f.label}</dt>
                <dd className="m-0 text-[13.5px] text-ink">{f.value}</dd>
                {f.hint && <dd className="m-0 text-[11.5px] text-ink-4">{f.hint}</dd>}
              </div>
            ))}
          </dl>
        </Panel>
      </div>
      <Panel title={t("utilisation.drawings")} bodyClassName="px-0 py-0 md:px-0">
        {u.drawings.length === 0 ? (
          <p className="m-0 px-4 py-5 text-[13px] text-ink-4 md:px-5">{t("utilisation.noDrawings")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-[13px]">
              <caption className="sr-only">{t("utilisation.drawings")}</caption>
              <thead>
                <tr className="border-b border-hairline text-[12px] text-ink-4">
                  {[t("bank.register.columns.ref"), t("bank.register.columns.status"), t("bank.register.columns.amount"), t("bank.register.columns.submitted"), t("bank.register.columns.maturity"), t("utilisation.settledOn")].map((h, i) => (
                    <th key={h} scope="col" className={`whitespace-nowrap px-4 py-2 font-medium ${i === 2 ? "text-end" : "text-start"}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {u.drawings.map((d) => (
                  <tr key={d.id} className="border-b border-hairline last:border-0">
                    <td className="px-4 py-2.5">
                      <RefChip value={d.ref} href={`/bank-submissions/${d.id}`} size="sm" />
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="flex flex-col gap-0.5">
                        <StatusText tone={BILL_TONE[d.status]}>{t(`bank.status.${d.status}`)}</StatusText>
                        <span className="whitespace-nowrap text-[11.5px] text-ink-4">
                          {t(`bank.route.${d.route}`)}
                          {!d.counts_as_drawn && ` · ${t("utilisation.notCounted")}`}
                        </span>
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-end">
                      <MoneyText value={{ amount: d.amount, currency: d.currency }} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5">
                      <DateText value={d.submitted_on} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5">
                      <DateText value={d.maturity_date} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5">{d.settled_on ? <DateText value={d.settled_on} /> : <NotStated />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <LinksPanel lc={lc} links={lc.links ?? []} readOnly={readOnly} onLink={onLink} />
    </div>
  );
}

function LinksPanel({ lc, links, readOnly, onLink }: { lc: LetterOfCredit; links: LCLink[]; readOnly: boolean; onLink: () => void }) {
  const t = useT("lc");
  const errorText = useErrorText();
  const toast = useToast();
  const unlink = useUnlinkLetterOfCredit(lc.id);
  const [blocked, setBlocked] = useState<{ ref: string; err: ApiError } | null>(null);
  const ro = readOnly || isEnded(lc.status);
  return (
    <Panel
      title={t("links.title")}
      bodyClassName="px-0 py-0 md:px-0"
      actions={
        !ro ? (
          <Button size="sm" variant="secondary" icon={<IconPlus size={14} />} onClick={onLink}>
            {t("links.add")}
          </Button>
        ) : undefined
      }
    >
      {links.length === 0 ? (
        <p className="m-0 px-4 py-5 text-[13px] text-ink-4 md:px-5">{t("links.none")}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col divide-y divide-hairline p-0">
          {links.map((l) => (
            <li key={l.id ?? `${l.subject_type}-${l.subject_id}`} className="flex items-center justify-between gap-3 px-4 py-2.5 md:px-5">
              <span className="flex min-w-0 items-center gap-2">
                <span className="text-[12px] text-ink-4">{l.subject_type === "shipment" ? t("links.shipment") : t("links.salesOrder")}</span>
                {l.ref ? (
                  <Link href={l.subject_type === "shipment" ? `/shipments/${l.ref}` : `/sales/orders/${l.subject_id}`} className="hit-y mono text-[13px] font-medium text-action hover:underline">
                    {l.ref}
                  </Link>
                ) : (
                  <NotStated />
                )}
              </span>
              {!ro && l.id && (
                <IconButton
                  label={t("links.removeRef", { ref: l.ref ?? "" })}
                  icon={<IconTrash size={15} />}
                  onClick={async () => {
                    try {
                      await unlink.mutateAsync(l.id!);
                      toast(t("links.removed", { ref: l.ref ?? "" }), { tone: "ok" });
                    } catch (err) {
                      if (err instanceof ApiError && err.kind === "has_dependents") setBlocked({ ref: l.ref ?? "", err });
                      else toast(errorText(err), { tone: "block" });
                    }
                  }}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      {blocked && (
        <PaddedDialog open onClose={() => setBlocked(null)} size="sm" title={t("links.cantRemove", { ref: blocked.ref })} description={t("links.inUse")} footer={<Button onClick={() => setBlocked(null)}>{t("shared.close")}</Button>}>
          <DependentsList dependents={blocked.err.dependents ?? []} hrefOf={(_d, ref) => `/bank-submissions?q=${encodeURIComponent(ref)}`} />
        </PaddedDialog>
      )}
    </Panel>
  );
}

export function LinkLcDialog({ open, onClose, lc }: { open: boolean; onClose: () => void; lc: LetterOfCredit }) {
  const t = useT("lc");
  const errorText = useErrorText();
  const toast = useToast();
  const link = useLinkLetterOfCredit(lc.id);
  const [shipment, setShipment] = useState<ShipmentOption | null>(null);
  const [orderId, setOrderId] = useState("");
  const [orderQ, setOrderQ] = useState("");
  const orders = useSalesOrderSearch(orderQ, open);
  const [error, setError] = useState<string | null>(null);
  const linked = new Set((lc.links ?? []).map((l) => l.subject_id));

  const save = async () => {
    setError(null);
    const targets = [...(orderId ? [{ subject_type: "sales_order" as const, subject_id: orderId }] : []), ...(shipment ? [{ subject_type: "shipment" as const, subject_id: shipment.id }] : [])];
    if (!targets.length) return setError(t("links.chooseOne"));
    try {
      for (const body of targets) await link.mutateAsync(body);
      toast(t("links.added"), { tone: "ok" });
      setShipment(null);
      setOrderId("");
      onClose();
    } catch (err) {
      setError(errorCode(err) === "link_exists" ? t("links.exists") : errorText(err));
    }
  };

  return (
    <PaddedDialog
      open={open}
      onClose={onClose}
      size="md"
      title={t("links.add")}
      description={t("links.help", { number: lc.lc_number ?? t("shared.notStated") })}
      dismissible={!link.isPending}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={link.isPending}>
            {t("shared.cancel")}
          </Button>
          <Button variant="primary" onClick={() => void save()} loading={link.isPending}>
            {t("links.save")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Combobox
          label={t("links.salesOrder")}
          value={orderId}
          options={(orders.data ?? []).filter((o) => !linked.has(o.id)).map((o) => ({ value: o.id, label: o.ref, hint: o.customer ?? undefined }))}
          serverFiltered
          onQueryChange={setOrderQ}
          onChange={setOrderId}
          loading={orders.isFetching}
          clearable
          optional
        />
        <ShipmentPicker label={t("links.shipment")} value={shipment} onChange={setShipment} direction="export" />
        {error && <Callout tone="block">{error}</Callout>}
      </div>
    </PaddedDialog>
  );
}
