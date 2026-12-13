"use client";

// DOC-01, filtered to one shipment: its paperwork at a glance — required documents (DOC-12), the consistency view
// (DOC-09), document sets (DOC-10) and courier dispatches (DOC-11), with the actions that open each.
import { requiredProgress } from "@/lib/api/documents/logic/required-progress";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/format";
import { usePermission } from "@/lib/permissions";
import { StatusText } from "@/components/patterns";
import { ButtonLink, Button, PartyChip, RefChip } from "@/components/ui";
import { IconArrowRight, IconClipboard, IconDoc, IconPlus, IconSend, IconUpload } from "@/components/ui/icons";
import { useCourierDispatches, useDocumentSets, useShipmentRequirements, type RecordBrief } from "@/lib/api/documents";
import { DISPATCH_TONE } from "./dispatch-dialog";
import { consistencyHref, setHref, useDocT, useTypeNames, useUrlDialogs } from "./shared";

const SET_TONE = { draft: "neutral", merged: "info", awaiting_approval: "warn", sent: "ok" } as const;

export function ShipmentStrip({ shipmentId, brief }: { shipmentId: string; brief: RecordBrief | undefined }) {
  const t = useDocT();
  const { write } = useUrlDialogs();
  const typeName = useTypeNames();
  const canWrite = usePermission("documents:write");
  const canTrade = usePermission("trade:write");
  const req = useShipmentRequirements(shipmentId);
  const sets = useDocumentSets(shipmentId);
  const dispatches = useCourierDispatches(shipmentId);
  const counts = (req.data?.counts ?? {}) as Record<string, number>;
  const { total, done, pct } = requiredProgress(req.data?.documents ?? []);

  return (
    <section aria-label={t("strip.label", { ref: brief?.ref ?? "" })} className="grid gap-3 rounded-panel border border-hairline bg-panel p-3 shadow-raise md:p-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {brief ? <RefChip value={brief.ref} href={`/shipments/${shipmentId}`} /> : <span className="skeleton h-6 w-24 rounded" />}
          {brief?.party_name && <PartyChip name={brief.party_name} country={brief.party_country ?? undefined} size="sm" />}
        </div>
        <div className="flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-2 text-[12.5px]">
            <span className="font-medium text-ink-2">{t("strip.required", { done, total })}</span>
            {(counts.overdue ?? 0) > 0 && <span className="font-medium text-block-ink">{t("strip.overdue", { count: counts.overdue })}</span>}
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={t("strip.progress")}>
            <div className="h-full rounded-full bg-ok transition-[width] duration-300" style={{ width: `${pct}%` }} />
          </div>
          {req.data && req.data.outstanding_for_customs.length > 0 && <p className="m-0 text-[12px] text-warn-ink">{t("strip.customs", { list: req.data.outstanding_for_customs.map(typeName).join(", ") })}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" icon={<IconClipboard size={14} />} onClick={() => write({ required: shipmentId })}>
            {t("strip.requiredOpen")}
          </Button>
          <ButtonLink size="sm" variant="secondary" href={consistencyHref(shipmentId)} iconEnd={<IconArrowRight size={13} className="rtl:-scale-x-100" />}>
            {t("strip.consistency")}
          </ButtonLink>
          {canWrite && (
            <>
              <Button size="sm" variant="ghost" icon={<IconUpload size={14} />} onClick={() => write({ upload: "1", shipment: shipmentId })}>
                {t("list.upload")}
              </Button>
              <Button size="sm" variant="ghost" icon={<IconDoc size={14} />} onClick={() => write({ generate: "1", shipment: shipmentId })}>
                {t("list.generate")}
              </Button>
            </>
          )}
        </div>
        {!canTrade && <span className="sr-only">{t("guards.permission")}</span>}
      </div>

      <MiniList
        title={t("strip.sets")}
        empty={t("strip.setsEmpty")}
        action={canWrite ? { label: t("strip.newSet"), href: `/document-sets/new?shipment=${shipmentId}` } : null}
        items={sets.items
          .filter((s) => !s.archived_at)
          .map((s) => ({
            id: s.id,
            href: setHref(s.id),
            title: s.name,
            meta: t("strip.setMeta", { count: s.items.length, recipient: s.recipient_name ?? t(`sets.purpose.${s.purpose}`) }),
            status: <StatusText tone={SET_TONE[s.status]}>{t(`sets.status.${s.status}`)}</StatusText>,
          }))}
      />
      <MiniList
        title={t("strip.couriers")}
        empty={t("strip.couriersEmpty")}
        action={canWrite ? { label: t("strip.newDispatch"), onClick: () => write({ dispatch: "new", shipment: shipmentId }) } : null}
        items={dispatches.items
          .filter((d) => !d.archived_at)
          .map((d) => ({
            id: d.id,
            onClick: () => write({ dispatch: d.id }),
            title: `${t(`courier.names.${d.courier}`)} · ${d.awb}`,
            meta: d.sent_at ? t("strip.dispatchMeta", { recipient: d.recipient_name, date: formatDate(d.sent_at) }) : d.recipient_name,
            status: <StatusText tone={DISPATCH_TONE[d.status]}>{t(`courier.status.${d.status}`)}</StatusText>,
            icon: <IconSend size={13} className="text-ink-4" />,
          }))}
      />
    </section>
  );
}

interface MiniItem {
  id: string;
  title: string;
  meta?: string | null;
  status?: React.ReactNode;
  href?: string;
  onClick?: () => void;
  icon?: React.ReactNode;
}

function MiniList({ title, items, empty, action }: { title: string; items: MiniItem[]; empty: string; action: { label: string; href?: string; onClick?: () => void } | null }) {
  const row = "flex w-full min-w-0 items-center gap-2 rounded-control px-2 py-1.5 text-start hover:bg-hover touch:min-h-11";
  return (
    <div className="flex min-w-0 flex-col gap-1.5 border-line-soft xl:border-s xl:ps-4 max-xl:border-t max-xl:pt-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="eyebrow m-0">{title}</h3>
        {action &&
          (action.href ? (
            <Link href={action.href} className="inline-flex items-center gap-1 rounded-control px-1.5 py-1 text-[12.5px] font-medium text-action hover:bg-action-tint touch:min-h-11">
              <IconPlus size={13} />
              {action.label}
            </Link>
          ) : (
            <button type="button" onClick={action.onClick} className="inline-flex items-center gap-1 rounded-control px-1.5 py-1 text-[12.5px] font-medium text-action hover:bg-action-tint touch:min-h-11">
              <IconPlus size={13} />
              {action.label}
            </button>
          ))}
      </div>
      {items.length === 0 ? (
        <p className="m-0 px-2 py-1.5 text-[12.5px] text-ink-4">{empty}</p>
      ) : (
        <ul className="m-0 -mx-2 flex list-none flex-col p-0">
          {items.map((it) => {
            const inner = (
              <>
                {it.icon}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-ink">{it.title}</span>
                  {it.meta && <span className="block truncate text-[12px] text-ink-4">{it.meta}</span>}
                </span>
                {it.status}
              </>
            );
            return (
              <li key={it.id}>
                {it.href ? (
                  <Link href={it.href} className={cn(row, "text-ink hover:text-ink")}>
                    {inner}
                  </Link>
                ) : (
                  <button type="button" onClick={it.onClick} className={row}>
                    {inner}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
