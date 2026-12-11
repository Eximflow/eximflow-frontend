"use client";

/**
 * Pieces every money screen shares (groups L and M): access, the workspace's day and base currency, the home
 * country pack, exact amounts that respect "Hidden for your role", per-currency stacks (never summed across
 * currencies), the section tabs, rule copy from the catalogue, and tone mapping.
 */
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { MoneyText as PatternsMoneyText, StatusText, type TableColumn } from "@/components/patterns";
import { Dialog as UiDialog, DialogBody, Drawer as UiDrawer, type DrawerProps, HiddenForRole, MoneyText, NotStated, type DialogProps } from "@/components/ui";
import type { Tone } from "@/lib/api/core/types";
import { useCountryPack, useCountryPacks, useMe } from "@/lib/api/me";
import type { RuleProblem } from "@/lib/api/payments/logic";
import { todayIn } from "@/lib/api/payments/dates";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/format";
import { IGST_REFUND } from "@/lib/api/tax-returns/logic"; // #355
import { useT } from "@/lib/i18n";
import { usePermission } from "@/lib/permissions";
import { useNow } from "@/lib/use-now";

export const useMoneyT = () => useT("money");
export const useProceedsT = () => useT("proceeds");

/** Who may do what here. Writes need `finance:write`; reads of amounts need `finance:read`. */
export function useMoneyAccess() {
  const canRead = usePermission("finance:read");
  const canWrite = usePermission("finance:write");
  const canDecide = usePermission("approvals:decide");
  return { canRead, canWrite, canDecide };
}

/** The workspace's calendar day ("YYYY-MM-DD") in its own time zone, and its base currency. */
export function useWorkspaceDay() {
  const me = useMe();
  const now = useNow(60_000);
  const zone = me.data?.tenant?.timezone ?? "UTC";
  const today = useMemo(() => todayIn(zone, now), [zone, now]);
  return { today, zone, baseCurrency: me.data?.tenant?.base_currency ?? "USD", ready: me.isSuccess };
}

/** The home country pack: realisation scheme, remittance scheme and incentive programmes come from it. */
export function useHomePack() {
  const packs = useCountryPacks();
  const code = packs.data?.home ?? null;
  const pack = useCountryPack(code);
  return {
    code,
    pack: pack.data ?? null,
    loading: packs.isLoading || (!!code && pack.isLoading),
    error: packs.error ?? pack.error ?? null,
    realises: !!pack.data?.realises_proceeds && !!pack.data?.realisation,
    remittance: pack.data?.remittance ?? null,
    programmes: pack.data?.programmes ?? [],
  };
}

/** Rule copy (`money.rules.*`, the backend's own words) for a problem found before sending. */
export function useRuleText() {
  const t = useMoneyT();
  return (p: RuleProblem | null | undefined): string | null => (p ? t(`rules.${p.key}`, p.params ?? {}) : null);
}

/** An exact amount, or "Hidden for your role" when the API withheld it. */
export function Amount({
  amount,
  currency,
  visible = true,
  className,
  size,
  accounting,
  signed,
  base,
  baseInline,
}: {
  amount: string | null | undefined;
  currency: string | null | undefined;
  visible?: boolean;
  className?: string;
  size?: "sm" | "md" | "lg" | "xl";
  accounting?: boolean;
  signed?: boolean;
  base?: { amount: string; currency: string; rate?: string; date?: string };
  baseInline?: boolean;
}) {
  if (!visible) return <HiddenForRole className={className} />;
  if (!currency || amount === null || amount === undefined) return <NotStated className={className} />;
  return <MoneyText amount={amount} currency={currency} className={className} size={size} accounting={accounting} signed={signed} base={base} baseInline={baseInline} />;
}

/** One line per currency, largest first: totals are never added across currencies. */
export function CurrencyStack({
  items,
  visible = true,
  empty,
  className,
  size = "md",
}: {
  items: readonly { amount: string | null; currency: string; count?: number }[];
  visible?: boolean;
  empty?: ReactNode;
  className?: string;
  size?: "sm" | "md" | "lg";
}) {
  if (!visible) return <HiddenForRole className={className} />;
  const rows = items.filter((i) => i.amount !== null);
  if (rows.length === 0) return <span className={cn("text-ink-4", className)}>{empty ?? <NotStated />}</span>;
  return (
    <span className={cn("flex flex-col items-start gap-0.5", className)}>
      {rows.map((r) => (
        <MoneyText key={r.currency} amount={r.amount} currency={r.currency} size={size} />
      ))}
    </span>
  );
}

/** Tone for the backend's status tones ("muted" reads as neutral). */
export function toTone(t: string | null | undefined): Tone {
  return t === "block" || t === "warn" || t === "ok" || t === "info" ? t : "neutral";
}

/** Status in tables, rails and headers: a dot in the status colour, the label in its readable ink (≥ 4.5:1). */
export function StatusPill({ tone, children }: { tone: Tone | "muted"; children: ReactNode }) {
  return <StatusText tone={toTone(tone)}>{children}</StatusText>;
}

export interface SectionTab {
  href: string;
  label: string;
  /** Also current for deeper paths (e.g. a record under the list). */
  prefix?: boolean;
  hidden?: boolean;
  count?: number | null;
}

/** The sub-pages of a money section as tabs (links, so every tab has its own URL). */
export function SectionTabs({ tabs, label, className }: { tabs: SectionTab[]; label: string; className?: string }) {
  const pathname = usePathname() ?? "";
  const shown = tabs.filter((t) => !t.hidden);
  const current = shown.reduce<SectionTab | null>((best, t) => {
    const hit = pathname === t.href || (t.prefix !== false && pathname.startsWith(`${t.href}/`));
    return hit && (!best || t.href.length > best.href.length) ? t : best;
  }, null);
  return (
    <nav aria-label={label} className={cn("-mx-1 flex max-w-full items-center gap-0.5 overflow-x-auto [scrollbar-width:none] max-md:-mx-4 max-md:px-3", className)}>
      {shown.map((t) => {
        const on = current?.href === t.href;
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={on ? "page" : undefined}
            className={cn(
              "relative inline-flex h-8 shrink-0 items-center gap-1.5 rounded-control px-2.5 text-[13px] font-medium transition-colors duration-150 touch:h-11",
              on ? "bg-subtle text-ink" : "text-ink-4 hover:bg-hover hover:text-ink",
            )}
          >
            {t.label}
            {t.count !== undefined && t.count !== null && t.count > 0 && <span className="mono rounded-full bg-canvas px-1.5 text-[11px] text-ink-3">{t.count}</span>}
          </Link>
        );
      })}
    </nav>
  );
}

/** Money area tabs: overview, invoices, receipts, ageing, reminders (+ the P1 pages). */
export function MoneyTabs() {
  const t = useMoneyT();
  return (
    <SectionTabs
      label={t("nav.label")}
      tabs={[
        { href: "/payments", label: t("nav.overview"), prefix: false },
        { href: "/payments/invoices", label: t("nav.invoices") },
        { href: "/payments/receipts", label: t("nav.receipts") },
        { href: "/payments/ageing", label: t("nav.ageing") },
        { href: "/payments/reminders", label: t("nav.reminders") },
        { href: "/payments/forwards", label: t("nav.forwards") },
        { href: "/payments/costs", label: t("nav.costs") },
        { href: "/payments/margin", label: t("nav.margin") },
      ]}
    />
  );
}

/** Proceeds area tabs: realisation register, inward remittances, certificates, requests. */
export function ProceedsTabs() {
  const t = useProceedsT();
  const pack = useHomePack();
  return (
    <SectionTabs
      label={t("nav.label")}
      tabs={[
        { href: "/payments/realisation", label: t("nav.register"), prefix: false },
        { href: "/payments/realisation/countdown", label: t("nav.countdown") }, // #353
        { href: "/payments/realisation/irm", label: pack.remittance?.short_name ?? t("nav.remittances"), hidden: !pack.remittance && !pack.loading },
        { href: "/payments/realisation/certificates", label: pack.pack?.realisation?.certificate?.name ?? t("nav.certificates") },
        { href: "/payments/realisation/requests", label: t("nav.requests") },
      ]}
    />
  );
}

export function IncentiveTabs() {
  const t = useProceedsT();
  const { programmes, loading } = useHomePack(); // #355
  return (
    <SectionTabs
      label={t("nav.incentivesLabel")}
      tabs={[
        { href: "/payments/incentives", label: t("nav.claims"), prefix: false },
        { href: "/payments/incentives/scrips", label: t("nav.scrips") },
        // --- #355 the IGST refund check: only where the home pack has the IGST refund programme
        { href: "/payments/incentives/igst-check", label: t("igstCheck.tab"), hidden: !loading && !programmes.some((p) => p.code === IGST_REFUND) },
        { href: "/licences", label: t("nav.licences") },
        { href: "/compliance", label: t("nav.calendar"), prefix: false },
      ]}
    />
  );
}

/** A labelled figure for record headers and summary strips. */
export function Figure({ label, children, hint, className }: { label: ReactNode; children: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <span className="text-[12px] font-medium text-ink-4">{label}</span>
      <span className="min-w-0 text-[15px] font-semibold tabular-nums text-ink">{children}</span>
      {hint && <span className="text-[12px] text-ink-4">{hint}</span>}
    </div>
  );
}

/** Stage pips for a realisation: done / next / to come, with the names for screen readers. */
export function StagePips({ stages, className }: { stages: readonly { code: string; name: string; done: boolean }[]; className?: string }) {
  const next = stages.findIndex((s) => !s.done);
  return (
    <span className={cn("inline-flex items-center gap-1", className)} role="img" aria-label={stages.map((s) => `${s.name}: ${s.done ? "✓" : "–"}`).join(", ")}>
      {stages.map((s, i) => (
        <span
          key={s.code}
          title={s.name}
          className={cn("h-1.5 w-5 rounded-full", s.done ? "bg-ok" : i === next ? "bg-action/70" : "bg-line")}
        />
      ))}
    </span>
  );
}

/** A thin progress bar for exact shares (0–100). */
export function Meter({ pct, tone = "info", label, className }: { pct: number; tone?: Tone; label: string; className?: string }) {
  const w = Math.max(0, Math.min(100, pct));
  const fill = tone === "ok" ? "bg-ok" : tone === "warn" ? "bg-warn" : tone === "block" ? "bg-block" : tone === "neutral" ? "bg-ink-5" : "bg-action";
  return (
    <span role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(w)} className={cn("block h-1.5 w-full overflow-hidden rounded-full bg-line/70", className)}>
      <span className={cn("block h-full rounded-full transition-[width] duration-300 ease-[var(--ease-out-expo)]", fill)} style={{ width: `${w}%` }} />
    </span>
  );
}

/** Values of the list's `in` clauses for a field (filters + quick chips), for endpoints with their own params. */
export function inValues(clauses: readonly { field: string; op: string; values: readonly string[] }[], field: string): string[] | undefined {
  const vals = clauses.filter((c) => c.field === field && c.op === "in").flatMap((c) => c.values);
  return vals.length ? [...new Set(vals)] : undefined;
}

/** Open a drawer or dialog from the URL (`?new=1`, `?id=…`) and keep the URL in step when it closes. */
export function useUrlFlag(key: string): [string | null, (value: string | null) => void] {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const value = params.get(key);
  const set = useCallback(
    (v: string | null) => {
      const next = new URLSearchParams(window.location.search);
      if (v === null) next.delete(key);
      else next.set(key, v);
      const qs = next.toString();
      router.replace(`${pathname}${qs ? `?${qs}` : ""}`, { scroll: false });
    },
    [key, pathname, router],
  );
  return [value, set];
}

/** Change several query parameters at once (null removes one). */
export function useSetParams() {
  const router = useRouter();
  const pathname = usePathname();
  return useCallback(
    (patch: Record<string, string | null>) => {
      const next = new URLSearchParams(window.location.search);
      for (const [k, v] of Object.entries(patch)) {
        if (v === null) next.delete(k);
        else next.set(k, v);
      }
      const qs = next.toString();
      router.replace(`${pathname}${qs ? `?${qs}` : ""}`, { scroll: false });
    },
    [pathname, router],
  );
}

/** An amount inside a data table: the table's own mono figures, "Hidden for your role" when withheld, a dash when none. */
export function TableMoney({ amount, currency, visible = true, className }: { amount: string | null | undefined; currency: string | null | undefined; visible?: boolean; className?: string }) {
  if (!visible) return <HiddenForRole />;
  if (amount === null || amount === undefined || !currency) return <span className="text-ink-5">—</span>;
  return <PatternsMoneyText value={{ amount, currency }} className={className} />;
}

/** The ui Dialog with the standard body padding (every money dialog's content sits in a DialogBody). */
export function Dialog({ children, ...props }: DialogProps) {
  return (
    <UiDialog {...props}>
      <DialogBody>{children}</DialogBody>
    </UiDialog>
  );
}

/** The ui Drawer with the standard body padding. */
export function Drawer({ children, ...props }: DrawerProps) {
  return (
    <UiDrawer {...props}>
      <div className="px-5 py-4">{children}</div>
    </UiDrawer>
  );
}

/** "12,450.00 USD" for labels and hints (exact; locale grouping). */
export function moneyLabel(amount: string | null | undefined, currency: string | null | undefined): string {
  if (amount === null || amount === undefined || amount === "" || !currency) return "";
  return formatMoney({ amount, currency }, { display: "code" });
}

/** The width of the page's main panel (follows the sidebar collapsing and the window); 1440 on the server. */
export function useMainWidth(): number {
  const subscribe = useCallback((cb: () => void) => {
    if (typeof window === "undefined" || typeof ResizeObserver === "undefined") return () => {};
    const el = document.getElementById("main");
    window.addEventListener("resize", cb);
    const ro = el ? new ResizeObserver(cb) : null;
    if (el) ro?.observe(el);
    return () => {
      window.removeEventListener("resize", cb);
      ro?.disconnect();
    };
  }, []);
  return useSyncExternalStore(
    subscribe,
    () => document.getElementById("main")?.clientWidth ?? window.innerWidth,
    () => 1440,
  );
}

const KIND_WIDTH: Record<string, number> = { ref: 156, money: 160, number: 110, date: 128, status: 148, party: 220 };

/**
 * Columns that fit the list's width: hides the columns named in `drop` (least important first) until the visible
 * ones fit, so tablets and laptops get a complete table instead of one cut off at the edge. People can still show
 * a dropped column from the column picker. When dropping is not enough, the rest narrow by up to a quarter. Phones get
 * cards and keep every column.
 */
export function fitColumns<Row>(columns: TableColumn<Row>[], available: number, drop: readonly string[], selectable = false): TableColumn<Row>[] {
  const widthOf = (c: TableColumn<Row>) => c.width ?? KIND_WIDTH[c.kind ?? ""] ?? 180;
  const room = available - (selectable ? 44 : 0) - 60;
  // Reference chips keep their width (they carry a copy button); the others can narrow (cells truncate).
  const rigid = (c: TableColumn<Row>) => c.kind === "ref" || c.hideable === false;
  const hide = new Set<string>();
  const shown = () => columns.filter((c) => !c.hidden && !hide.has(c.id));
  const sum = (cs: TableColumn<Row>[]) => cs.reduce((n, c) => n + widthOf(c), 0);
  // Narrowing the flexible columns by up to 15% beats losing a column; past that, drop the least important.
  const fitsNarrowed = () => {
    const fixedW = sum(shown().filter(rigid));
    return fixedW + sum(shown().filter((c) => !rigid(c))) * 0.85 <= room;
  };
  for (const id of drop) {
    if (fitsNarrowed()) break;
    const c = columns.find((x) => x.id === id && !x.hidden);
    if (c) hide.add(id);
  }
  const total = sum(shown());
  // Still too wide: tighten every flexible column (by up to a quarter) rather than cut the last one off.
  const fixed = sum(shown().filter(rigid));
  const squeeze = total > room ? Math.max(0.75, (room - fixed) / Math.max(1, total - fixed)) : 1;
  if (!hide.size && squeeze === 1) return columns;
  return columns.map((c) => {
    if (hide.has(c.id)) return { ...c, hidden: true };
    return squeeze < 1 && !c.hidden && !rigid(c) ? { ...c, width: Math.max(c.minWidth ?? 72, Math.floor(widthOf(c) * squeeze)) } : c;
  });
}

/** `fitColumns` for a list page: the room is the main panel less the list's padding (24 px a side) and border. */
export function useFittedColumns<Row>(columns: TableColumn<Row>[], drop: readonly string[], selectable = false): TableColumn<Row>[] {
  const main = useMainWidth();
  const phone = main < 720;
  const room = Math.floor(main) - 50;
  // Re-fit only when the width crosses a 16 px step, so a resize drag doesn't rebuild the table on every pixel.
  const step = Math.floor(room / 16) * 16;
  const key = drop.join(",");
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `drop` is compared by its contents
  return useMemo(() => (phone ? columns : fitColumns(columns, step, drop, selectable)), [columns, step, key, selectable, phone]);
}
