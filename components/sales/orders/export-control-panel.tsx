"use client";

/**
 * Export control on a sales order (BE #116): one row per line × control list with what is missing, and the way to
 * resolve it. Shown only when something is not cleared or a decision exists. `attention` bumps when confirming was
 * refused with 409 `export_control_unresolved`: the panel scrolls into view and marks the lines the server listed.
 */
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { Button, Callout, Pill, Skeleton } from "@/components/ui";
import { ErrorPanel } from "@/components/patterns";
import type { Tone } from "@/lib/api/core/types";
import { useExportLicences, useExportRegimes, isOrderStatus, panelVisible, problemKey, useOrderExportControl, type ExportControlLine, type UnresolvedProblem } from "@/lib/api/export-controls";
import type { SalesOrder } from "@/lib/api/sales";
import { Section, useSalesAccess, useSalesT, useSalesTx } from "../shared";
import { ExportControlDialog } from "./export-control-dialog";

const TONE: Record<string, Tone> = { ok: "ok", needs_classification: "warn", needs_decision: "warn", licence_insufficient: "block", catch_all_flagged: "block" };

export function ExportControlPanel({ so, problems, attention, onClear }: { so: SalesOrder; problems: UnresolvedProblem[] | null; attention: number; /** The order is clear, or a decision was saved: forget the 409 from the last confirm. */ onClear?: () => void }) {
  const t = useSalesT();
  const tx = useSalesTx();
  const access = useSalesAccess();
  const status = useOrderExportControl(so.id, so.status !== "cancelled");
  const regimes = useExportRegimes();
  const licences = useExportLicences({});
  const licenceNo = (id: string | null) => licences.items.find((l) => l.id === id)?.number ?? "";
  const [deciding, setDeciding] = useState<ExportControlLine | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  const ok = status.data?.ok === true;
  useEffect(() => {
    if (ok && problems) onClear?.();
  }, [ok, problems, onClear]);

  useEffect(() => {
    if (!attention) return;
    ref.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    ref.current?.focus({ preventScroll: true });
  }, [attention]);

  if (status.isLoading) return <Skeleton className="h-24 w-full" />;
  if (status.error) return <ErrorPanel error={status.error} onRetry={() => void status.refetch()} />;
  const data = status.data;
  if (!data || !panelVisible(data)) return null;

  const flagged = new Set((problems ?? []).map(problemKey));
  const regimeName = (code: string) => regimes.data?.find((r) => r.code === code)?.name ?? code.toUpperCase();
  const statusText = (s: string) => tx(`exportControl.status.${isOrderStatus(s) ? s : "unknown"}`);
  const canWrite = access.canWrite && !so.archived_at;
  const canOverride = access.canDecide && !so.archived_at;

  return (
    <div ref={ref} tabIndex={-1} id="export-control-panel" data-testid="export-control-panel" data-attention={attention ? "true" : undefined} className={cn("rounded-card outline-none", attention ? "ring-2 ring-block" : undefined)}>
      <Section id="export-control" title={t("exportControl.title")} description={t("exportControl.subtitle")}>
        {problems && (
          <Callout tone="block" title={t("exportControl.blockedTitle")} className="mb-3">
            {problems.length === 0 ? (
              t("exportControl.blockedGeneric")
            ) : (
              <>
                {t("exportControl.blockedBody")}
                <ul className="m-0 mt-1 list-disc ps-5">
                  {problems.map((p) => (
                    <li key={problemKey(p)}>{t("exportControl.blockedLine", { n: p.line_no, regime: regimeName(p.regime), status: statusText(p.status) })}</li>
                  ))}
                </ul>
              </>
            )}
          </Callout>
        )}
        {!canWrite && !canOverride && <p className="m-0 mb-2 text-[12.5px] text-ink-4">{t("exportControl.noDecideAccess")}</p>}
        <ul className="m-0 flex list-none flex-col divide-y divide-line-soft p-0">
          {data.lines.map((l) => {
            const bad = flagged.has(problemKey(l));
            const description = so.lines.find((x) => x.id === l.line_id)?.description ?? "";
            return (
              <li key={`${l.line_id}:${l.regime}`} data-testid="export-control-row" data-status={l.status} data-flagged={bad ? "true" : undefined} className={cn("flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5 text-[13px]", bad && "-mx-2 rounded-control bg-block-tint/60 px-2")}>
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="font-medium">
                    {t("exportControl.line", { n: l.line_no })} · {description}
                  </span>
                  <span className="text-ink-3">
                    {regimeName(l.regime)}
                    {l.code ? ` ${l.code}` : l.not_listed ? ` · ${t("exportControl.dialog.notListed")}` : ""}
                  </span>
                  {l.decision && (
                    <span className="text-[12.5px] text-ink-4">
                      {l.decision.licence_required ? t("exportControl.decision.licence", { number: licenceNo(l.decision.licence_id) }) : l.not_listed ? t("exportControl.decision.catchAll") : t("exportControl.decision.noLicence", { reason: l.decision.reason ?? "" })}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  <Pill tone={TONE[l.status] ?? "warn"}>{statusText(l.status)}</Pill>
                  {l.status === "needs_classification" ? (
                    l.product_id && (
                      <Link href={`/products/${l.product_id}?tab=exportControl`} className="text-[13px] font-medium text-action hover:underline">
                        {t("exportControl.actions.classify")}
                      </Link>
                    )
                  ) : (
                    <Button size="sm" variant={l.status === "ok" ? "ghost" : "secondary"} disabled={!canWrite && !(canOverride && l.status === "catch_all_flagged")} onClick={() => setDeciding(l)}>
                      {l.status === "ok" ? t("exportControl.actions.change") : t("exportControl.actions.decide")}
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </Section>
      {deciding && <ExportControlDialog orderId={so.id} line={deciding} regimeName={regimeName(deciding.regime)} country={data.destination_country} endUserId={data.end_user_id} canDecide={access.canDecide} canWrite={canWrite} onSaved={onClear} onClose={() => setDeciding(null)} />}
    </div>
  );
}
