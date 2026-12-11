// SHP-03e Load plan: per container the payload and volume against capacity, warnings, unassigned packages, print.
"use client";

import { useId } from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/cn";
import { ApiError } from "@/lib/api/core/errors";
import { useGenerateDocument } from "@/lib/api/documents/hooks";
import { useLoadPlan } from "@/lib/api/load-plan/hooks";
import { pctToRatio, warningTone } from "@/lib/api/load-plan/logic";
import type { ContainerLoad, LoadPlan, LoadWarningCode } from "@/lib/api/load-plan/types";
import { formatContainerNumber } from "@/lib/api/containers/iso6346";
import { formatDateTime, formatNumber } from "@/lib/format";
import { usePermission } from "@/lib/permissions";
import { toneDot, toneInk } from "@/lib/tone";
import { Button, EmptyState, Skeleton, useToast } from "@/components/ui";
import { IconRefresh } from "@/components/ui/icons";
import { OpsCard, errorCode, qty, useOpsErrorText, useOpsT } from "./shared";

/** A utilisation bar with its text on screen and as the meter's value text for screen readers. */
function Meter({ label, ratio, text, tone: kind }: { label: string; ratio: number; text: string; tone: "block" | "warn" | "action" }) {
  const pct = Math.max(0, Math.min(1, ratio));
  const tone = kind === "block" ? "bg-block" : kind === "warn" ? "bg-warn" : "bg-action";
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-[12px]">
        <span className="text-ink-4">{label}</span>
        <span className="tabular-nums text-ink-2">{text}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-sunken ring-1 ring-inset ring-hairline" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct * 100)} aria-valuetext={text}>
        <div className={cn("h-full rounded-full", tone)} style={{ width: `${Math.round(pct * 100)}%` }} />
      </div>
    </div>
  );
}

function WarningList({ codes, unassigned, label }: { codes: LoadWarningCode[]; unassigned: number; label: string }) {
  const t = useOpsT();
  if (!codes.length) return null;
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0" aria-label={label}>
      {codes.map((c) => (
        <li key={c} data-code={c} data-tone={warningTone(c)}>
          {/* Not StatusText: it never wraps (nowrap), and these sentences are long enough to widen the whole page on a phone. */}
          <span className={cn("flex items-start gap-1.5 text-[12.5px] font-medium", toneInk[warningTone(c)])}>
            <span aria-hidden="true" className={cn("mt-[6px] size-[7px] shrink-0 rounded-full", toneDot[warningTone(c)])} />
            <span className="min-w-0">{t(`loadPlan.warning.${c}`, { count: unassigned })}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function ContainerLoadCard({ c }: { c: ContainerLoad }) {
  const t = useOpsT();
  const payloadRatio = c.max_payload_kg ? pctToRatio(c.payload_utilisation_pct) : null;
  const volumeRatio = c.internal_volume_cbm && c.volume_cbm !== null ? pctToRatio(c.volume_utilisation_pct) : null;
  const pct = (v: string | null) => formatNumber(v ?? "0", 1);
  const used = qty({ value: c.gross_weight_kg, unit: "KGM" });
  const payloadText = c.max_payload_kg && c.payload_utilisation_pct !== null ? t("loadPlan.of", { used, capacity: qty({ value: c.max_payload_kg, unit: "KGM" }), pct: pct(c.payload_utilisation_pct) }) : used;
  const volumeText =
    c.volume_cbm === null
      ? t("loadPlan.volumeUnknown")
      : c.internal_volume_cbm && c.volume_utilisation_pct !== null
        ? t("loadPlan.of", { used: qty({ value: c.volume_cbm, unit: "MTQ" }), capacity: qty({ value: c.internal_volume_cbm, unit: "MTQ" }), pct: pct(c.volume_utilisation_pct) })
        : qty({ value: c.volume_cbm, unit: "MTQ" });
  // The bar's colour follows the backend's warnings, never a threshold of ours.
  const payloadTone = c.warnings.includes("over_payload") ? "block" : c.warnings.includes("near_payload") ? "warn" : "action";
  const volumeTone = c.warnings.includes("over_volume") ? "block" : "action";
  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-control border border-hairline p-3" data-testid="load-plan-container" data-number={c.container_number ?? ""}>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <h3 className="mono m-0 text-[14px] font-medium tracking-[0.02em]">{c.container_number ? formatContainerNumber(c.container_number) : t("loadPlan.numberNeeded")}</h3>
        <span className="mono text-[12.5px] text-ink-3">{c.size_type ?? t("loadPlan.typeUnknown")}</span>
        <span className="text-[12.5px] text-ink-4">{t("loadPlan.packages", { count: c.packages })}</span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {payloadRatio === null ? (
          <CapacityUnknown label={t("loadPlan.payload")} text={payloadText} />
        ) : (
          <Meter label={t("loadPlan.payload")} ratio={payloadRatio} text={payloadText} tone={payloadTone} />
        )}
        {volumeRatio === null ? (
          <CapacityUnknown label={t("loadPlan.volume")} text={volumeText} />
        ) : (
          <Meter label={t("loadPlan.volume")} ratio={volumeRatio} text={volumeText} tone={volumeTone} />
        )}
      </div>
      {c.capacity_source === "typical" && <p className="m-0 text-[12px] text-ink-4">{t("loadPlan.typicalHint")}</p>}

      <WarningList codes={c.warnings} unassigned={0} label={t("loadPlan.warnings")} />

      <div className="flex flex-col gap-1">
        <span className="text-[12px] text-ink-4">{t("loadPlan.lines")}</span>
        {c.lines.length ? (
          <ul className="m-0 flex list-none flex-col divide-y divide-hairline rounded-control border border-hairline p-0">
            {c.lines.map((l) => (
              <li key={l.line_id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-baseline gap-x-2 px-3 py-1.5 text-[12.5px]">
                <span className="mono text-ink-4">#{l.line_no}</span>
                <span className="truncate text-ink-2" title={l.description}>
                  {l.description}
                  {l.imdg_class && <span className="ms-1.5 text-ink-4">{t("loadPlan.dgClass", { imdg: l.imdg_class })}</span>}
                </span>
                <span className="whitespace-nowrap tabular-nums text-ink">
                  {t("loadPlan.linePackages", { count: l.packages })}
                  <span className="text-ink-4"> · {qty({ value: l.gross_weight_kg, unit: "KGM" })}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 text-[12.5px] text-ink-4">{t("loadPlan.noLines")}</p>
        )}
      </div>
    </li>
  );
}

function CapacityUnknown({ label, text }: { label: string; text: string }) {
  const t = useOpsT();
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-[12px]">
        <span className="text-ink-4">{label}</span>
        <span className="tabular-nums text-ink-2">{text}</span>
      </div>
      <span className="text-[12px] text-ink-4">{t("loadPlan.capacityUnknown")}</span>
    </div>
  );
}

/** The warnings that belong to the whole shipment (no container): packages not in a container and the like. */
function shipmentCodes(plan: LoadPlan): LoadWarningCode[] {
  const codes = new Set<LoadWarningCode>(plan.warnings.filter((w) => w.container_id === null).map((w) => w.code));
  if (plan.unassigned_packages > 0) codes.add("unassigned_packages");
  else codes.delete("unassigned_packages");
  return [...codes];
}

export function LoadPlanPanel({ shipmentId }: { shipmentId: string }) {
  const t = useOpsT();
  const router = useRouter();
  const toast = useToast();
  const errorText = useOpsErrorText();
  const plan = useLoadPlan(shipmentId);
  const generate = useGenerateDocument();
  const canDraft = usePermission("documents:write");
  const hintId = useId();
  const loaded = !!plan.data;
  const hasPackingList = plan.data?.packing_list_id != null;

  const print = async () => {
    try {
      const gen = await generate.mutateAsync({ type: "CLP", shipment_id: shipmentId, ai_assist: false });
      toast(t("loadPlan.printed", { number: gen.doc_number }), { tone: "ok" });
      router.push(`/documents/${gen.document_id}/edit`);
    } catch (e) {
      toast(t("loadPlan.printFailed"), { tone: "block", description: errorCode(e) === "no_packing_list" ? t("loadPlan.printSaveFirst") : errorText(e) });
    }
  };

  const printButton = canDraft ? (
    <span className="inline-flex flex-col items-end gap-1">
      <Button size="sm" variant="secondary" onClick={print} loading={generate.isPending} disabled={!hasPackingList} aria-describedby={loaded && !hasPackingList ? hintId : undefined}>
        {t("loadPlan.print")}
      </Button>
      {loaded && !hasPackingList && (
        <span id={hintId} className="text-[12px] text-ink-4">
          {t("loadPlan.printSaveFirst")}
        </span>
      )}
    </span>
  ) : null;

  const forbidden = plan.error instanceof ApiError && plan.error.kind === "forbidden";
  const data = plan.data;
  const level = data ? shipmentCodes(data) : [];

  return (
    <OpsCard id="load-plan" title={t("loadPlan.title")} meta={data ? t("loadPlan.generatedAt", { time: formatDateTime(data.generated_at) }) : undefined} actions={printButton} data-testid="load-plan-panel">
      {plan.isPending ? (
        <div role="status" aria-label={t("loadPlan.loading")} className="flex flex-col gap-3">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : plan.error ? (
        <div role="alert" className="flex flex-col items-start gap-3">
          <p className="m-0 text-ink-3">{forbidden ? t("loadPlan.noAccess") : t("loadPlan.loadFailed")}</p>
          {!forbidden && (
            <Button onClick={() => plan.refetch()} icon={<IconRefresh size={14} />}>
              {t("actions.retry")}
            </Button>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <WarningList codes={level} unassigned={data!.unassigned_packages} label={t("loadPlan.shipmentWarnings")} />
          {data!.containers.length ? (
            <ul className="m-0 grid list-none gap-3 p-0 lg:grid-cols-2">
              {data!.containers.map((c) => (
                <ContainerLoadCard key={c.container_id} c={c} />
              ))}
            </ul>
          ) : (
            <EmptyState title={t("loadPlan.emptyTitle")} drawing="ship" compact>
              {t("loadPlan.emptyBody")}
            </EmptyState>
          )}
        </div>
      )}
    </OpsCard>
  );
}
