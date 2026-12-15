"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { cn } from "@/lib/cn";
import { useFieldControl, withField, type FieldProps } from "./field";
import { useUiT } from "./i18n";
import { IconCheck, IconChevronsUpDown, IconClose } from "./icons";
import { Spinner } from "./button";
import { controlBorder, controlBox, controlFocusWithin, controlInvalid, touchTarget } from "./styles";

export interface Option {
  value: string;
  label: string;
  /** Secondary text on the end, e.g. a country or code. */
  hint?: string;
  /** A second line under the label (address, description). */
  description?: string;
  /** Options with the same group are listed under that heading. */
  group?: string;
  /** Extra words that should match a search (codes, aliases). */
  keywords?: string;
  disabled?: boolean;
  /** Leading visual (flag, avatar, icon). */
  leading?: ReactNode;
}

/** Keeps a top-layer list under (or above) its field, matching its width (min 280 px on wide pickers). */
function useAnchored(anchor: RefObject<HTMLElement | null>, open: boolean, minWidth = 0) {
  const list = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    const el = list.current;
    const a = anchor.current;
    if (!open || !el || !a) return;
    try {
      el.showPopover?.();
    } catch {
      /* already open, or no Popover API (tests) */
    }
    const place = () => {
      const r = a.getBoundingClientRect();
      const width = Math.min(Math.max(r.width, minWidth), window.innerWidth - 16);
      const below = window.innerHeight - r.bottom - 12;
      const above = r.top - 12;
      const want = Math.min(320, el.scrollHeight || 320);
      const up = below < want && above > below;
      const rtl = getComputedStyle(a).direction === "rtl";
      const left = rtl ? r.right - width : r.left;
      // The list inherits body zoom (TV breakpoints in globals.css), which would scale these viewport px again.
      const z = (el as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom || 1;
      el.style.left = `${Math.max(8, Math.min(left, window.innerWidth - width - 8)) / z}px`;
      el.style.width = `${width / z}px`;
      el.style.maxHeight = `${Math.max(140, Math.min(320, up ? above : below)) / z}px`;
      el.style.top = up ? "" : `${(r.bottom + 4) / z}px`;
      el.style.bottom = up ? `${(window.innerHeight - r.top + 4) / z}px` : "";
    };
    place();
    let raf = 0;
    const on = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(place);
    };
    window.addEventListener("scroll", on, true);
    window.addEventListener("resize", on);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", on, true);
      window.removeEventListener("resize", on);
      try {
        el.hidePopover?.();
      } catch {
        /* closed already */
      }
    };
  }, [open, anchor, minWidth]);
  return list;
}

function ListBox({
  id,
  listRef,
  options,
  active,
  isSelected,
  onPick,
  onHover,
  empty,
  footer,
  multi,
  loading,
}: {
  id: string;
  listRef: RefObject<HTMLUListElement | null>;
  options: Option[];
  active: number;
  isSelected: (v: string) => boolean;
  onPick: (o: Option) => void;
  onHover: (i: number) => void;
  empty: ReactNode;
  footer?: ReactNode;
  multi?: boolean;
  loading?: boolean;
}) {
  const t = useUiT();
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, listRef]);
  const headings = options.map((o, i) => (o.group && o.group !== options[i - 1]?.group ? o.group : null));
  return (
    <ul
      id={id}
      ref={listRef}
      role="listbox"
      aria-multiselectable={multi || undefined}
      aria-busy={loading || undefined}
      popover="manual"
      onMouseDown={(e) => e.preventDefault()}
      className="fixed inset-auto z-[130] m-0 flex list-none flex-col overflow-y-auto overscroll-contain rounded-card border border-line bg-panel p-1 text-ink shadow-[0_18px_44px_-14px_rgb(15_21_32/0.3)]"
    >
      {loading && options.length === 0 && (
        <li className="flex items-center gap-2 px-3 py-2.5 text-[13px] text-ink-4">
          <Spinner size={13} />
          {t("combobox.loading")}
        </li>
      )}
      {!loading && options.length === 0 && !footer && <li className="px-3 py-2.5 text-[13px] text-ink-4">{empty}</li>}
      {options.map((o, i) => {
        const heading = headings[i];
        const sel = isSelected(o.value);
        return (
          <li key={o.value} role="presentation">
            {heading && <div className="px-2.5 pb-1 pt-2 text-[11px] font-medium uppercase tracking-[0.06em] text-ink-4">{heading}</div>}
            <div
              id={`${id}-${i}`}
              data-index={i}
              role="option"
              aria-selected={sel}
              aria-disabled={o.disabled || undefined}
              onClick={() => !o.disabled && onPick(o)}
              onMouseMove={() => onHover(i)}
              className={cn("flex min-h-9 cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13.5px] touch:min-h-11", i === active && "bg-subtle", o.disabled && "cursor-not-allowed opacity-50")}
            >
              {multi && (
                <span aria-hidden="true" className={cn("flex size-4 shrink-0 items-center justify-center rounded-[5px] border", sel ? "border-action bg-action text-on-action" : "border-ink-6 bg-panel")}>
                  {sel && <IconCheck size={11} strokeWidth={3.4} />}
                </span>
              )}
              {o.leading && <span className="flex shrink-0 items-center">{o.leading}</span>}
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate">{o.label}</span>
                {o.description && <span className="truncate text-[12px] text-ink-4">{o.description}</span>}
              </span>
              {o.hint && <span className="mono shrink-0 text-[12px] text-ink-4">{o.hint}</span>}
              {!multi && sel && <IconCheck size={14} strokeWidth={2.2} className="shrink-0 text-action" />}
            </div>
          </li>
        );
      })}
      {footer}
    </ul>
  );
}

export function optionMatches(o: Option, q: string) {
  const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const hay = fold(`${o.label} ${o.hint ?? ""} ${o.description ?? ""} ${o.keywords ?? ""}`);
  return fold(q)
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => hay.includes(w));
}

export interface ComboboxProps extends FieldProps {
  value: string;
  onChange: (value: string, option?: Option) => void;
  options: Option[];
  placeholder?: string;
  emptyText?: string;
  invalid?: boolean;
  describedBy?: string;
  /** Offer to add what was typed when nothing matches exactly. */
  create?: { label: (query: string) => string; onCreate: (query: string) => void };
  leading?: ReactNode;
  /** Async: called as the person types (debounced 200 ms); pass server-filtered `options` back. */
  onQueryChange?: (query: string) => void;
  /** Prefer a full label to substring matches when accepting the first local result. */
  exactLabelFirst?: boolean;
  /** Options are already filtered by the server (async pickers). */
  serverFiltered?: boolean;
  loading?: boolean;
  /** The selected option when it isn't in `options` (async results). */
  selectedOption?: Option;
  disabled?: boolean;
  /** Minimum list width for pickers whose rows carry more detail. */
  listMinWidth?: number;
  clearable?: boolean;
  className?: string;
}

/** Debounce a value change callback. */
function useDebounced(fn: ((q: string) => void) | undefined, ms = 200) {
  const ref = useRef(fn);
  useEffect(() => {
    ref.current = fn;
  });
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** True between a keystroke and the debounced call: the list on screen is for an older query. */
  const [pending, setPending] = useState(false);
  useEffect(() => () => clearTimeout(timer.current), []);
  const call = (q: string) => {
    clearTimeout(timer.current);
    setPending(true);
    timer.current = setTimeout(() => {
      setPending(false);
      ref.current?.(q);
    }, ms);
  };
  return [call, pending] as const;
}

/** Type-to-filter picker (WAI-ARIA combobox + listbox), sync or async, with an optional "Add …" row. */
export function Combobox(props: ComboboxProps) {
  const { value, onChange, options, placeholder, emptyText, describedBy, create, leading, onQueryChange, serverFiltered, exactLabelFirst, loading, selectedOption, disabled, listMinWidth, clearable = true, className } = props;
  const t = useUiT();
  const f = useFieldControl({ ...props, describedBy });
  const listId = `${f.id}-list`;
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const [notify, notifyPending] = useDebounced(onQueryChange);
  // Async results lag the input: while a newer query is on its way, Enter/Tab must not pick from the old list.
  const stale = !!serverFiltered && (notifyPending || !!loading);
  const selected = options.find((o) => o.value === value) ?? (selectedOption?.value === value ? selectedOption : undefined);
  const filtered = useMemo(() => {
    if (!query || serverFiltered) return options;
    const matches = options.filter((o) => optionMatches(o, query));
    if (exactLabelFirst) {
      const label = query.trim().toLowerCase();
      const index = matches.findIndex((o) => o.label.toLowerCase() === label);
      if (index > 0) matches.unshift(...matches.splice(index, 1));
    }
    return matches;
  }, [options, query, serverFiltered, exactLabelFirst]);
  const q = query?.trim() ?? "";
  const canCreate = !!create && q.length > 1 && !options.some((o) => o.label.toLowerCase() === q.toLowerCase());
  const listRef = useAnchored(wrapRef, open, listMinWidth);

  const pick = (o: Option) => {
    onChange(o.value, o);
    setQuery(null);
    setOpen(false);
  };
  const add = () => {
    create?.onCreate(q);
    setQuery(null);
    setOpen(false);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    const count = filtered.length + (canCreate ? 1 : 0);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) setOpen(true);
      else if (count) setActive((a) => (a + (e.key === "ArrowDown" ? 1 : -1) + count) % count);
    } else if (e.key === "Home" && open && query === null) {
      e.preventDefault();
      setActive(0);
    } else if (e.key === "End" && open && query === null) {
      e.preventDefault();
      setActive(Math.max(0, count - 1));
    } else if (e.key === "Enter" && open) {
      e.preventDefault();
      if (stale) return;
      if (active < filtered.length) {
        if (!filtered[active].disabled) pick(filtered[active]);
      } else if (canCreate) add();
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      setQuery(null);
    } else if (e.key === "Tab" && open && query && !stale && filtered[active] && !filtered[active].disabled) {
      pick(filtered[active]);
    }
  };

  const node = (
    <div ref={wrapRef} aria-disabled={disabled || undefined} className={cn(controlBox, controlFocusWithin, f.invalid ? controlInvalid : controlBorder, disabled && "bg-subtle text-ink-4", !props.label && className)}>
      {(selected?.leading && query === null) ? <span className="flex shrink-0 items-center">{selected.leading}</span> : leading && <span className="flex shrink-0 items-center text-ink-4">{leading}</span>}
      <input
        ref={inputRef}
        id={f.id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && active < filtered.length ? `${listId}-${active}` : open && canCreate ? `${listId}-create` : undefined}
        aria-invalid={f.invalid || undefined}
        aria-describedby={f.describedBy}
        aria-required={f.required || undefined}
        autoComplete="off"
        disabled={disabled}
        value={query ?? selected?.label ?? ""}
        placeholder={placeholder ?? t("combobox.search")}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
          notify(e.target.value);
        }}
        onFocus={() => {
          // WAI-ARIA combobox: the list opens on click, typing or ArrowDown, not on focus (dialogs focus their first field).
          if (onQueryChange && query === null) onQueryChange("");
        }}
        onClick={() => {
          // Clearing an already empty input emits no change event. While the
          // selected label loads, keep the visible search empty until blur.
          if (loading && value && !selected && query === null) setQuery("");
          setOpen(true);
        }}
        onBlur={() => {
          setOpen(false);
          setQuery(null);
        }}
        onKeyDown={onKey}
        className="h-full min-w-0 flex-1 border-0 bg-transparent p-0 text-[13.5px] text-ink outline-none placeholder:text-ink-5 disabled:cursor-not-allowed"
      />
      {selected?.hint && query === null && <span className="mono shrink-0 text-[12px] text-ink-4">{selected.hint}</span>}
      {loading && open ? (
        <Spinner size={13} className="shrink-0 text-ink-4" />
      ) : value && !query && clearable && !disabled ? (
        <button
          type="button"
          tabIndex={-1}
          aria-label={t("input.clear")}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            onChange("");
            inputRef.current?.focus();
          }}
          className={cn("hit flex size-6 shrink-0 items-center justify-center rounded-md text-ink-4 hover:bg-subtle hover:text-ink", touchTarget)}
        >
          <IconClose size={12} />
        </button>
      ) : (
        <IconChevronsUpDown size={14} className="shrink-0 text-ink-5" />
      )}
      {open && (
        <ListBox
          id={listId}
          listRef={listRef}
          options={filtered}
          active={active}
          isSelected={(v) => v === value}
          onPick={pick}
          onHover={setActive}
          empty={emptyText ?? t("combobox.noMatches")}
          loading={loading}
          footer={
            canCreate ? (
              <li role="presentation">
                <div
                  id={`${listId}-create`}
                  role="option"
                  aria-selected={false}
                  onClick={add}
                  onMouseMove={() => setActive(filtered.length)}
                  className={cn("mt-1 flex min-h-9 cursor-pointer items-center gap-2 rounded-md border-t border-hairline px-2.5 py-1.5 text-[13.5px] font-medium text-action touch:min-h-11", active === filtered.length && "bg-subtle")}
                >
                  <span>+ {create!.label(q)}</span>
                </div>
              </li>
            ) : undefined
          }
        />
      )}
    </div>
  );
  return withField(props, f.id, node);
}

export interface SelectProps extends FieldProps {
  value: string;
  onChange: (value: string) => void;
  options: Option[];
  placeholder?: string;
  invalid?: boolean;
  describedBy?: string;
  className?: string;
  disabled?: boolean;
  size?: "sm" | "md";
  /** Shown when there is nothing to choose (default: "Nothing to choose"). */
  emptyText?: string;
}

/** Select-only combobox: a styled `<select>` with the same keyboard behaviour and type-ahead. */
export function Select(props: SelectProps) {
  const { value, onChange, options, placeholder, describedBy, className, disabled, size = "md" } = props;
  const t = useUiT();
  const f = useFieldControl({ ...props, describedBy });
  const listId = `${f.id}-list`;
  const btnRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const typed = useRef({ text: "", at: 0 });
  const selected = options.find((o) => o.value === value);
  const listRef = useAnchored(btnRef, open);

  const show = () => {
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  };
  const pick = (o: Option) => {
    // Like a native select: choosing the current option is not a change.
    if (o.value !== value) onChange(o.value);
    setOpen(false);
    btnRef.current?.focus();
  };
  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) show();
      else setActive((a) => (a + (e.key === "ArrowDown" ? 1 : -1) + options.length) % options.length);
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      setActive(e.key === "Home" ? 0 : options.length - 1);
    } else if ((e.key === "Enter" || e.key === " ") && open) {
      e.preventDefault();
      if (options[active] && !options[active].disabled) pick(options[active]);
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    } else if (e.key.length === 1 && /\S/.test(e.key)) {
      const now = Date.now();
      typed.current = { text: (now - typed.current.at < 700 ? typed.current.text : "") + e.key.toLowerCase(), at: now };
      const i = options.findIndex((o) => o.label.toLowerCase().startsWith(typed.current.text));
      if (i >= 0) {
        if (open) setActive(i);
        else if (options[i].value !== value) onChange(options[i].value);
      }
    }
  };

  const node = (
    <>
      <button
        ref={btnRef}
        id={f.id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        aria-invalid={f.invalid || undefined}
        aria-describedby={f.describedBy}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : show())}
        onBlur={() => setOpen(false)}
        onKeyDown={onKey}
        className={cn(
          controlBox,
          "cursor-pointer outline-none focus-visible:border-action focus-visible:ring-3 focus-visible:ring-action/15 disabled:cursor-not-allowed disabled:bg-subtle disabled:text-ink-4",
          size === "sm" && "h-8 text-[13px] in-data-[density=compact]:h-7",
          f.invalid ? controlInvalid : controlBorder,
          !props.label && className,
        )}
      >
        {selected?.leading && <span className="flex shrink-0 items-center">{selected.leading}</span>}
        <span className={cn("min-w-0 flex-1 truncate", !selected && "text-ink-4")}>{selected?.label ?? placeholder ?? t("combobox.choose")}</span>
        {selected?.hint && <span className="mono shrink-0 text-[12px] text-ink-4">{selected.hint}</span>}
        <IconChevronsUpDown size={14} className="shrink-0 text-ink-5" />
      </button>
      {open && <ListBox id={listId} listRef={listRef} options={options} active={active} isSelected={(v) => v === value} onPick={pick} onHover={setActive} empty={props.emptyText ?? t("combobox.nothingToChoose")} />}
    </>
  );
  return withField(props, f.id, node);
}

export interface MultiSelectProps extends FieldProps {
  value: string[];
  onChange: (value: string[]) => void;
  options: Option[];
  placeholder?: string;
  invalid?: boolean;
  disabled?: boolean;
  /** Collapse to "+3" after this many chips. */
  maxChips?: number;
  onQueryChange?: (q: string) => void;
  serverFiltered?: boolean;
  loading?: boolean;
  /** Options for selected values not in `options` (async). */
  selectedOptions?: Option[];
  className?: string;
}

/** Several values as chips + type-to-filter list. Backspace removes the last chip. */
export function MultiSelect(props: MultiSelectProps) {
  const { value, onChange, options, placeholder, disabled, maxChips = 6, onQueryChange, serverFiltered, loading, selectedOptions, className } = props;
  const t = useUiT();
  const f = useFieldControl(props);
  const listId = `${f.id}-list`;
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [notify, pending] = useDebounced(onQueryChange);
  const stale = !!serverFiltered && (pending || !!loading);
  const known = useMemo(() => new Map([...(selectedOptions ?? []), ...options].map((o) => [o.value, o])), [options, selectedOptions]);
  const filtered = useMemo(() => stale ? [] : query && !serverFiltered ? options.filter((o) => optionMatches(o, query)) : options, [options, query, serverFiltered, stale]);
  const listRef = useAnchored(wrapRef, open);
  const toggle = (v: string) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  const shown = value.slice(0, maxChips);
  const more = value.length - shown.length;
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) setOpen(true);
      else if (filtered.length) setActive((a) => (a + (e.key === "ArrowDown" ? 1 : -1) + filtered.length) % filtered.length);
    } else if (e.key === "Enter" && open) {
      e.preventDefault();
      const o = filtered[active];
      if (o && !o.disabled) toggle(o.value);
    } else if (e.key === "Backspace" && !query && value.length) {
      onChange(value.slice(0, -1));
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    }
  };
  const node = (
    <div
      ref={wrapRef}
      onMouseDown={(e) => {
        if (e.target !== inputRef.current) {
          e.preventDefault();
          inputRef.current?.focus();
        }
      }}
      aria-disabled={disabled || undefined}
      className={cn(controlBox, "h-auto min-h-9 flex-wrap gap-1 py-1 in-data-[density=compact]:h-auto in-data-[density=compact]:min-h-8 touch:h-auto touch:in-data-[density=compact]:h-auto touch:min-h-11", controlFocusWithin, f.invalid ? controlInvalid : controlBorder, disabled && "bg-subtle", !props.label && className)}
    >
      {shown.map((v) => {
        const o = known.get(v);
        return (
          <span key={v} className="inline-flex h-6 max-w-[200px] items-center gap-1 rounded-[6px] bg-subtle ps-2 pe-0.5 text-[12.5px] text-ink-2 ring-1 ring-line">
            {o?.leading}
            <span className="truncate">{o?.label ?? v}</span>
            {!disabled && (
              <button type="button" tabIndex={-1} aria-label={t("multiselect.remove", { label: o?.label ?? v })} onClick={() => toggle(v)} className="flex size-5 items-center justify-center rounded text-ink-4 hover:bg-line hover:text-ink">
                <IconClose size={10} />
              </button>
            )}
          </span>
        );
      })}
      {more > 0 && <span className="text-[12.5px] text-ink-4">{t("multiselect.more", { count: more })}</span>}
      <input
        ref={inputRef}
        id={f.id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && filtered[active] ? `${listId}-${active}` : undefined}
        aria-invalid={f.invalid || undefined}
        aria-describedby={f.describedBy}
        autoComplete="off"
        disabled={disabled}
        value={query}
        placeholder={value.length ? "" : (placeholder ?? t("combobox.search"))}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
          notify(e.target.value);
        }}
        onClick={() => setOpen(true)}
        onBlur={() => {
          setOpen(false);
          setQuery("");
          if (serverFiltered && query) notify("");
        }}
        onKeyDown={onKey}
        className="h-7 min-w-[80px] flex-1 border-0 bg-transparent p-0 text-[13.5px] text-ink outline-none placeholder:text-ink-5"
      />
      {open && <ListBox id={listId} listRef={listRef} options={filtered} active={active} isSelected={(v) => value.includes(v)} onPick={(o) => toggle(o.value)} onHover={setActive} empty={t("combobox.noMatches")} multi loading={loading || stale} />}
    </div>
  );
  return withField(props, f.id, node);
}

/** Resolve an option label for display outside a picker. */
export function useOptionLabel(options: Option[], value: string): string | undefined {
  return useMemo(() => options.find((o) => o.value === value)?.label, [options, value]);
}

