"use client";

// SH-01 App shell: sidebar (≥ 900 px) with work-first groups, badges, collapse to icons (⌘\), workspace switcher.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { useAiEnabled } from "./ai-state";
import { LogoMark, Wordmark } from "./logo";
import { currentItemId, visibleNav, type CountKey, type NavGroup, type NavItem } from "./nav";
import { ShellIcon } from "./nav-icons";
import { useShell } from "./shell-context";
import { patchShell, useShellState } from "./shell-state";
import { useShortcut } from "./shortcuts";
import { useShellSession as useSession } from "./session";
import { useT } from "./i18n";
import { useCounts } from "./use-counts";
import { WorkspaceSwitcher } from "./workspace-switcher";

/** Hidden while collapsed (explicitly, or automatically below 1280 px). */
const HIDE_C = "group-data-[c=true]/sb:hidden max-[1279.98px]:group-data-[c=auto]/sb:hidden";
/** Shown only while collapsed. */
const ONLY_C = "hidden group-data-[c=true]/sb:block max-[1279.98px]:group-data-[c=auto]/sb:block";

export function resolvedCollapsed(pref: boolean | null): boolean {
  if (pref !== null) return pref;
  return typeof window !== "undefined" && window.innerWidth < 1280;
}

export function Badge({ n, urgent, compact, labelled }: { n: number; urgent?: boolean; compact?: boolean; labelled?: boolean }) {
  const t = useT("shell");
  if (n <= 0) return null;
  const text = n > 99 ? "99+" : String(n);
  if (compact)
    return (
      <span className={cn("absolute -end-2.5 -top-2 h-[15px] min-w-[15px] rounded-full px-[3px] text-center text-[9.5px] font-semibold leading-[15px] tabular-nums ring-2 ring-canvas", urgent ? "bg-ai text-white" : "bg-action text-on-action")}>
        {text}
      </span>
    );
  return (
    <span
      className={cn(
        "ms-auto inline-flex h-[18px] min-w-[20px] items-center justify-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums",
        urgent ? "bg-ai text-white" : "text-ink-3",
      )}
    >
      <span aria-hidden="true">{text}</span>
      {!labelled && <span className="sr-only">{t("nav.waiting", { count: n })}</span>}
    </span>
  );
}

function Item({ item, active, count }: { item: NavItem; active: boolean; count?: number }) {
  const t = useT("shell");
  const shell = useShell();
  const label = t(`nav.${item.id}`);
  const cls = cn(
    "relative flex h-8 w-full touch:h-11 items-center gap-2.5 rounded-control px-2.5 text-[13.5px] outline-offset-[-2px] transition-[background-color,color] duration-150",
    "group-data-[c=true]/sb:justify-center group-data-[c=true]/sb:px-0 max-[1279.98px]:group-data-[c=auto]/sb:justify-center max-[1279.98px]:group-data-[c=auto]/sb:px-0",
    active ? "bg-panel font-medium text-ink shadow-raise hover:text-ink" : "text-ink-2 hover:bg-hover hover:text-ink",
  );
  const body = (
    <>
      <span className="relative flex size-4 shrink-0 items-center justify-center">
        <ShellIcon name={item.icon} size={16} className={cn(item.ai ? "text-ai-blue" : active ? "text-ink" : "text-ink-3")} />
        {count !== undefined && count > 0 && (
          <span className={ONLY_C}>
            <Badge n={count} urgent={item.urgent} compact />
          </span>
        )}
      </span>
      <span className={cn("truncate", HIDE_C)}>{label} </span>
      {count !== undefined && (
        <span className={cn("ms-auto", HIDE_C)}>
          <Badge n={count} urgent={item.urgent} labelled />
        </span>
      )}
    </>
  );
  if (item.action === "notifications")
    return (
      <button type="button" onClick={shell.openNotifications} className={cn(cls, "text-start")} data-tip={label} aria-label={count ? `${label}, ${t("nav.waiting", { count })}` : label}>
        {body}
      </button>
    );
  return (
    <Link href={item.href} aria-current={active ? "page" : undefined} className={cls} data-tip={label} aria-label={count ? `${label}, ${t("nav.waiting", { count })}` : label}>
      {body}
    </Link>
  );
}

function Group({ group, current, counts }: { group: NavGroup; current?: string; counts: Partial<Record<CountKey, number>> }) {
  const t = useT("shell");
  return (
    <div role="group" aria-labelledby={`nav-g-${group.id}`} className="flex flex-col gap-px">
      <div id={`nav-g-${group.id}`} className={cn("flex items-center gap-1.5 px-2.5 pb-1 pt-4 text-[11.5px] font-medium tracking-[0.01em] text-ink-3", HIDE_C)}>
        {group.ai && <span aria-hidden="true" className="size-2 rounded-[3px] bg-gradient-to-br from-ai-cyan via-ai-blue to-ai-coral" />}
        {t(`nav.group.${group.id}`)}
      </div>
      <div aria-hidden="true" className={cn("mx-3 my-2.5 h-px bg-line", ONLY_C)} />
      {group.items.map((item) => (
        <Item key={item.id} item={item} active={current === item.id} count={item.count ? (counts[item.count] ?? 0) : undefined} />
      ))}
    </div>
  );
}

function SettingsGroup({ group, current }: { group: NavGroup; current?: string }) {
  const t = useT("shell");
  const pathname = usePathname();
  const { settingsOpen } = useShellState();
  const inSettings = group.items.some((i) => i.id === current);
  const open = settingsOpen || inSettings;
  const [first, ...rest] = group.items;
  return (
    <div className="flex flex-col gap-px">
      <div className="flex items-center gap-0.5">
        <div className="min-w-0 flex-1">
          <Item item={first} active={current === first.id && pathname === first.href} />
        </div>
        <button
          type="button"
          onClick={() => patchShell({ settingsOpen: !open })}
          aria-expanded={open}
          aria-controls="nav-settings"
          aria-label={open ? t("nav.hideSettings") : t("nav.showSettings")}
          className={cn("flex size-8 shrink-0 items-center justify-center rounded-control text-ink-4 hover:bg-hover hover:text-ink", HIDE_C)}
        >
          <ShellIcon name="chevronDown" size={14} className={cn("transition-transform duration-200", !open && "-rotate-90 rtl:rotate-90")} />
        </button>
      </div>
      {open && (
        <div id="nav-settings" className={cn("ms-[19px] flex flex-col gap-px border-s border-line ps-2", HIDE_C)}>
          {rest.map((item) => (
            <Link
              key={item.id}
              href={item.href}
              aria-current={current === item.id ? "page" : undefined}
              className={cn(
                "flex h-7 items-center rounded-[7px] px-2 text-[13px] transition-colors",
                current === item.id ? "bg-panel font-medium text-ink shadow-raise hover:text-ink" : "text-ink-3 hover:bg-hover hover:text-ink",
              )}
            >
              {t(`nav.${item.id}`)}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

/** One floating tooltip for the collapsed rail (fixed, so the scrolling nav never clips it). */
function RailTooltip({ root }: { root: React.RefObject<HTMLElement | null> }) {
  const [tip, setTip] = useState<{ text: string; top: number; left: number } | null>(null);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const show = (e: Event) => {
      const target = (e.target as HTMLElement).closest<HTMLElement>("[data-tip]");
      const collapsed = el.dataset.c === "true" || (el.dataset.c === "auto" && window.innerWidth < 1280);
      if (!target || !collapsed) return setTip(null);
      const r = target.getBoundingClientRect();
      const rtl = document.documentElement.dir === "rtl";
      setTip({ text: target.dataset.tip ?? "", top: r.top + r.height / 2, left: rtl ? r.left - 10 : r.right + 10 });
    };
    const hide = () => setTip(null);
    el.addEventListener("pointerover", show);
    el.addEventListener("focusin", show);
    el.addEventListener("pointerleave", hide);
    el.addEventListener("focusout", hide);
    el.addEventListener("scroll", hide, true);
    return () => {
      el.removeEventListener("pointerover", show);
      el.removeEventListener("focusin", show);
      el.removeEventListener("pointerleave", hide);
      el.removeEventListener("focusout", hide);
      el.removeEventListener("scroll", hide, true);
    };
  }, [root]);
  if (!tip) return null;
  return (
    <div
      aria-hidden="true"
      style={{ top: tip.top, left: tip.left }}
      className="pointer-events-none fixed z-[120] -translate-y-1/2 whitespace-nowrap rounded-[7px] bg-ink px-2 py-1 text-[12px] font-medium text-on-ink shadow-lift rtl:-translate-x-full"
    >
      {tip.text}
    </div>
  );
}

export function Sidebar() {
  const t = useT("shell");
  const pathname = usePathname();
  const session = useSession();
  const aiEnabled = useAiEnabled();
  const counts = useCounts();
  const { sidebarCollapsed } = useShellState();
  const ref = useRef<HTMLElement>(null);
  const groups = visibleNav({ can: session.can, aiEnabled });
  const current = currentItemId(pathname);
  const work = groups.filter((g) => g.id !== "settings");
  const settings = groups.find((g) => g.id === "settings");
  const c = sidebarCollapsed === null ? "auto" : String(sidebarCollapsed);

  const toggle = () => patchShell((s) => ({ sidebarCollapsed: !resolvedCollapsed(s.sidebarCollapsed) }));
  useShortcut({ id: "sidebar", keys: "mod+\\", group: "general", label: t("shortcuts.sidebar"), run: toggle, allowInInput: true });
  const collapsedNow = c === "true";

  return (
    <nav
      ref={ref}
      aria-label={t("nav.primary")}
      data-c={c}
      className={cn(
        "shell-sidebar group/sb sticky top-0 z-30 hidden h-dvh w-[248px] shrink-0 flex-col transition-[width] duration-[240ms] ease-[cubic-bezier(.16,1,.3,1)] shell:flex",
        "data-[c=true]:w-16 max-[1279.98px]:data-[c=auto]:w-16",
      )}
    >
      <div className="flex h-14 shrink-0 items-center gap-1 px-3 group-data-[c=true]/sb:justify-center group-data-[c=true]/sb:px-0 max-[1279.98px]:group-data-[c=auto]/sb:justify-center max-[1279.98px]:group-data-[c=auto]/sb:px-0">
        <Link href="/" aria-label={t("brand.home")} className="hit-y flex min-w-0 items-center gap-2 rounded-control px-1.5 py-1">
          <LogoMark id="sb" width={30} height={20} />
          <span className={HIDE_C}>
            <Wordmark className="text-[16.5px]" />
          </span>
        </Link>
        <button
          type="button"
          onClick={toggle}
          aria-label={collapsedNow ? t("nav.expand") : t("nav.collapse")}
          aria-keyshortcuts="Meta+\"
          className={cn("hit ms-auto flex size-8 items-center justify-center rounded-control text-ink-4 transition-colors hover:bg-hover hover:text-ink", HIDE_C)}
        >
          <ShellIcon name="sidebar" size={16} />
        </button>
      </div>
      <div className="px-2.5 pb-1 group-data-[c=true]/sb:px-2 max-[1279.98px]:group-data-[c=auto]/sb:px-2">
        <WorkspaceSwitcher variant="sidebar" hideLabelClass={HIDE_C} />
      </div>
      <div className="shell-scroll flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden px-2.5 pb-3 group-data-[c=true]/sb:px-2 max-[1279.98px]:group-data-[c=auto]/sb:px-2">
        {work.map((g) => (
          <Group key={g.id} group={g} current={current} counts={counts} />
        ))}
        <div className="min-h-4 flex-1" />
        {settings && (
          <div className="border-t border-line pt-2">
            <SettingsGroup group={settings} current={current} />
          </div>
        )}
        <button
          type="button"
          onClick={toggle}
          aria-label={t("nav.expand")}
          className={cn("mx-auto mt-2 size-8 shrink-0 items-center justify-center rounded-control pointer-coarse:size-11 text-ink-4 hover:bg-hover hover:text-ink", "hidden group-data-[c=true]/sb:flex max-[1279.98px]:group-data-[c=auto]/sb:flex")}
          data-tip={t("nav.expand")}
        >
          <ShellIcon name="sidebar" size={16} className="rtl:-scale-x-100" />
        </button>
      </div>
      <RailTooltip root={ref} />
    </nav>
  );
}
