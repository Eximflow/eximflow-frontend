"use client";

/**
 * Shared pieces of the shipment-ops screens (Group H: SHP-03d/03e, 06–14, 20): the translator, the shipment's
 * If-Match, the 412 flow for sub-resource writes, error copy by code, times in the port's zone, section cards,
 * load bars and the tab page frame.
 */
import { useCallback, useContext, useState, type ReactNode } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { useT, type T } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { ApiError, isConflictError } from "@/lib/api/core/errors";
import { etagFor, versionOf } from "@/lib/api/core/etag";
import { formatInZones, formatQuantity, formatZoneName } from "@/lib/format";
import { unitLabel } from "@/components/ui/lib/money";
import { getLocaleContext } from "@/lib/locale-context";
import { cn } from "@/lib/cn";
import { usePermission } from "@/lib/permissions";
import { useShipmentOpsEtag } from "@/lib/api/shipment-ops/hooks";
import { useShipmentFacts, type ShipmentFacts } from "@/lib/api/shipment-ops/facts";
import type { CutoffKind } from "@/lib/api/bookings";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { ShipmentRecordContext } from "@/components/shipments/record/context";
import { ErrorPanel } from "@/components/patterns";
import { Button, Callout, Dialog, Skeleton, type MenuEntry } from "@/components/ui";
import { IconArrowLeft } from "@/components/ui/icons";

export type OpsT = T<"shipment-ops">;

export function useOpsT(): OpsT {
  return useT("shipment-ops");
}

/* ------------------------------------------------------------------ If-Match and conflicts */

/** The shipment's current ETag: the newer of the loaded record's version and the last write made here. */
export function useShipmentIfMatch(facts: Pick<ShipmentFacts, "id" | "version"> | undefined): () => string | undefined {
  const latest = useShipmentOpsEtag(facts?.id ?? "");
  return useCallback(() => {
    if (!facts) return undefined;
    const v = Math.max(facts.version, versionOf(latest) ?? 0);
    return etagFor(v);
  }, [facts, latest]);
}

interface Pending {
  run: (ifMatch: string | undefined) => Promise<unknown>;
  serverVersion: number | null;
}

/**
 * Runs a sub-resource write with the shipment's If-Match. A 412 (someone else changed the shipment) opens a
 * dialog that reloads the shipment and offers the same change again on top of the new version.
 */
export function useOpsWrite(facts: ShipmentFacts | undefined, onResolved?: () => void) {
  const t = useOpsT();
  const qc = useQueryClient();
  const ifMatch = useShipmentIfMatch(facts);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);

  const run = useCallback(
    async <R,>(fn: (ifMatch: string | undefined) => Promise<R>, previousEtag?: string | null): Promise<R | undefined> => {
      try {
        return await fn(previousEtag ?? ifMatch());
      } catch (err) {
        if (isConflictError(err)) {
          setPending({ run: fn, serverVersion: err.serverVersion });
          return undefined;
        }
        throw err;
      }
    },
    [ifMatch],
  );

  const reload = async () => {
    await qc.invalidateQueries({ queryKey: ["shipments"] });
  };

  const dialog = (
    <Dialog
      open={!!pending}
      onClose={() => setPending(null)}
      size="sm"
      dismissible={!busy}
      title={t("conflict.title")}
      description={t("conflict.body")}
      footer={
        <>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={async () => {
              await reload();
              setPending(null);
              onResolved?.();
            }}
          >
            {t("conflict.discard")}
          </Button>
          <Button
            variant="primary"
            loading={busy}
            onClick={async () => {
              if (!pending) return;
              setBusy(true);
              try {
                await reload();
                const fresh = pending.serverVersion ?? versionOf(ifMatch()) ?? 0;
                await pending.run(etagFor(fresh));
                setPending(null);
                onResolved?.();
              } catch (err) {
                if (isConflictError(err)) setPending({ ...pending, serverVersion: err.serverVersion });
              } finally {
                setBusy(false);
              }
            }}
          >
            {t("conflict.apply")}
          </Button>
        </>
      }
    >
      {pending?.serverVersion ? <p className="m-0 px-5 pb-2 text-[13px] text-ink-4">{t("conflict.version", { version: pending.serverVersion })}</p> : null}
    </Dialog>
  );

  return { run, ifMatch, dialog };
}

/* ------------------------------------------------------------------ error copy */

const CODES = [
  "booking_cancelled",
  "booking_not_current",
  "booking_dead",
  "already_sailed",
  "rollover_unchanged",
  "container_exists",
  "container_number_required",
  "subject_archived",
  "over_allocated",
  "packing_list_final",
  "packing_list_empty",
  "packing_list_inconsistent",
  "line_not_found",
  "container_not_found",
  "illegal_transition",
  "transport_document_issued",
  "transport_document_number_taken",
  "number_required",
  "no_forwarder",
  "no_forwarder_contact",
  "si_not_drafted",
  "si_document_wrong",
  "first_contact_unconfirmed",
  "dg_declaration_incomplete",
  "dg_declaration_final",
  "vgm_required",
  "vgm_tare_required",
  "vgm_cargo_required",
  "vgm_sum_mismatch",
  "vgm_not_above_tare",
  "vgm_exceeds_max_gross",
] as const;
type Code = (typeof CODES)[number];

export function errorCode(err: unknown): string | undefined {
  if (!(err instanceof ApiError)) return undefined;
  return err.code ?? (typeof err.problem.details?.code === "string" ? (err.problem.details.code as string) : undefined);
}

export function errorDetails(err: unknown): Record<string, unknown> {
  return err instanceof ApiError ? ((err.problem.details as Record<string, unknown> | undefined) ?? {}) : {};
}

/** Our copy for the codes the shipment-ops endpoints answer, else the common catalogue's. */
export function useOpsErrorText(): (err: unknown) => string {
  const t = useOpsT();
  const common = useErrorText();
  return useCallback(
    (err: unknown) => {
      const code = errorCode(err);
      if (code && (CODES as readonly string[]).includes(code)) {
        const d = errorDetails(err);
        if (code === "over_allocated") {
          return t("container.overAllocated", { line: String(d.line_no ?? ""), available: String(d.available ?? ""), allocated: String(d.allocated ?? ""), what: String(d.what ?? "") });
        }
        if (code === "vgm_sum_mismatch") return t("vgm.error.vgm_sum_mismatch", { computed: String(d.computed ?? "") });
        if (code.startsWith("vgm_")) return t(`vgm.error.${code as Exclude<Code, "vgm_sum_mismatch"> & `vgm_${string}`}`);
        if (code === "container_number_required") return t("vgm.error.container_number_required");
        if (code === "container_exists") return t("container.number.container_exists");
        return t(`errors.${code as Exclude<Code, `vgm_${string}` | "container_number_required" | "container_exists" | "over_allocated">}`);
      }
      return common(err);
    },
    [t, common],
  );
}

/* ------------------------------------------------------------------ quantities */

/** "15600.0000" → "15600", "10.5000" → "10.5" (integers untouched). */
export function trimZeros(v: string | null | undefined): string {
  if (!v) return "";
  return v.includes(".") ? v.replace(/\.?0+$/, "") : v;
}

/** A quantity with its unit as people write it ("15,600 kg", "17.6 m³"); the API's 4 places trimmed. */
export function qty(q: { value: string; unit: string }, opts: { decimals?: number } = {}): string {
  return formatQuantity({ value: opts.decimals === undefined ? trimZeros(q.value) || "0" : q.value, unit: unitLabel(q.unit) }, opts);
}

/* ------------------------------------------------------------------ times in the port's zone */

/** "1 Dec, 18:00 IST" in the place's zone, with the viewer's time under it when the zones differ. */
export function ZonedTime({ at, zone, className, inline }: { at: string; zone: string; className?: string; inline?: boolean }) {
  const z = formatInZones(at, zone);
  const viewerZone = getLocaleContext().timeZone;
  const label = z.same ? z.place : `${z.place} · ${z.viewer}`;
  if (inline)
    return (
      <time dateTime={at} suppressHydrationWarning className={cn("tabular-nums", className)} title={label}>
        {z.place}
        {!z.same && <span className="text-ink-4"> · {z.viewer}</span>}
      </time>
    );
  return (
    <time dateTime={at} suppressHydrationWarning className={cn("flex flex-col tabular-nums", className)} aria-label={label}>
      <span>{z.place}</span>
      {!z.same && (
        <span className="text-[12px] text-ink-4" title={formatZoneName(viewerZone, at)}>
          {z.viewer}
        </span>
      )}
    </time>
  );
}

/* ------------------------------------------------------------------ layout bits */

/** A section card: heading row (title, meta, actions) and its body. */
export function OpsCard({ title, eyebrow, meta, actions, children, className, bodyClassName, id, ...rest }: { title: ReactNode; eyebrow?: ReactNode; meta?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; bodyClassName?: string; id?: string; "data-testid"?: string }) {
  return (
    <section aria-labelledby={id ? `${id}-title` : undefined} className={cn("min-w-0 rounded-card border border-hairline bg-panel shadow-raise", className)} {...rest}>
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-hairline px-4 py-3 md:px-5">
        <div className="flex min-w-0 flex-col">
          {eyebrow && <span className="eyebrow text-ink-4">{eyebrow}</span>}
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5">
            <h2 id={id ? `${id}-title` : undefined} className="m-0 text-heading font-semibold">
              {title}
            </h2>
            {meta && <span className="text-[13px] text-ink-4">{meta}</span>}
          </div>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-1.5">{actions}</div>}
      </header>
      <div className={bodyClassName ?? "px-4 py-4 md:px-5"}>{children}</div>
    </section>
  );
}

/** A thin utilisation bar: tone follows the ratio (warn above 90 %, block above 100 %). */
export function LoadBar({ ratio, label, value, className }: { ratio: number | null; label: string; value: ReactNode; className?: string }) {
  const pct = ratio === null ? 0 : Math.max(0, Math.min(1, ratio));
  const tone = ratio === null ? "bg-ink-6" : ratio > 1 ? "bg-block" : ratio > 0.9 ? "bg-warn" : "bg-action";
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <div className="flex items-baseline justify-between gap-2 text-[12px]">
        <span className="text-ink-4">{label}</span>
        <span className="tabular-nums text-ink-2">{value}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-sunken ring-1 ring-inset ring-hairline" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct * 100)}>
        <div className={cn("h-full rounded-full transition-[width] duration-300 ease-(--ease-out-expo)", tone)} style={{ width: `${Math.round(pct * 100)}%` }} />
      </div>
    </div>
  );
}

/** A step indicator (transport document Draft → Approved → Issued → Released). */
function StepDot({ i, done, on }: { i: number; done: boolean; on: boolean }) {
  return (
    <span className={cn("flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums", done ? "bg-ok text-on-status" : on ? "bg-action text-on-action" : "border border-line bg-panel text-ink-4")}>
      {done ? (
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true">
          <path d="M20 6 9 17l-5-5" />
        </svg>
      ) : (
        i + 1
      )}
    </span>
  );
}

/** Numbered steps with done ticks. `vertical` suits narrow rails, where horizontal labels would wrap. */
export function Stepper({ steps, current, label, vertical }: { steps: string[]; current: number; label: string; vertical?: boolean }) {
  if (vertical)
    return (
      <ol aria-label={label} className="m-0 flex list-none flex-col p-0">
        {steps.map((s, i) => {
          const done = i < current;
          const on = i === current;
          return (
            <li key={s} aria-current={on ? "step" : undefined} className="grid grid-cols-[20px_minmax(0,1fr)] gap-x-3">
              <div className="flex flex-col items-center">
                <StepDot i={i} done={done} on={on} />
                {i < steps.length - 1 && <span className={cn("my-1 min-h-3 w-px flex-1", done ? "bg-ok" : "bg-line")} />}
              </div>
              <span className={cn("pb-3 text-[13px] leading-5", on ? "font-medium text-ink" : done ? "text-ink-3" : "text-ink-4", i === steps.length - 1 && "pb-0")}>{s}</span>
            </li>
          );
        })}
      </ol>
    );
  return (
    <ol aria-label={label} className="m-0 flex list-none items-start gap-0 p-0">
      {steps.map((s, i) => {
        const done = i < current;
        const on = i === current;
        return (
          <li key={s} aria-current={on ? "step" : undefined} className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div className="flex items-center">
              <StepDot i={i} done={done} on={on} />
              {i < steps.length - 1 && <span className={cn("mx-1.5 h-px flex-1", done ? "bg-ok" : "bg-line")} />}
            </div>
            <span className={cn("pe-2 text-[12px] leading-4", on ? "font-medium text-ink" : done ? "text-ink-3" : "text-ink-4")}>{s}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** "Label: value" facts in a responsive grid with hairlines. */
export function FactGrid({ items, className }: { items: { key: string; label: ReactNode; value: ReactNode; mono?: boolean; hidden?: boolean }[]; className?: string }) {
  const t = useT("common");
  return (
    <dl className={cn("m-0 grid grid-cols-2 gap-x-5 gap-y-3 sm:grid-cols-3", className)}>
      {items
        .filter((i) => !i.hidden)
        .map((i) => (
          <div key={i.key} className="flex min-w-0 flex-col gap-0.5">
            <dt className="text-[12px] text-ink-4">{i.label}</dt>
            <dd className={cn("m-0 min-w-0 break-words text-[13.5px] text-ink", i.mono && !!i.value && "mono text-[13px]")}>{i.value === null || i.value === undefined || i.value === "" ? <span className="text-ink-4">{t("values.notStated")}</span> : i.value}</dd>
          </div>
        ))}
    </dl>
  );
}

/* ------------------------------------------------------------------ page frames */

export type OpsTab = "booking" | "containers";

/**
 * Bottom offset for a tab's phone action bar. Inside ship-core's record frame the frame's own bar (Change status,
 * next step: 57 px) already sits above the bottom tabs, so the tab's bar stacks on top of it instead of under it.
 */
export function useOpsBarBottom(): string {
  return useContext(ShipmentRecordContext) !== null
    ? "bottom-[calc(121px+env(safe-area-inset-bottom))]"
    : "bottom-[calc(64px+env(safe-area-inset-bottom))]";
}

/** The header of a ship-ops tab page (ship-core's record page owns the full header and tab bar). */
export function OpsTabHeader({ refId, tab, facts, actions }: { refId: string; tab: OpsTab; facts: ShipmentFacts | undefined; actions?: ReactNode }) {
  const t = useOpsT();
  const title = tab === "booking" ? t("booking.title") : t("containers.title");
  // Inside ship-core's record frame (app/(app)/shipments/[id]/layout.tsx) the frame already gives the h1, the
  // breadcrumb and the tab bar, so this header only stands in when the tab renders on its own.
  const inRecord = useContext(ShipmentRecordContext) !== null;
  useBreadcrumb(!inRecord && facts ? `${facts.ref} · ${title}` : null);
  if (inRecord) return actions ? <div className="flex flex-wrap items-center justify-end gap-2">{actions}</div> : null;
  return (
    <PageHeader
      title={`${title} · ${refId}`}
      meta={facts?.customer_name}
      crumbs={[
        { label: t("tabs.shipments"), href: "/shipments" },
        { label: refId, href: `/shipments/${refId}`, mono: true },
        { label: title },
      ]}
      actions={
        <>
          <nav aria-label={t("tabs.label")} className="flex items-center gap-1 rounded-control bg-line/70 p-[3px]">
            {(["booking", "containers"] as const).map((k) => (
              <Link
                key={k}
                href={`/shipments/${refId}/${k}`}
                aria-current={k === tab ? "page" : undefined}
                className={cn("hit-y inline-flex h-7 items-center rounded-md px-2.5 text-[12.5px] font-medium max-md:h-10", k === tab ? "bg-panel text-ink shadow-tab" : "text-ink-3 hover:text-ink")}
              >
                {k === "booking" ? t("booking.title") : t("containers.title")}
              </Link>
            ))}
          </nav>
          {actions}
        </>
      }
    />
  );
}

/** Loading / not found / error for a screen that needs the shipment's facts first. */
export function FactsGate({ query, refId, skeleton, children }: { query: ReturnType<typeof useShipmentFacts>; refId: string; skeleton: ReactNode; children: (facts: ShipmentFacts) => ReactNode }) {
  const t = useOpsT();
  if (query.data) return <>{children(query.data)}</>;
  if (query.error) {
    const missing = query.error instanceof ApiError && query.error.status === 404;
    return (
      <PageBody>
        {missing ? (
          <div className="flex flex-col items-center gap-3 rounded-card border border-hairline bg-panel px-6 py-12 text-center">
            <h2 className="m-0 text-title font-semibold">{t("notFound.title", { ref: refId })}</h2>
            <p className="m-0 max-w-md text-ink-3">{t("notFound.body")}</p>
            <Link href="/shipments" className="inline-flex items-center gap-1.5 text-[13.5px] font-medium text-action">
              <IconArrowLeft size={14} className="rtl:-scale-x-100" />
              {t("notFound.back")}
            </Link>
          </div>
        ) : (
          <ErrorPanel error={query.error} onRetry={() => query.refetch()} />
        )}
      </PageBody>
    );
  }
  return <>{skeleton}</>;
}

/** Cards skeleton for the tab pages. */
export function TabSkeleton({ label }: { label: string }) {
  return (
    <PageBody>
      <div role="status" aria-label={label} className="grid gap-5 wide:grid-cols-[minmax(0,1fr)_minmax(320px,400px)]">
        <div className="flex flex-col gap-5">
          <Skeleton className="h-[260px]" rounded="card" />
          <Skeleton className="h-[320px]" rounded="card" />
        </div>
        <div className="flex flex-col gap-5">
          <Skeleton className="h-[220px]" rounded="card" />
          <Skeleton className="h-[160px]" rounded="card" />
        </div>
      </div>
    </PageBody>
  );
}

export type { MenuEntry };

/** The cut-off's name; air shipments read "Documents cut-off" / "Cargo acceptance" for doc and cy. */
export function cutoffLabel(t: OpsT, kind: CutoffKind, air: boolean): string {
  if (air && (kind === "cy" || kind === "doc")) return t(`cutoffAir.${kind}`);
  return t(`cutoff.${kind}`);
}

/** Closed or cancelled shipments are history: everything here turns read-only. */
export function isShipmentClosed(facts: Pick<ShipmentFacts, "status"> | null | undefined): boolean {
  return facts?.status === "closed" || facts?.status === "cancelled";
}

/** `trade:write` on a shipment that is still open. */
export function useOpsCanWrite(facts: Pick<ShipmentFacts, "status"> | null | undefined): boolean {
  const can = usePermission("trade:write");
  return can && !isShipmentClosed(facts);
}

/** Says why nothing is editable on a closed or cancelled shipment. */
export function ClosedNotice({ facts, className }: { facts: Pick<ShipmentFacts, "status"> | null | undefined; className?: string }) {
  const t = useOpsT();
  if (!isShipmentClosed(facts)) return null;
  return (
    <Callout tone="info" title={t(`closed.title.${facts!.status as "closed" | "cancelled"}`)} className={className}>
      {t("closed.body")}
    </Callout>
  );
}
