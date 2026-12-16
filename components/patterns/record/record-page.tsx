"use client";

// W-02 Record page (plan §5.2): header (reference, title, party, status/tracks, key facts, primary + secondary
// actions, more menu), URL-addressable tabs with counts, a collapsible right rail (deadlines, AI activity,
// related, comments), archived banner with Restore.
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { dayKey, DAY_MS } from "@/lib/dates";
import { getLocaleContext } from "@/lib/locale-context";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/cn";
import { IconArrowLeft } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { PartyChip, RefChip } from "@/components/ui/display";
import { Menu, type MenuItem } from "../_adapters/menu";
import { isTyping, useLocalState, useMediaQuery } from "../hooks";
import { usePatternsT } from "../i18n";
import { IconArchive, IconCopy, IconLink, IconPrint, IconRail } from "@/components/ui/icons";
import { ErrorPanel, RecordPageSkeleton } from "../states/states";
import { DateText } from "../table/cells";
import { ArchiveDialog, ArchivedBanner, type ArchiveDialogProps } from "./archive";

export interface RecordAction {
  label: string;
  href?: string;
  onClick?: () => void;
  icon?: ReactNode;
  /** Why it can't run now (shown as tooltip; the button is disabled). */
  disabledReason?: string | null;
  /** Hidden for the person's role (actions a role can't take are hidden, not disabled). */
  hidden?: boolean;
  tone?: "danger" | "ai";
  shortcut?: string;
}

export interface KeyFact {
  label: string;
  value: ReactNode;
}

export interface RecordTab {
  id: string;
  label: string;
  count?: number | null;
  content: ReactNode;
  /** Hidden for the role, or when the feature is off. */
  hidden?: boolean;
}

export interface Deadline {
  id: string;
  label: string;
  at: string;
  /** Where it matters ("Mundra cut-off"): shown with the time zone. */
  place?: string;
  done?: boolean;
  href?: string;
}

export interface RelatedRecord {
  id: string;
  ref: string;
  label: string;
  href?: string;
  status?: ReactNode;
  type: string;
}

export interface RecordPageProps {
  /** Screen id ("SO-02"). */
  screen: string;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  back?: { label: string; href: string };
  header: {
    ref: string;
    refHref?: string;
    title: ReactNode;
    party?: { name: string; country?: string | null; role?: string | null; href?: string } | null;
    status?: ReactNode;
    /** Status tracks (shipments): Ops · Documents · Money · Regulatory. */
    tracks?: ReactNode;
    facts?: KeyFact[];
    primary?: RecordAction | null;
    secondary?: RecordAction[];
    /** Extra items in the more menu (Duplicate, Archive, Copy link, Print are built in when wired). */
    more?: MenuItem[];
    onDuplicate?: () => void;
    printHref?: string;
  };
  tabs: RecordTab[];
  defaultTab?: string;
  rail?: {
    deadlines?: Deadline[];
    /** AI activity on this record (hidden when AI is off). */
    ai?: ReactNode;
    related?: RelatedRecord[];
    comments?: ReactNode;
    extra?: ReactNode;
  };
  archived?: { at: string; by?: string | null; reason?: string | null; canRestore?: boolean; onRestore?: () => Promise<unknown> } | null;
  /** Archive / cancel wiring: adds the menu item and the dialog (W-04). */
  archive?: Omit<ArchiveDialogProps, "open" | "onClose" | "label"> & { hidden?: boolean };
  /** Singular noun ("sales order"). */
  noun: string;
  /** Banners under the header (read-only, AI off, approvals waiting). */
  banners?: ReactNode;
  className?: string;
}

function ActionButton({ action, variant }: { action: RecordAction; variant: "primary" | "secondary" }) {
  const cls = cn(
    "press inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-control px-3.5 text-[13px] disabled:opacity-50 touch:h-11",
    variant === "primary"
      ? action.tone === "ai"
        ? "bg-gradient-to-r from-ai-cyan to-ai-blue font-medium text-white hover:text-white"
        : "bg-ink font-medium text-on-ink hover:bg-ink-2 hover:text-on-ink"
      : action.tone === "danger"
        ? "border border-block-line bg-panel text-block-ink hover:bg-block-tint"
        : "border border-control bg-panel text-ink-2 hover:bg-subtle hover:text-ink",
  );
  const title = action.disabledReason ?? (action.shortcut ? action.shortcut : undefined);
  if (action.href && !action.disabledReason)
    return (
      <Link href={action.href} className={cls} title={title}>
        {action.icon}
        {action.label}
      </Link>
    );
  return (
    <button type="button" onClick={action.onClick} disabled={!!action.disabledReason} title={title ?? undefined} aria-keyshortcuts={action.shortcut} className={cls}>
      {action.icon}
      {action.label}
    </button>
  );
}

function DeadlineTime({ deadline: { at, done } }: { deadline: Deadline }) {
  const now = useNow(60_000);
  const style = "shrink-0 text-[12.5px] font-medium";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(at)) {
    return <DateText value={at} mode="relative" now={now} className={cn(style, deadlineTone(at, done))} />;
  }
  // Compare date keys, not elapsed hours to an invented UTC cutoff.
  const days = (Date.parse(at) - Date.parse(dayKey(now))) / DAY_MS;
  const tone = done ? "text-ink-4" : days <= 0 ? "text-block-ink" : days <= 2 ? "text-warn-ink" : "text-ink-2";
  return (
    <time dateTime={at} title={at} className={cn(style, tone)}>
      {new Intl.RelativeTimeFormat(getLocaleContext().uiLocale, { numeric: "auto" }).format(days, "day")}
    </time>
  );
}

function deadlineTone(at: string, done?: boolean): string {
  if (done) return "text-ink-4";
  const ms = Date.parse(at) - Date.now();
  if (ms <= 6 * 3_600_000) return "text-block-ink";
  if (ms <= 48 * 3_600_000) return "text-warn-ink";
  return "text-ink-2";
}

function RailSection({ title, children, count }: { title: string; children: ReactNode; count?: number }) {
  return (
    <section className="flex flex-col gap-2.5 border-b border-line-soft px-4 py-4 last:border-b-0">
      <h2 className="m-0 flex items-center gap-1.5 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-ink-4">
        {title}
        {count !== undefined && <span className="mono font-normal normal-case text-ink-4">{count}</span>}
      </h2>
      {children}
    </section>
  );
}

export function RecordRail({ rail }: { rail: NonNullable<RecordPageProps["rail"]> }) {
  const t = usePatternsT();
  return (
    <>
      {rail.deadlines && (
        <RailSection title={t("record.deadlines")} count={rail.deadlines.filter((d) => !d.done).length}>
          {rail.deadlines.length === 0 ? (
            <p className="m-0 text-[13px] text-ink-4">{t("record.noDeadlines")}</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {rail.deadlines.map((d) => (
                <li key={d.id} className="flex items-start justify-between gap-3 text-[13px]">
                  <span className={cn("min-w-0", d.done && "text-ink-4 line-through decoration-ink-5")}>
                    {d.href ? (
                      <Link href={d.href} className="text-ink hover:text-action">
                        {d.label}
                      </Link>
                    ) : (
                      d.label
                    )}
                    {d.place && <span className="block text-[12px] text-ink-4">{d.place}</span>}
                  </span>
                  <DeadlineTime deadline={d} />
                </li>
              ))}
            </ul>
          )}
        </RailSection>
      )}
      {rail.ai && <RailSection title={t("record.aiActivity")}>{rail.ai}</RailSection>}
      {rail.related && (
        <RailSection title={t("record.related")} count={rail.related.length}>
          {rail.related.length === 0 ? (
            <p className="m-0 text-[13px] text-ink-4">{t("record.noRelated")}</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {rail.related.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-2 text-[13px]">
                  <span className="flex min-w-0 items-center gap-2">
                    <RefChip value={r.ref} href={r.href} size="sm" />
                    <span className="truncate text-ink-3">{r.label}</span>
                  </span>
                  {r.status}
                </li>
              ))}
            </ul>
          )}
        </RailSection>
      )}
      {rail.comments && <RailSection title={t("record.comments")}>{rail.comments}</RailSection>}
      {rail.extra}
    </>
  );
}

/** The current tab, in the URL (`?tab=files`) so links and the back button work. */
export function useRecordTab(tabs: RecordTab[], defaultTab?: string): [string, (id: string) => void] {
  const params = useSearchParams();
  const pathname = usePathname();
  const visible = tabs.filter((x) => !x.hidden);
  const requested = params.get("tab");
  const current = visible.some((x) => x.id === requested) ? requested! : (defaultTab ?? visible[0]?.id ?? "");
  const set = (id: string) => {
    const next = new URLSearchParams(window.location.search);
    if (id === (defaultTab ?? visible[0]?.id)) next.delete("tab");
    else next.set("tab", id);
    const qs = next.toString();
    window.history.pushState(null, "", `${pathname}${qs ? `?${qs}` : ""}`);
  };
  return [current, set];
}

export function RecordPage(p: RecordPageProps) {
  const { header: h, tabs, rail, archived, noun } = p;
  const t = usePatternsT();
  const toast = useToast();
  const [tab, setTab] = useRecordTab(tabs, p.defaultTab);
  const visibleTabs = tabs.filter((x) => !x.hidden);
  const [railOpen, setRailOpen] = useLocalState<boolean>("eximflow:record-rail", true);
  const ultra = useMediaQuery("(min-width: 1680px)");
  const wide = useMediaQuery("(min-width: 1280px)");
  const showRail = !!rail && (ultra || railOpen);
  const [archiving, setArchiving] = useState(false);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // ⌘Enter runs the next step (the primary action) when no field or dialog has focus.
  const primaryRef = useRef<RecordAction | null>(null);
  const runnable = p.header.primary && !p.header.primary.hidden && !p.header.primary.disabledReason && !p.archived ? p.header.primary : null;
  useEffect(() => {
    primaryRef.current = runnable;
  });
  const router = useRouter();
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const a = primaryRef.current;
      if (!a || e.key !== "Enter" || !(e.metaKey || e.ctrlKey) || isTyping(e) || document.querySelector("dialog[open], [role=dialog]")) return;
      e.preventDefault();
      if (a.href) router.push(a.href);
      else a.onClick?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);

  // ] toggles the rail; [ and ] are free while not typing.
  useEffect(() => {
    if (!rail) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "]") setRailOpen((o) => !o);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [rail, setRailOpen]);

  if (p.loading)
    return (
      <div data-screen={p.screen} className="px-4 py-5 md:px-6">
        <RecordPageSkeleton />
      </div>
    );
  if (p.error)
    return (
      <div data-screen={p.screen} className="px-4 py-5 md:px-6">
        <ErrorPanel error={p.error} onRetry={p.onRetry} />
        {p.back && (
          <div className="-mt-10 flex justify-center">
            <Link href={p.back.href} className="inline-flex h-8 items-center gap-1.5 rounded-control border border-line bg-panel px-3 text-[13px] font-medium text-ink-2 hover:bg-hover hover:text-ink touch:h-11">
              <IconArrowLeft size={14} className="rtl:-scale-x-100" />
              {p.back.label}
            </Link>
          </div>
        )}
      </div>
    );

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast(t("record.linkCopied"));
    } catch {
      /* clipboard blocked */
    }
  };

  const isArchived = !!archived;
  const secondaryAll = (h.secondary ?? []).filter((a) => !a.hidden);
  // Labels can all be empty while a lazy catalogue loads. Include the slot in action and fact keys.
  const secondaryShown = secondaryAll.slice(0, wide ? 3 : 1);
  // Secondary actions that don't fit move to the top of the more menu.
  const overflow: MenuItem[] = secondaryAll.slice(secondaryShown.length).map((a, i) => ({
    id: `secondary-${i}`,
    label: a.label,
    icon: a.icon,
    href: a.disabledReason ? undefined : a.href,
    onSelect: a.onClick,
    disabled: !!a.disabledReason,
    disabledReason: a.disabledReason ?? undefined,
    tone: a.tone === "danger" ? "danger" : undefined,
  }));
  const more: MenuItem[] = [
    ...overflow,
    ...(h.more ?? []).map((m, i) => (i === 0 && overflow.length ? { ...m, separator: true } : m)),
    h.onDuplicate && { id: "duplicate", label: t("record.duplicate"), icon: <IconCopy size={14} />, onSelect: h.onDuplicate, separator: (h.more?.length ?? 0) > 0 },
    { id: "copy", label: t("record.copyLink"), icon: <IconLink size={14} />, onSelect: copyLink, separator: !h.onDuplicate && (h.more?.length ?? 0) > 0 },
    h.printHref ? { id: "print", label: t("record.print"), icon: <IconPrint size={14} />, href: h.printHref } : { id: "print", label: t("record.print"), icon: <IconPrint size={14} />, onSelect: () => window.print() },
    p.archive && !p.archive.hidden && !isArchived && { id: "archive", label: p.archive.mode === "cancel" ? t("record.cancelRecord", { noun }) : t("record.archive"), icon: <IconArchive size={14} />, tone: "danger", separator: true, onSelect: () => setArchiving(true) },
  ].filter(Boolean) as MenuItem[];

  const onTabKey = (e: KeyboardEvent, i: number) => {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const n = visibleTabs.length;
    const next = e.key === "Home" ? 0 : e.key === "End" ? n - 1 : (i + d + n) % n;
    setTab(visibleTabs[next].id);
    tabRefs.current[next]?.focus();
  };

  const primary = h.primary && !h.primary.hidden && !isArchived ? h.primary : null;

  return (
    <article data-screen={p.screen} className={cn("flex min-w-0 flex-col", p.className)}>
      <header className="flex flex-col gap-3 border-b border-line-soft px-4 pb-0 pt-3.5 md:px-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {p.back && (
              <Link href={p.back.href} className="-ms-1.5 inline-flex h-7 items-center gap-1 rounded-control px-1.5 text-[12.5px] text-ink-4 hover:bg-hover hover:text-ink touch:h-11">
                <IconArrowLeft size={13} className="rtl:-scale-x-100" />
                {p.back.label}
              </Link>
            )}
            <RefChip value={h.ref} href={h.refHref} />
            {h.status}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {rail && !ultra && (
              <button
                type="button"
                onClick={() => setRailOpen((o) => !o)}
                aria-pressed={railOpen}
                aria-keyshortcuts="]"
                aria-label={railOpen ? t("record.hideRail") : t("record.showRail")}
                title={`${railOpen ? t("record.hideRail") : t("record.showRail")} (])`}
                className="press flex size-8 items-center justify-center rounded-control text-ink-4 hover:bg-hover hover:text-ink max-xl:hidden"
              >
                <IconRail size={16} />
              </button>
            )}
            <Menu
              label={t("record.more")}
              items={more}
              trigger={(tp) => (
                <button {...tp} type="button" aria-label={t("record.more")} className="press flex size-8 items-center justify-center rounded-control border border-control bg-panel text-ink-3 hover:bg-subtle hover:text-ink touch:size-11">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <circle cx="5" cy="12" r="1.6" />
                    <circle cx="12" cy="12" r="1.6" />
                    <circle cx="19" cy="12" r="1.6" />
                  </svg>
                </button>
              )}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="flex min-w-0 flex-col gap-1.5">
            <h1 className="m-0 text-[20px] font-semibold leading-7 tracking-[-0.01em] md:text-[22px]">{h.title}</h1>
            {h.party && <PartyChip name={h.party.name} country={h.party.country ?? undefined} role={h.party.role ?? undefined} href={h.party.href} />}
          </div>
          {(primary || secondaryShown.length > 0) && (
            <div className="flex flex-wrap items-center gap-2 max-md:fixed max-md:inset-x-0 max-md:bottom-[calc(64px+env(safe-area-inset-bottom))] max-md:z-[60] max-md:flex-nowrap max-md:border-t max-md:border-line max-md:bg-panel/95 max-md:px-4 max-md:py-2 max-md:backdrop-blur">
              {secondaryShown.map((a, i) => (
                <ActionButton key={`${i}:${a.label}`} action={a} variant="secondary" />
              ))}
              {primary && (
                <span className="max-md:flex-1 max-md:[&>*]:w-full">
                  <ActionButton action={primary} variant="primary" />
                </span>
              )}
            </div>
          )}
        </div>
        {h.tracks}
        {h.facts && h.facts.length > 0 && (
          <dl className="m-0 grid grid-cols-2 gap-x-6 gap-y-3 sm:flex sm:flex-wrap">
            {h.facts.map((f, i) => (
              <div key={`${i}:${f.label}`} className="flex min-w-0 flex-col gap-0.5">
                <dt className="text-[11.5px] font-medium uppercase tracking-[0.05em] text-ink-4">{f.label}</dt>
                <dd className="m-0 min-w-0 truncate text-[14px] text-ink">{f.value}</dd>
              </div>
            ))}
          </dl>
        )}
        <div role="tablist" aria-label={t("record.sections")} className="-mx-4 -mb-px mt-1 flex gap-1 overflow-x-auto px-4 [scrollbar-width:none] md:-mx-6 md:px-6">
          {visibleTabs.map((x, i) => {
            const on = x.id === tab;
            return (
              <button
                key={x.id}
                ref={(el) => {
                  tabRefs.current[i] = el;
                }}
                role="tab"
                type="button"
                id={`tab-${x.id}`}
                aria-selected={on}
                aria-controls={`panel-${x.id}`}
                tabIndex={on ? 0 : -1}
                onClick={() => setTab(x.id)}
                onKeyDown={(e) => onTabKey(e, i)}
                className={cn(
                  "relative flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap px-2.5 text-[13.5px] transition-colors touch:h-11",
                  on ? "font-medium text-ink after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-ink" : "text-ink-4 hover:text-ink",
                )}
              >
                {x.label}
                {x.count !== undefined && x.count !== null && <span className={cn("mono rounded-full px-1.5 text-[11px]", on ? "bg-ink text-on-ink" : "bg-canvas text-ink-3")}>{x.count}</span>}
              </button>
            );
          })}
        </div>
      </header>

      {(archived || p.banners) && (
        <div className="flex flex-col gap-2 px-4 pt-4 md:px-6">
          {archived && <ArchivedBanner archivedAt={archived.at} by={archived.by} reason={archived.reason} canRestore={archived.canRestore} onRestore={archived.onRestore} noun={noun} />}
          {p.banners}
        </div>
      )}

      <div className={cn("grid min-w-0 gap-5 px-4 py-5 md:px-6 max-md:pb-24", showRail && "xl:grid-cols-[minmax(0,1fr)_320px] 2xl:grid-cols-[minmax(0,1fr)_360px]")}>
        <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="min-w-0">
          {visibleTabs.find((x) => x.id === tab)?.content}
        </div>
        {rail && (showRail || !wide) && (
          <aside aria-label={t("record.railLabel")} className="h-fit min-w-0 rounded-card border border-hairline bg-sunken xl:sticky xl:top-4">
            <RecordRail rail={rail} />
          </aside>
        )}
      </div>

      {p.archive && archiving && <ArchiveDialog open onClose={() => setArchiving(false)} label={h.ref} {...p.archive} />}
    </article>
  );
}
