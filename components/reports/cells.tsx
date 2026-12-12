"use client";

/**
 * One cell of a report, rendered by its column type (module spec O, "Cell rendering by ColumnType"): references
 * as mono chips, parties with flags, deadlines with a tone, money in tabular figures with the ISO code muted,
 * percentages from exact ratio strings, tracks as four labelled lanes. `null` reads "Not stated".
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import {
  formatCountdown,
  formatDateTime,
  formatDecimal,
  formatMoney,
  formatQuantity,
} from "@/lib/format";
import { Avatar, initialsOf } from "@/components/ui/primitives";
import { Flag } from "@/components/ui/display";
import { NotStated, StatusText } from "@/components/patterns";
import { IconCheck } from "@/components/ui/icons";
import {
  deadlineState,
  isNegative,
  mulAmount,
  type ColumnTotal,
  type ReportCellValue,
  type ReportColumn,
  type ReportKey,
  type ReportRow,
  type TrackCell,
  type TrackState,
} from "@/lib/api/reports";
import type { Money, Quantity, Tone } from "@/lib/api/core/types";
import {
  codeTone,
  countryName,
  formatDay,
  useReportsT,
  type ReportLabels,
} from "./context";

export const isMoney = (v: unknown): v is Money =>
  !!v && typeof v === "object" && "amount" in v && "currency" in v;
export const isQuantity = (v: unknown): v is Quantity =>
  !!v && typeof v === "object" && "value" in v && "unit" in v;
const isNamed = (
  v: unknown,
): v is { id: string; name: string; country?: string } =>
  !!v && typeof v === "object" && "name" in v && "id" in v;
const isTracks = (v: unknown): v is TrackCell =>
  !!v && typeof v === "object" && "ops" in v && "regulatory" in v;

/** Columns that read as numbers: right-aligned, tabular. */
export function isNumericColumn(col: Pick<ReportColumn, "type">): boolean {
  return [
    "money",
    "money_base",
    "quantity",
    "number",
    "days",
    "percent",
  ].includes(col.type);
}

/** Deadline warn/block thresholds in days: licences look further ahead. */
export function deadlineWindow(reportKey: ReportKey): [number, number] {
  return reportKey === "licences" ? [90, 30] : [30, 7];
}

/** "0.4523" → "45.2%": the ratio is shifted exactly, then formatted (no float maths on the figure). */
export function formatRatio(v: string, decimals = 1): string {
  const pct = mulAmount(v, "100", decimals);
  return `${formatDecimal(pct, decimals)}%`;
}

export function moneyText(m: Money, opts: { code?: boolean } = {}): string {
  if (m.amount === null || m.amount === undefined) return "";
  return formatMoney(m as Money & { amount: string }, {
    display: opts.code ? "code" : undefined,
    negative: "parens",
  });
}

const TRACK_TONE: Record<TrackState, string> = {
  done: "bg-ok",
  active: "bg-action",
  waiting: "bg-warn",
  blocked: "bg-block",
  not_started: "bg-line",
};

function Tracks({ value }: { value: TrackCell }) {
  const { tl } = useReportsT();
  const lanes = (["ops", "documents", "money", "regulatory"] as const).map(
    (k) => ({ k, state: value[k] }),
  );
  const label = lanes
    .map(
      (l) =>
        `${tl(`viewer.lanes.${l.k}`)}: ${tl(`viewer.trackState.${l.state}`)}`,
    )
    .join(", ");
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className="inline-flex items-center gap-[3px]"
    >
      {lanes.map((l) => (
        <span
          key={l.k}
          aria-hidden="true"
          className={cn("h-1.5 w-4 rounded-full", TRACK_TONE[l.state])}
        />
      ))}
    </span>
  );
}

const DEADLINE_INK: Record<Tone, string> = {
  block: "text-block-ink",
  warn: "text-warn-ink",
  ok: "text-ok-ink",
  neutral: "text-ink-4",
  info: "text-ink-4",
} as Record<Tone, string>;

function Deadline({
  value,
  today,
  now,
  reportKey,
  muted,
}: {
  value: string;
  today: string;
  now: number;
  reportKey: ReportKey;
  muted?: boolean;
}) {
  const { tl } = useReportsT();
  if (value.includes("T")) {
    const c = formatCountdown(value, now);
    return (
      <span className="inline-flex flex-col leading-tight">
        <span dir="ltr" className="tabular-nums text-ink-2">
          {formatDateTime(value)}
        </span>
        <span
          dir="ltr"
          className={cn(
            "text-[11.5px] font-medium tabular-nums",
            muted ? "text-ink-4" : DEADLINE_INK[c.tone],
          )}
        >
          {c.missed
            ? tl("viewer.missed", { when: c.text })
            : tl("viewer.inTime", { when: c.text })}
        </span>
      </span>
    );
  }
  const [warn, block] = deadlineWindow(reportKey);
  const s = deadlineState(value, today, warn, block);
  return (
    <span className="inline-flex flex-col leading-tight">
      <span dir="ltr" className="tabular-nums text-ink-2">
        {formatDay(value)}
      </span>
      {!muted && s.days <= warn && (
        <span
          dir="ltr"
          className={cn(
            "text-[11.5px] font-medium tabular-nums",
            DEADLINE_INK[s.tone],
          )}
        >
          {s.days < 0
            ? tl("viewer.late", { count: -s.days })
            : s.days === 0
              ? tl("viewer.today")
              : tl("viewer.left", { count: s.days })}
        </span>
      )}
    </span>
  );
}

export interface CellProps {
  col: ReportColumn;
  value: ReportCellValue | undefined;
  row?: ReportRow;
  reportKey: ReportKey;
  labels: ReportLabels;
  today: string;
  now: number;
  /** The pinned reference opens the row's record. */
  link?: boolean;
}

/** Status columns that hold a state (the rest of the code columns are kinds). */
const STATE_COLUMNS = new Set(["status", "phase", "realisation", "proceeds"]);

/** Statuses that end a deadline (a met obligation is not "late"). */
const CLOSED = new Set([
  "realised",
  "credited",
  "eo_fulfilled",
  "redeemed",
  "fully_utilised",
  "expired",
  "lapsed",
  "closed",
  "obligation_fulfilled",
  "closure_applied",
  "cancelled",
]);

export function ReportCell({
  col,
  value,
  row,
  reportKey,
  labels,
  today,
  now,
  link,
}: CellProps): ReactNode {
  const { tl } = useReportsT();
  if (value === null || value === undefined || value === "")
    return <NotStated className="text-[12.5px]" />;
  switch (col.type) {
    case "ref": {
      const text = String(value);
      return link && row?.href ? (
        <Link
          href={row.href}
          className="hit-y mono rounded-[4px] text-[12.5px] font-medium text-ink hover:text-action hover:underline focus-visible:outline-2 focus-visible:outline-action"
          aria-label={tl("viewer.openRecord", { ref: text })}
        >
          {text}
        </Link>
      ) : (
        <span className="mono text-[12.5px] text-ink-2">{text}</span>
      );
    }
    case "party":
      if (!isNamed(value)) return String(value);
      return (
        <span className="inline-flex min-w-0 items-center gap-2">
          {value.country ? <Flag country={value.country} size={14} /> : null}
          <span className="truncate text-ink">{value.name}</span>
        </span>
      );
    case "person":
      if (!isNamed(value)) return String(value);
      return (
        <span className="inline-flex min-w-0 items-center gap-2">
          <Avatar
            size="xs"
            initials={initialsOf(value.name)}
            name={value.name}
          />
          <span className="truncate text-ink-2">{value.name}</span>
        </span>
      );
    case "country":
      return (
        <span className="inline-flex min-w-0 items-center gap-2">
          <Flag country={String(value)} size={14} />
          <span className="truncate text-ink-2">
            {countryName(String(value))}
          </span>
        </span>
      );
    case "port":
      return (
        <span className="mono text-[12.5px] text-ink-2" title={String(value)}>
          {String(value)}
        </span>
      );
    case "date":
      return (
        <span dir="ltr" className="tabular-nums text-ink-2">
          {formatDay(String(value))}
        </span>
      );
    case "datetime":
      return (
        <span dir="ltr" className="tabular-nums text-ink-2">
          {formatDateTime(String(value))}
        </span>
      );
    case "deadline": {
      const status = row?.cells.status;
      return (
        <Deadline
          value={String(value)}
          today={today}
          now={now}
          reportKey={reportKey}
          muted={typeof status === "string" && CLOSED.has(status)}
        />
      );
    }
    case "money":
    case "money_base": {
      if (!isMoney(value) || value.amount === null)
        return <NotStated className="text-[12.5px]" />;
      return (
        <span
          dir="ltr"
          className={cn(
            "tabular-nums",
            isNegative(value.amount)
              ? "text-block-ink"
              : /^0(\.0+)?$/.test(value.amount)
                ? "text-ink-4"
                : "text-ink",
          )}
        >
          {formatMoney(value as Money & { amount: string }, {
            display: "code",
            negative: "parens",
          }).replace(` ${value.currency}`, "")}
          <span className="ms-1 text-[11px] text-ink-3">{value.currency}</span>
        </span>
      );
    }
    case "quantity":
      return isQuantity(value) ? (
        <span dir="ltr" className="tabular-nums text-ink">
          {formatQuantity(value)}
        </span>
      ) : (
        String(value)
      );
    case "number":
      return (
        <span dir="ltr" className="tabular-nums text-ink">
          {formatDecimal(
            String(value),
            String(value).includes(".") ? undefined : 0,
          )}
        </span>
      );
    case "days": {
      const n = Number(value);
      return (
        <span
          dir="ltr"
          className={cn(
            "tabular-nums",
            n > 0 && col.key === "delay_days" ? "text-warn-ink" : "text-ink",
          )}
        >
          {tl("viewer.days", { count: n })}
        </span>
      );
    }
    case "percent":
      return (
        <span
          dir="ltr"
          className={cn(
            "tabular-nums",
            isNegative(String(value)) ? "text-block-ink" : "text-ink",
          )}
        >
          {formatRatio(String(value))}
        </span>
      );
    case "status": {
      const code = String(value);
      // Kinds (document type, scheme, mode, driver) read as plain words; states carry a dot and a tone.
      if (!STATE_COLUMNS.has(col.key))
        return <span className="text-ink-2">{labels.code(col.key, code)}</span>;
      return (
        <StatusText tone={codeTone(code, reportKey)}>
          {labels.code(col.key, code)}
        </StatusText>
      );
    }
    case "tracks":
      return isTracks(value) ? <Tracks value={value} /> : null;
    case "boolean":
      return value ? (
        <span className="inline-flex items-center text-ok-ink">
          <IconCheck size={15} />
          <span className="sr-only">{tl("viewer.yes")}</span>
        </span>
      ) : (
        <span className="text-ink-5">
          <span aria-hidden="true">—</span>
          <span className="sr-only">{tl("viewer.no")}</span>
        </span>
      );
    default:
      if (isNamed(value)) return <span className="truncate">{value.name}</span>;
      if (
        col.key === "lane" ||
        col.key === "carrier" ||
        col.key === "forwarder" ||
        col.key === "product" ||
        col.key === "bank"
      )
        return <span className="text-ink-2">{String(value)}</span>;
      return (
        <span className="text-ink-2">
          {labels.code(col.key, String(value))}
        </span>
      );
  }
}

/** A total cell: money per currency stacked (never converted), quantities per unit, counts and numbers. */
export function TotalCell({
  total,
  col,
  align = "end",
}: {
  total: ColumnTotal | undefined;
  col: ReportColumn;
  align?: "start" | "end";
}) {
  const { tl } = useReportsT();
  if (!total) return null;
  if (total.kind === "count")
    return (
      <span dir="ltr" className="tabular-nums font-semibold text-ink">
        {total.value}
      </span>
    );
  if (total.kind === "number") {
    if (col.type === "percent")
      return (
        <span dir="ltr" className="tabular-nums font-semibold text-ink">
          {formatRatio(total.value)}
        </span>
      );
    if (col.type === "days")
      return (
        <span dir="ltr" className="tabular-nums font-semibold text-ink">
          {tl("viewer.days", { count: Number(total.value) })}
        </span>
      );
    return (
      <span dir="ltr" className="tabular-nums font-semibold text-ink">
        {formatDecimal(total.value, total.value.includes(".") ? 1 : 0)}
      </span>
    );
  }
  const values = total.values as (Money | Quantity)[];
  if (!values.length) return null;
  return (
    <span
      className={cn(
        "inline-flex flex-col gap-0.5",
        align === "end" ? "items-end" : "items-start",
      )}
    >
      {values.map((v, i) => (
        <span key={i} dir="ltr" className="tabular-nums font-semibold text-ink">
          {isMoney(v) ? (
            <>
              {moneyText(v, { code: true }).replace(` ${v.currency}`, "")}
              <span className="ms-1 text-[11px] font-normal text-ink-3">
                {v.currency}
              </span>
            </>
          ) : (
            formatQuantity(v as Quantity)
          )}
        </span>
      ))}
    </span>
  );
}
