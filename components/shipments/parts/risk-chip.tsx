"use client";

// Risk chip: the level as colour + word, the lead reason as text; the popover lists every reason by severity.
import { cn } from "@/lib/cn";
import { Popover } from "@/components/ui";
import { formatRelative } from "@/lib/format";
import { toneDot } from "@/lib/tone";
import type { RiskLevel, RiskReason } from "@/lib/api/shipments";
import { RISK_TONE } from "@/lib/api/shipments/logic";
import { useShipLabels, useShipT } from "../i18n";

const CHIP: Record<RiskLevel, string> = {
  blocking: "border-block-line bg-block-tint text-block-ink",
  watch: "border-warn-line bg-warn-tint text-warn-ink",
  on_track: "border-ok-line bg-ok-tint text-ok-ink",
};

export function RiskDot({ level, className }: { level: RiskLevel; className?: string }) {
  return <span aria-hidden="true" className={cn("inline-block size-[7px] shrink-0 rounded-full", toneDot[RISK_TONE[level]], level === "blocking" && "animate-live", className)} />;
}

/**
 * `variant="chip"` (record header): pill + popover with every reason. `variant="inline"` (list rows): dot + the
 * lead reason, truncated, with the rest in the popover.
 */
export function RiskChip({ level, reasons, refLabel, computedAt, variant = "chip", className }: { level: RiskLevel; reasons: readonly RiskReason[]; refLabel?: string; computedAt?: string | null; variant?: "chip" | "inline"; className?: string }) {
  const t = useShipT();
  const L = useShipLabels();
  const lead = reasons[0]?.message ?? null;
  const label = L.risk(level);
  const body = (
    <div className="flex w-[300px] max-w-full flex-col gap-2">
      <div className="text-[12px] font-semibold text-ink-3">{refLabel ? t("risk.reasonsTitle", { ref: refLabel }) : t("risk.reasons")}</div>
      {reasons.length === 0 ? (
        <p className="m-0 text-[13px] text-ink-3">{t("risk.none")}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {reasons.map((r) => (
            <li key={r.code + r.message} className="flex items-start gap-2 text-[13px] leading-5 text-ink-2">
              <RiskDot level={r.severity} className="mt-[7px]" />
              <span>{r.message}</span>
            </li>
          ))}
        </ul>
      )}
      {computedAt && (
        <div suppressHydrationWarning className="border-t border-hairline pt-2 text-[11.5px] text-ink-4">
          {t("risk.computed", { when: formatRelative(computedAt) })}
        </div>
      )}
    </div>
  );

  if (variant === "inline") {
    if (level === "on_track" && !lead)
      return (
        <span className={cn("inline-flex items-center gap-1.5 text-[12.5px] text-ink-4", className)}>
          <RiskDot level={level} />
          {label}
        </span>
      );
    return (
      <Popover
        label={label}
        trigger={
          <button type="button" className={cn("press inline-flex min-h-6 min-w-0 max-w-full items-center gap-1.5 rounded-sm text-start text-[12.5px] hover:text-ink touch:min-h-11", level === "blocking" ? "text-block-ink" : level === "watch" ? "text-warn-ink" : "text-ink-3", className)}>
            <RiskDot level={level} />
            <span className="truncate">{lead ?? label}</span>
            {reasons.length > 1 && <span className="shrink-0 text-[11.5px] text-ink-4">{t("risk.more", { count: reasons.length - 1 })}</span>}
          </button>
        }
      >
        {body}
      </Popover>
    );
  }

  return (
    <Popover
      label={label}
      trigger={
        <button type="button" className={cn("press inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[12px] font-semibold touch:min-h-11 touch:min-w-11", "hit-y", CHIP[level], className)}>
          <RiskDot level={level} />
          {label}
          {reasons.length > 0 && <span className="font-normal">· {reasons.length}</span>}
        </button>
      }
    >
      {body}
    </Popover>
  );
}
