"use client";

// SHP-03b Parties and terms — who is involved and on what terms. Exports: we ship, the buyer is the customer;
// imports (SHP-23): the supplier ships, we are the consignee. Free-text consignee and notify wording (as an LC
// words them) shows under the party. Edit opens SHP-04.
import Link from "next/link";
import type { ReactNode } from "react";
import { Button, IconEdit, KeyValueList, NotStated, PartyChip, PlaceCodeName, PortCodeName, Skeleton } from "@/components/ui";
import { useParty } from "@/lib/api/reference";
import { relatedHref, useShipmentPeople } from "@/lib/api/shipments";
import { useShipLabels, useShipT } from "../i18n";
import { useShipmentRecord } from "../record/context";
import { Section, TabTitle } from "./section";

function Party({ id, text, fallback }: { id: string | null | undefined; text?: string | null; fallback?: ReactNode }) {
  const p = useParty(id ?? null);
  if (!id && !text) return <>{fallback ?? <NotStated />}</>;
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      {id && (p.isLoading ? <Skeleton className="h-4 w-40" /> : p.data ? <PartyChip name={p.data.legal_name} country={p.data.country} href={relatedHref.party(id)} outside /> : <span className="mono text-[12.5px] text-ink-4">{id.slice(0, 8)}</span>)}
      {text && <span className="whitespace-pre-line text-[12.5px] leading-5 text-ink-3">{text}</span>}
    </span>
  );
}

export function PartiesTab() {
  const t = useShipT();
  const L = useShipLabels();
  const ctx = useShipmentRecord();
  const people = useShipmentPeople();
  const d = ctx.detail;
  const isImport = d.trade_direction === "import";
  const booking = d.current_booking;

  const edit = ctx.canWrite ? (
    <Button size="sm" variant="secondary" icon={<IconEdit size={13} />} onClick={() => ctx.open({ kind: "terms" })}>
      {t("parties.edit")}
    </Button>
  ) : undefined;

  return (
    <div className="grid gap-4 lg:grid-cols-2" data-screen="SHP-03b">
      <TabTitle screen="SHP-03b">{t("parties.title")}</TabTitle>
      <Section title={t("parties.partiesTitle")} actions={edit}>
        <KeyValueList
          layout="rows"
          items={[
            { key: "customer", label: isImport ? t("parties.supplier") : t("parties.customer"), value: <Party id={d.customer_id} /> },
            { key: "shipper", label: isImport ? t("parties.shipperSupplier") : t("parties.shipper"), value: <Party id={d.shipper_id} fallback={isImport ? <Party id={d.customer_id} /> : <span className="text-ink-3">{t("parties.shipperUs")}</span>} /> },
            { key: "consignee", label: t("parties.consignee"), value: <Party id={d.consignee_id} text={d.consignee_text} fallback={isImport ? <span className="text-ink-3">{t("parties.shipperUs")}</span> : <span className="text-ink-3">{t("parties.sameAsCustomer")}</span>} /> },
            { key: "notify", label: t("parties.notify"), value: <Party id={d.notify_party_id} text={d.notify_text} /> },
            { key: "forwarder", label: t("parties.forwarder"), value: <Party id={d.forwarder_id} /> },
            { key: "broker", label: t("parties.broker"), value: <Party id={d.cha_id} /> },
            {
              key: "carrier",
              label: t("parties.carrier"),
              value: booking?.carrier_id ? (
                <span className="flex flex-col gap-0.5">
                  <Party id={booking.carrier_id} />
                  <span className="text-[12px] text-ink-4">{t("parties.carrierFromBooking")}</span>
                </span>
              ) : (
                <Link href={ctx.href("booking")} className="text-[13px] text-action hover:underline">
                  {t("record.facts.notBooked")}
                </Link>
              ),
            },
          ]}
        />
      </Section>

      <div className="flex min-w-0 flex-col gap-4">
        <Section title={t("parties.termsTitle")} actions={edit}>
          <KeyValueList
            items={[
              { key: "incoterm", label: t("parties.incoterm"), value: <span className="font-medium">{[d.incoterm, d.incoterm_place].filter(Boolean).join(" ")}</span> },
              { key: "freight", label: t("parties.freightTerms"), value: d.freight_terms ? t(`freightTerms.${d.freight_terms}`) : null },
              { key: "insurance", label: t("parties.insurance"), value: d.insurance_responsibility ? t(`insurance.${d.insurance_responsibility}`) : null },
              { key: "payment", label: t("parties.payment"), value: d.payment_terms_days ? t("paymentDays", { method: t(`payment.${d.payment_method}`), days: d.payment_terms_days }) : t(`payment.${d.payment_method}`) },
              {
                key: "lc",
                label: t("parties.lc"),
                value: d.lc_id ? (
                  <Link href={relatedHref.letterOfCredit(d.lc_id)} className="hit-y text-action hover:underline">
                    {t("parties.openLc")}
                  </Link>
                ) : null,
              },
              { key: "owner", label: t("parties.owner"), value: people.nameOf(d.owner_user_id) },
            ]}
          />
        </Section>
        <Section title={t("parties.routeTitle")} actions={edit}>
          <KeyValueList
            items={[
              { key: "mode", label: t("parties.mode"), value: `${L.mode(d.mode)} · ${d.is_fcl ? t("load.fcl") : t("load.lcl")}` },
              { key: "packing", label: t("parties.packing"), value: d.packing_material ? t(`packing.${d.packing_material}`) : null },
              { key: "pol", label: t("parties.pol"), value: d.pol ? <PortCodeName value={d.pol} /> : null },
              { key: "pod", label: t("parties.pod"), value: d.pod ? <PortCodeName value={d.pod} /> : null },
              { key: "por", label: t("parties.placeOfReceipt"), value: d.place_of_receipt ? <PlaceCodeName value={d.place_of_receipt} /> : null },
              { key: "pdl", label: t("parties.placeOfDelivery"), value: d.place_of_delivery ? <PlaceCodeName value={d.place_of_delivery} /> : null },
              { key: "notes", label: t("parties.notes"), value: d.notes ? <span className="whitespace-pre-line">{d.notes}</span> : null, wide: true },
            ]}
          />
        </Section>
      </div>
    </div>
  );
}
