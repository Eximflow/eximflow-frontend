// AIA-07 Recovery plans (exception planner)
"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import { formatRelative } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { isApiError } from "@/lib/api/core/errors";
import { usePermission } from "@/lib/permissions";
import { useAiEnabled } from "@/lib/api/me";
import { AiMark } from "@/components/ai";
import { exceptionTone, isAiWorded, useExceptions, usePlannableShipments, useShipmentExceptions, type ExceptionListItem } from "@/lib/api/exception-planner";
import { citationHref } from "@/lib/api/purser";
import { Button, Dialog, Drawer, EmptyState, Select } from "@/components/ui";
import { IconChevronRight, IconPlus } from "@/components/ui/icons";
import { ErrorPanel, HiddenForRole, StatusText } from "@/components/patterns";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { CitationChip } from "@/components/purser/citation-chip";
import { CardsSkeleton, useParam, useSetParams } from "../shared";
import { RecoveryPlan, ReplanDialog } from "./recovery-plan";

function ExceptionRow({ e, onOpen, i }: { e: ExceptionListItem; onOpen: () => void; i: number }) {
  const t = useT("purser");
  const tone = exceptionTone(e);
  return (
    <li style={{ ["--i" as string]: i }} className="stagger">
      <div className="group/row relative grid grid-cols-1 items-center gap-x-5 gap-y-2 px-4 py-3.5 transition-colors hover:bg-hover/50 md:grid-cols-[110px_minmax(0,1fr)_150px_16px] md:px-5">
        <CitationChip type="shipment" label={e.shipment_ref} href={citationHref("shipment", e.shipment_id)} className="relative z-10 mx-0 justify-self-start" />
        <button type="button" onClick={onOpen} className="min-w-0 text-start after:absolute after:inset-0">
          <span className="flex flex-wrap items-center gap-2">
            <span className={cn("text-[13.5px] font-medium", e.status === "open" ? "text-ink" : "text-ink-3")}>{t(`exceptions.kind.${e.kind}`)}</span>
            <span className="text-[12px] text-ink-4">· {formatRelative(e.created_at)}</span>
            {isAiWorded(e) && <AiMark size={12} title={t("exceptions.aiWorded")} />}
          </span>
          <span className="mt-0.5 line-clamp-1 block text-[12.5px] text-ink-3">{e.summary}</span>
        </button>
        <StatusText tone={tone}>{e.status === "open" ? t("exceptions.optionsWaiting", { count: e.options.length }) : t(`exceptions.status.${e.status}`)}</StatusText>
        <IconChevronRight size={14} className="hidden text-ink-5 transition-transform group-hover/row:translate-x-0.5 md:block rtl:-scale-x-100" />
      </div>
    </li>
  );
}

function PlanNewDialog({ open, onClose, onPlanned }: { open: boolean; onClose: () => void; onPlanned: (shipmentId: string, exceptionId: string) => void }) {
  const t = useT("purser");
  const shipments = usePlannableShipments(open);
  const [id, setId] = useState("");
  const [next, setNext] = useState(false);
  const done = () => {
    setNext(false);
    setId("");
    onClose();
  };
  if (next && id) return <ReplanDialog open shipmentId={id} onClose={done} onPlanned={(e) => onPlanned(id, e)} />;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      title={t("exceptions.planTitle")}
      description={t("exceptions.planHint")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" disabled={!id || shipments.isError || shipments.isFetching} onClick={() => setNext(true)}>
            {t("exceptions.continue")}
          </Button>
        </>
      }
    >
      <div className="p-5">
        {shipments.isError ? (
          <ErrorPanel error={shipments.error} onRetry={() => void shipments.refetch()} compact />
        ) : shipments.isLoading ? (
          <CardsSkeleton />
        ) : (
          <Select label={t("exceptions.shipment")} value={id} onChange={setId} placeholder={t("exceptions.chooseShipment")} options={(shipments.data ?? []).map((s) => ({ value: s.id, label: `${s.ref} · ${s.buyer}` }))} />
        )}
      </div>
    </Dialog>
  );
}

export function RecoveryScreen() {
  const t = useT("purser");
  const canWrite = usePermission("trade:write");
  const [id] = useParam("id");
  const [shipment] = useParam("shipment");
  const setParams = useSetParams();
  const [planning, setPlanning] = useState(false);
  const ai = useAiEnabled();
  // The server pages newest first across every status, so each section asks for its own status.
  const openList = useExceptions({ status: "open" });
  const resolvedList = useExceptions({ status: "resolved" });
  const dismissedList = useExceptions({ status: "dismissed" });
  const list = openList;
  const open = openList.items;
  const closed = [...resolvedList.items, ...dismissedList.items].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const closedMore = resolvedList.hasMore || dismissedList.hasMore;
  const current = [...open, ...closed].find((e) => e.id === id);
  const hidden = isApiError(list.query.error, "costs_hidden");

  const openRow = (e: ExceptionListItem) => setParams({ shipment: e.shipment_id, id: e.id }, { push: true });

  return (
    <div data-screen="AIA-07" className="flex flex-1 flex-col">
      <PageHeader
        title={t("exceptions.title")}
        meta={t("exceptions.subtitle")}
        actions={
          canWrite && !hidden ? (
            <Button variant="primary" icon={<IconPlus size={14} />} onClick={() => setPlanning(true)}>
              {t("exceptions.plan")}
            </Button>
          ) : undefined
        }
      />
      <PageBody width="narrow">
        <p className="m-0 -mt-1 text-[13px] text-ink-4 md:hidden">{t("exceptions.subtitle")}</p>
        {!ai.loading && !ai.enabled && (
          <p role="status" className="m-0 flex items-start gap-2 rounded-card border border-line bg-subtle px-4 py-3 text-[13px] leading-5 text-ink-3">
            <AiMark size={14} className="mt-0.5 shrink-0 opacity-60 grayscale" />
            {t("exceptions.aiOff")}
          </p>
        )}
        {list.query.isLoading ? (
          <CardsSkeleton />
        ) : hidden ? (
          <div className="flex flex-col items-center gap-2 rounded-panel border border-dashed border-line px-6 py-14 text-center">
            <HiddenForRole />
            <p className="m-0 max-w-[420px] text-[13px] text-ink-4">{t("exceptions.costsHidden")}</p>
          </div>
        ) : list.query.error ? (
          <ErrorPanel error={list.query.error} onRetry={() => void list.query.refetch()} />
        ) : (
          <>
            <section aria-labelledby="open-plans" className="overflow-hidden rounded-panel border border-hairline bg-panel shadow-raise">
              <header className="flex items-center gap-2 border-b border-line-soft bg-subtle/60 px-4 py-2.5 md:px-5">
                <h2 id="open-plans" className="m-0 text-[13.5px] font-semibold">
                  {t("exceptions.openTitle")}
                </h2>
                <span className="text-[12px] tabular-nums text-ink-4">{open.length}</span>
              </header>
              {open.length === 0 ? (
                <EmptyState drawing="check" title={t("exceptions.empty")} compact>
                  {t("exceptions.emptyBody")}
                </EmptyState>
              ) : (
                <ul className="m-0 flex list-none flex-col divide-y divide-line-soft p-0">
                  {open.map((e, i) => (
                    <ExceptionRow key={e.id} e={e} i={i} onOpen={() => openRow(e)} />
                  ))}
                </ul>
              )}
              {openList.hasMore && (
                <Button variant="ghost" className="my-2 self-center" onClick={() => void openList.loadMore()}>
                  {t("exceptions.loadMore")}
                </Button>
              )}
            </section>
            {closed.length > 0 && (
              <section aria-labelledby="closed-plans" className="overflow-hidden rounded-panel border border-hairline bg-panel shadow-raise">
                <header className="flex items-center gap-2 border-b border-line-soft px-4 py-2.5 md:px-5">
                  <h2 id="closed-plans" className="m-0 text-[13.5px] font-semibold text-ink-3">
                    {t("exceptions.closedTitle")}
                  </h2>
                  <span className="text-[12px] tabular-nums text-ink-4">{closed.length}</span>
                </header>
                <ul className="m-0 flex list-none flex-col divide-y divide-line-soft p-0">
                  {closed.map((e, i) => (
                    <ExceptionRow key={e.id} e={e} i={i} onOpen={() => openRow(e)} />
                  ))}
                </ul>
                {closedMore && (
                  <Button
                    variant="ghost"
                    className="my-2 self-center"
                    onClick={() => {
                      void resolvedList.loadMore();
                      void dismissedList.loadMore();
                    }}
                  >
                    {t("exceptions.loadMore")}
                  </Button>
                )}
              </section>
            )}
          </>
        )}
      </PageBody>
      <Drawer
        open={!!id && !!shipment}
        onClose={() => setParams({ shipment: null, id: null })}
        size="lg"
        title={current ? `${current.shipment_ref} · ${t(`exceptions.kind.${current.kind}`)}` : t("exceptions.title")}
      >
        {id && shipment && <RecoveryPlan shipmentId={shipment} exceptionId={id} />}
      </Drawer>
      <PlanNewDialog open={planning} onClose={() => setPlanning(false)} onPlanned={(shipment, e) => setParams({ shipment, id: e }, { push: true })} />
    </div>
  );
}

/**
 * The shipment's recovery plans, for the shipment's Tracking tab (SHP-03h). Ship modules host it by URL-free
 * import: `<RecoveryPlanPanel shipmentId={id} />`. Shows the open plan (or the latest), with a link to all.
 */
export function RecoveryPlanPanel({ shipmentId }: { shipmentId: string }) {
  const t = useT("purser");
  const q = useShipmentExceptions(shipmentId);
  const canWrite = usePermission("trade:write");
  const [planning, setPlanning] = useState(false);
  if (q.isLoading) return <CardsSkeleton rows={1} />;
  if (q.error && isApiError(q.error, "costs_hidden")) return <HiddenForRole />;
  if (q.error) return <ErrorPanel error={q.error} onRetry={() => void q.refetch()} compact />;
  const latest = (q.data ?? []).find((e) => e.status === "open") ?? q.data?.[0];
  return (
    <section aria-label={t("exceptions.title")} className="overflow-hidden rounded-panel border border-hairline bg-panel">
      {latest ? (
        <RecoveryPlan shipmentId={shipmentId} exceptionId={latest.id} compact />
      ) : (
        <EmptyState title={t("exceptions.noneForShipment")} compact action={canWrite ? <Button size="sm" onClick={() => setPlanning(true)}>{t("exceptions.plan")}</Button> : undefined} />
      )}
      <ReplanDialog open={planning} onClose={() => setPlanning(false)} shipmentId={shipmentId} />
    </section>
  );
}
