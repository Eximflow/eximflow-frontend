"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n";

export interface Option<K extends string> {
  key: K;
  label: string;
}

/** Small segmented control used inside popovers (aria-pressed buttons). */
export function Seg<K extends string>({ options, value, onChange, label }: { options: Option<K>[]; value: K; onChange: (k: K) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex gap-0.5 rounded-control bg-canvas p-[3px]">
      {options.map((o) => {
        const on = o.key === value;
        return (
          <button
            key={o.key}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(o.key)}
            className={cn("h-7 flex-1 rounded-md px-2 text-[12.5px] max-shell:h-9", on ? "bg-white font-semibold text-ink shadow-tab" : "text-ink-3 hover:text-ink")}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex items-center justify-between gap-2.5 text-[13px] text-ink-2">
      {label}
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn("relative h-5 w-[34px] shrink-0 rounded-[10px] transition-colors", checked ? "bg-action" : "bg-ink-6")}
      >
        <span className={cn("absolute left-0.5 top-0.5 size-4 rounded-full bg-white transition-transform", checked && "translate-x-3.5")} />
      </button>
    </label>
  );
}

/** Round icon button (Filter, Display options). */
export function IconButton({ label, active, onClick, children, expanded, badge }: { label: string; active?: boolean; onClick: () => void; children: ReactNode; expanded?: boolean; badge?: number }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-expanded={expanded}
      onClick={onClick}
      className={cn(
        "press relative inline-flex size-8 shrink-0 items-center justify-center rounded-full border border-control text-ink-3 hover:bg-canvas max-shell:size-11",
        active ? "bg-[#F1F1EE]" : "bg-white",
      )}
    >
      {children}
      {!!badge && (
        <span aria-hidden="true" className="absolute -right-1 -top-1 flex size-4 items-center justify-center rounded-full bg-action text-[10px] font-semibold text-white">
          {badge}
        </span>
      )}
    </button>
  );
}

/** Popover anchored under the toolbar; closes on Escape and outside click. */
export function Popover({ open, onClose, label, children, className }: { open: boolean; onClose: () => void; label: string; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (ref.current && !ref.current.contains(t) && !(t instanceof Element && t.closest("[data-popover-trigger]"))) onClose();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={label}
      className={cn(
        "absolute right-0 top-10 z-40 flex w-[300px] max-w-[calc(100vw-32px)] animate-up flex-col gap-3.5 rounded-card border border-control bg-white p-3.5 shadow-[0_18px_44px_-14px_rgb(24_24_27/0.28)] [animation-duration:0.2s] max-shell:top-12",
        className,
      )}
    >
      {children}
    </div>
  );
}

const FilterIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <path d="M4 6h16M7 12h10M10 18h4" />
  </svg>
);

const DisplayIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
    <circle cx="16" cy="7" r="2" />
    <circle cx="10" cy="17" r="2" />
  </svg>
);

export interface DisplayOptions<G extends string> {
  groupOptions: Option<G>[];
  groupBy: G;
  onGroupBy: (g: G) => void;
  showEmpty: boolean;
  onShowEmpty: (v: boolean) => void;
}

/**
 * Toolbar above a page's records: view tabs on the left; count, search, Filter and Display options on the right.
 * Display options (grouping) only apply to grouped views, so the page passes them only there.
 */
export function ViewToolbar<G extends string>({
  tabs,
  search,
  countText,
  filter,
  filterCount = 0,
  display,
}: {
  tabs: ReactNode;
  search?: ReactNode;
  countText: string;
  /** Filter popover body; omit to hide the Filter button. */
  filter?: ReactNode;
  filterCount?: number;
  display?: DisplayOptions<G>;
}) {
  const t = useT("patterns");
  const [open, setOpen] = useState<"display" | "filter" | null>(null);
  const close = () => setOpen(null);
  return (
    <div className="relative z-20 flex animate-up flex-wrap items-center justify-between gap-x-2 gap-y-2.5">
      {tabs}
      <div className="flex min-w-0 items-center gap-1.5 max-md:w-full">
        {/* With a search field there is no room for the count on smaller screens; without one it leads the row. */}
        <span className={cn("mr-1 whitespace-nowrap text-[12.5px] text-ink-4", search ? "max-lg:hidden" : "max-md:mr-auto")} aria-live="polite">
          {countText}
        </span>
        {search}
        {filter !== undefined && (
          <span data-popover-trigger>
            <IconButton label={filterCount ? t("viewsUi.toolbar.filterActive", { count: filterCount }) : t("viewsUi.toolbar.filter")} active={open === "filter" || filterCount > 0} expanded={open === "filter"} onClick={() => setOpen(open === "filter" ? null : "filter")} badge={filterCount}>
              <FilterIcon />
            </IconButton>
          </span>
        )}
        {display && (
          <span data-popover-trigger>
            <IconButton label={t("viewsUi.toolbar.display")} active={open === "display"} expanded={open === "display"} onClick={() => setOpen(open === "display" ? null : "display")}>
              <DisplayIcon />
            </IconButton>
          </span>
        )}
      </div>
      <Popover open={open === "filter"} onClose={close} label={t("viewsUi.toolbar.filter")}>
        {filter}
      </Popover>
      {display && (
        <Popover open={open === "display"} onClose={close} label={t("viewsUi.toolbar.display")}>
          <div className="flex flex-col gap-1.5">
            <span className="text-[12px] text-ink-4">{t("viewsUi.toolbar.groupBy")}</span>
            <Seg options={display.groupOptions} value={display.groupBy} onChange={display.onGroupBy} label={t("viewsUi.toolbar.groupBy")} />
          </div>
          <Switch checked={display.showEmpty} onChange={display.onShowEmpty} label={t("viewsUi.toolbar.showEmpty")} />
          <div className="border-t border-line-soft pt-2.5 text-[12px] text-ink-4">{t("viewsUi.toolbar.savedHint")}</div>
        </Popover>
      )}
    </div>
  );
}
