"use client";

// W-01 List page — filter bar: quick chips, typed filter builder, search, group, sort, density. All in the URL.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { formatDay } from "@/lib/dates";
import { IconChevronDown, IconClose, IconFilter, IconPlus, IconSearch } from "@/components/ui/icons";
import { usePageSearch } from "@/components/search/find";
import { Checkbox } from "../_adapters/display";
import { Menu, Popover } from "../_adapters/menu";
import { usePatternsT, type PatternsT } from "../i18n";
import { IconDensity, IconGroup, IconSort } from "@/components/ui/icons";
import { packTerm, useWorkspacePacks, type WorkspacePacks } from "../packs";
import { arityOf, defaultOperator, isComplete, operatorsFor, type FilterClause, type FilterField, type FilterOption, type Operator } from "./filters";
import type { ListState, SortSpec } from "./url-state";

export interface GroupOption {
  id: string;
  label: string;
}

export interface SortOption {
  id: string;
  label: string;
}

/** The field's label, following the workspace's home pack for pack-aware fields. */
export function fieldLabel(field: Pick<FilterField<unknown>, "label" | "packTerm">, packs: WorkspacePacks): string {
  return field.packTerm ? packTerm(field.packTerm, packs.home) : field.label;
}

/** Fields offered: pack-limited fields only when one of their packs is enabled. */
export function visibleFields<Row>(fields: FilterField<Row>[], packs: WorkspacePacks): FilterField<Row>[] {
  return fields.filter((f) => !f.packs || f.packs.some((p) => packs.enabled.includes(p)));
}

export function operatorLabel(t: PatternsT, op: Operator, field: FilterField<unknown>): string {
  if (field.type === "date") {
    if (op === "gt" || op === "gte") return t("filter.op.after");
    if (op === "lt" || op === "lte") return t("filter.op.before");
  }
  return t(`filter.op.${op}`);
}

function valueText(t: PatternsT, field: FilterField<unknown>, v: string, known: FilterOption[]): string {
  if (field.type === "user" && v === "me") return t("filter.me");
  if (field.type === "date" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return formatDay(v, { day: "numeric", month: "short", year: "numeric" });
  return known.find((o) => o.value === v)?.label ?? field.options?.find((o) => o.value === v)?.label ?? v;
}

/** "Status is any of Planning, Booked" — what a chip says. */
export function clauseText(t: PatternsT, c: FilterClause, field: FilterField<unknown>, packs: WorkspacePacks, known: FilterOption[] = []): { field: string; op: string; value: string } {
  const label = fieldLabel(field, packs);
  const op = operatorLabel(t, c.op, field);
  const vals = c.values.map((v) => valueText(t, field, v, known));
  let value = "";
  if (c.op === "between") value = t("filter.range", { from: vals[0] ?? "", to: vals[1] ?? "" });
  else if (c.op === "next_days" || c.op === "last_days") value = t("filter.days", { count: Number(c.values[0]) || 0 });
  else if (vals.length > 2) value = t("filter.manyValues", { first: vals[0], count: vals.length - 1 });
  else value = vals.join(", ");
  return { field: label, op, value };
}

// ---------- the builder ----------

function OptionList({ field, selected, onChange }: { field: FilterField<unknown>; selected: string[]; onChange: (v: string[], known: FilterOption[]) => void }) {
  const t = usePatternsT();
  const [q, setQ] = useState("");
  const [loaded, setLoaded] = useState<FilterOption[] | null>(null);
  const [loading, setLoading] = useState(false);
  const { loadOptions } = field;
  useEffect(() => {
    if (!loadOptions) return;
    let live = true;
    const id = setTimeout(() => {
      setLoading(true);
      loadOptions(q)
        .then((opts) => live && setLoaded(opts))
        .catch(() => live && setLoaded([]))
        .finally(() => live && setLoading(false));
    }, 150);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [q, loadOptions]);
  const base = loaded ?? field.options ?? [];
  const withMe = field.type === "user" ? [{ value: "me", label: t("filter.me") }, ...base.filter((o) => o.value !== "me")] : base;
  const shown = loadOptions ? withMe : withMe.filter((o) => o.label.toLowerCase().includes(q.toLowerCase()));
  const many = withMe.length > 7 || !!loadOptions;
  return (
    <div className="flex flex-col gap-1">
      {many && (
        <input
          data-autofocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("filter.searchOptions")}
          aria-label={t("filter.searchOptions")}
          className="h-8 rounded-control border border-control bg-panel px-2.5 text-[13px] outline-none focus:border-action touch:h-11"
        />
      )}
      <div role="group" aria-label={field.label} className="flex max-h-[240px] flex-col overflow-auto py-0.5">
        {loading && shown.length === 0 && <span className="px-2 py-2 text-[12.5px] text-ink-4">{t("common.loading")}</span>}
        {!loading && shown.length === 0 && <span className="px-2 py-2 text-[12.5px] text-ink-4">{t("filter.noOptions")}</span>}
        {shown.map((o) => {
          const on = selected.includes(o.value);
          return (
            <label key={o.value} className="flex min-h-8 cursor-pointer items-center gap-2.5 rounded-control px-2 text-[13px] text-ink-2 hover:bg-hover touch:min-h-11">
              <Checkbox checked={on} onChange={() => onChange(on ? selected.filter((x) => x !== o.value) : [...selected, o.value], withMe)} />
              <span className="min-w-0 flex-1 truncate">{o.label}</span>
              {o.hint && <span className="mono text-[11px] text-ink-4">{o.hint}</span>}
            </label>
          );
        })}
      </div>
    </div>
  );
}

const INPUT = "h-8 w-full min-w-0 rounded-control border border-control bg-panel px-2.5 text-[13px] text-ink outline-none focus:border-action touch:h-11";

function ValueEditor({ field, clause, onChange }: { field: FilterField<unknown>; clause: FilterClause; onChange: (values: string[], known?: FilterOption[]) => void }) {
  const t = usePatternsT();
  const arity = arityOf(clause.op);
  if (arity === 0) return null;
  if (arity === "many") return <OptionList field={field} selected={clause.values} onChange={onChange} />;
  if (clause.op === "next_days" || clause.op === "last_days")
    return (
      <label className="flex items-center gap-2 text-[13px] text-ink-3">
        <input data-autofocus type="number" min={1} inputMode="numeric" className={cn(INPUT, "w-20")} value={clause.values[0] ?? ""} onChange={(e) => onChange([e.target.value])} aria-label={t("filter.daysLabel")} />
        {t("filter.daysUnit")}
      </label>
    );
  const type = field.type === "date" ? "date" : "text";
  const numeric = field.type === "number" || field.type === "money";
  const input = (i: number, label: string) => (
    <input
      data-autofocus={i === 0 ? true : undefined}
      type={type}
      inputMode={numeric ? "decimal" : undefined}
      value={clause.values[i] ?? ""}
      onChange={(e) => {
        const next = [...clause.values];
        next[i] = e.target.value;
        onChange(next);
      }}
      aria-label={label}
      placeholder={numeric ? "0.00" : undefined}
      className={cn(INPUT, numeric && "mono text-end")}
    />
  );
  if (arity === 2)
    return (
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        {input(0, t("filter.from"))}
        <span className="text-[12px] text-ink-4">{t("filter.and")}</span>
        {input(1, t("filter.to"))}
      </div>
    );
  return input(0, t("filter.value"));
}

function ClauseEditor<Row>({ fields, initial, onApply, onRemove, onCancel }: { fields: FilterField<Row>[]; initial?: FilterClause; onApply: (c: FilterClause, known: FilterOption[]) => void; onRemove?: () => void; onCancel: () => void }) {
  const t = usePatternsT();
  const packs = useWorkspacePacks();
  const [clause, setClause] = useState<FilterClause | null>(initial ?? null);
  const [known, setKnown] = useState<FilterOption[]>([]);
  const [q, setQ] = useState("");
  const field = clause ? (fields.find((f) => f.id === clause.field) as FilterField<unknown> | undefined) : undefined;

  if (!clause || !field) {
    const shown = fields.filter((f) => fieldLabel(f, packs).toLowerCase().includes(q.toLowerCase()));
    const groups = [...new Set(shown.map((f) => f.group ?? ""))];
    return (
      <div className="flex w-[min(300px,calc(100vw-32px))] flex-col gap-1 p-2">
        <input data-autofocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("filter.pickField")} aria-label={t("filter.pickField")} className={INPUT} />
        <div className="flex max-h-[300px] flex-col overflow-auto">
          {groups.map((g) => (
            <div key={g || "_"} className="flex flex-col">
              {g && <div className="px-2 pb-1 pt-2 text-[11px] font-medium uppercase tracking-[0.06em] text-ink-4">{g}</div>}
              {shown
                .filter((f) => (f.group ?? "") === g)
                .map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setClause({ field: f.id, op: defaultOperator(f as FilterField<unknown>), values: [] })}
                    className="flex min-h-8 items-center justify-between gap-2 rounded-control px-2 text-start text-[13px] text-ink-2 hover:bg-hover focus-visible:bg-hover touch:min-h-11"
                  >
                    <span className="truncate">{fieldLabel(f, packs)}</span>
                    <span className="text-[11px] text-ink-4">{t(`filter.type.${f.type}`)}</span>
                  </button>
                ))}
            </div>
          ))}
          {shown.length === 0 && <p className="m-0 px-2 py-3 text-[12.5px] text-ink-4">{t("filter.noFields")}</p>}
        </div>
      </div>
    );
  }

  const ops = operatorsFor(field);
  const ready = isComplete(clause);
  return (
    <form noValidate
      className="flex w-[min(320px,calc(100vw-32px))] flex-col gap-2.5 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) onApply(clause, known);
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-semibold">{fieldLabel(field, packs)}</span>
        {!initial && (
          <button type="button" onClick={() => setClause(null)} className="text-[12px] text-ink-4 hover:text-ink">
            {t("filter.changeField")}
          </button>
        )}
      </div>
      {ops.length > 1 && (
        <select
          value={clause.op}
          onChange={(e) => {
            const op = e.target.value as Operator;
            const keep = arityOf(op) === arityOf(clause.op);
            setClause({ ...clause, op, values: keep ? clause.values : [] });
          }}
          aria-label={t("filter.operator")}
          className={INPUT}
        >
          {ops.map((op) => (
            <option key={op} value={op}>
              {operatorLabel(t, op, field)}
            </option>
          ))}
        </select>
      )}
      <ValueEditor
        field={field}
        clause={clause}
        onChange={(values, k) => {
          setClause({ ...clause, values });
          if (k) setKnown(k);
        }}
      />
      <div className="flex items-center justify-between gap-2 pt-1">
        {onRemove ? (
          <button type="button" onClick={onRemove} className="h-8 rounded-control px-2 text-[12.5px] text-block-ink hover:bg-block-tint touch:h-11">
            {t("filter.remove")}
          </button>
        ) : (
          <button type="button" onClick={onCancel} className="h-8 rounded-control px-2 text-[12.5px] text-ink-3 hover:bg-hover touch:h-11">
            {t("common.cancel")}
          </button>
        )}
        <button type="submit" disabled={!ready} className="h-8 rounded-control bg-ink px-3 text-[12.5px] font-medium text-on-ink disabled:opacity-40 touch:h-11">
          {t("filter.apply")}
        </button>
      </div>
    </form>
  );
}

// ---------- chips ----------

const CHIP = "press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[12.5px] transition-colors touch:h-11 max-md:px-3.5";

function ActiveChip<Row>({ clause, fields, onChange, onRemove, known }: { clause: FilterClause; fields: FilterField<Row>[]; onChange: (c: FilterClause, k: FilterOption[]) => void; onRemove: () => void; known: FilterOption[] }) {
  const t = usePatternsT();
  const packs = useWorkspacePacks();
  const field = fields.find((f) => f.id === clause.field) as FilterField<unknown> | undefined;
  if (!field) return null;
  const txt = clauseText(t, clause, field, packs, known);
  return (
    <span className="inline-flex shrink-0 items-center overflow-hidden rounded-full border border-action/30 bg-action-tint text-[12.5px] text-ink">
      <Popover
        label={t("filter.editFilter", { field: txt.field })}
        trigger={(p) => (
          <button {...p} ref={p.ref as (el: HTMLButtonElement | null) => void} type="button" className="flex h-8 items-center gap-1 ps-3 pe-1.5 hover:bg-action/10 touch:h-11">
            <span className="text-ink-3">{txt.field}</span>
            <span className="text-ink-4">{txt.op}</span>
            {txt.value && <span className="max-w-[220px] truncate font-medium">{txt.value}</span>}
          </button>
        )}
      >
        {(close) => (
          <ClauseEditor
            fields={fields}
            initial={clause}
            onApply={(c, k) => {
              onChange(c, k);
              close();
            }}
            onRemove={() => {
              onRemove();
              close();
            }}
            onCancel={close}
          />
        )}
      </Popover>
      <button type="button" onClick={onRemove} aria-label={t("filter.removeNamed", { field: txt.field })} className="flex h-8 w-7 items-center justify-center text-ink-4 hover:bg-action/10 hover:text-ink touch:h-11 max-md:w-10">
        <IconClose size={12} />
      </button>
    </span>
  );
}

// ---------- search ----------

export function ListSearch({ value, onChange, placeholder, className }: { value: string; onChange: (v: string) => void; placeholder: string; className?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  // ⌘F / Ctrl+F focuses the list's own search instead of opening the page find bar.
  usePageSearch(ref);
  const [draft, setDraft] = useState(value);
  const [prev, setPrev] = useState(value);
  if (prev !== value) {
    setPrev(value);
    setDraft(value);
  }
  useEffect(() => {
    if (draft === value) return;
    const id = setTimeout(() => onChange(draft), 220);
    return () => clearTimeout(id);
  }, [draft, value, onChange]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.key !== "/" || e.metaKey || e.ctrlKey || el.closest("input, textarea, select, [contenteditable=true]")) return;
      e.preventDefault();
      ref.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <label className={cn("relative flex min-w-0 items-center", className)}>
      <IconSearch size={14} className="pointer-events-none absolute start-2.5 text-ink-4" />
      <input
        ref={ref}
        type="search"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && draft) {
            e.stopPropagation();
            setDraft("");
            onChange("");
          }
        }}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-8 w-full rounded-control border border-control bg-panel ps-8 pe-7 text-[13px] text-ink outline-none transition-colors placeholder:text-ink-4 focus:border-action touch:h-11 [&::-webkit-search-cancel-button]:hidden"
      />
      {!draft && <kbd className="mono pointer-events-none absolute end-2 rounded border border-control px-1 text-[10.5px] text-ink-4 max-md:hidden">/</kbd>}
      {draft && (
        <button
          type="button"
          onClick={() => {
            setDraft("");
            onChange("");
          }}
          aria-label={placeholder}
          className="absolute end-1 flex size-6 items-center justify-center rounded text-ink-4 hover:text-ink touch:end-0.5 touch:size-11"
        >
          <IconClose size={12} />
        </button>
      )}
    </label>
  );
}

// ---------- the bar ----------

export interface FilterBarProps<Row> {
  list: ListState<Row>;
  searchPlaceholder?: string;
  groupOptions?: GroupOption[];
  sortOptions?: SortOption[];
  /** Hide the density toggle (boards, calendars). */
  density?: boolean;
  /** Extra controls on the right (column picker, saved views). */
  extra?: ReactNode;
  className?: string;
}

function ToolButton({ icon, label, value, ...rest }: { icon: ReactNode; label: string; value?: string } & React.ComponentProps<"button">) {
  return (
    <button type="button" {...rest} className={cn("press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-control border border-control bg-panel px-2.5 text-[12.5px] text-ink-3 hover:bg-subtle hover:text-ink touch:h-11 touch:min-w-11 touch:justify-center", rest.className)}>
      <span className="text-ink-4">{icon}</span>
      <span className="max-lg:sr-only">{label}</span>
      {value && <span className="font-medium text-ink max-lg:hidden">{value}</span>}
      <IconChevronDown size={12} className="text-ink-4 max-lg:hidden" />
    </button>
  );
}

export function FilterBar<Row>({ list, searchPlaceholder, groupOptions = [], sortOptions = [], density = true, extra, className }: FilterBarProps<Row>) {
  const t = usePatternsT();
  const packs = useWorkspacePacks();
  const fields = useMemo(() => visibleFields(list.fields, packs), [list.fields, packs]);
  const [known, setKnown] = useState<FilterOption[]>([]);
  const remember = (k: FilterOption[]) => setKnown((prev) => [...prev, ...k.filter((o) => !prev.some((p) => p.value === o.value))]);

  const sort0 = list.sort[0];
  const sortLabel = sort0 ? sortOptions.find((s) => s.id === sort0.id)?.label : undefined;
  const groupLabel = list.group ? groupOptions.find((g) => g.id === list.group)?.label : undefined;

  const setSort = (id: string) => {
    const desc = sort0?.id === id ? !sort0.desc : false;
    const next: SortSpec[] = [{ id, desc }, ...list.sort.filter((s) => s.id !== id)].slice(0, 2);
    list.set({ sort: next });
  };

  return (
    <div className={cn("flex flex-col gap-2", className)} role="search" aria-label={t("filter.barLabel")}>
      <div className="flex flex-wrap items-center gap-2">
        <ListSearch value={list.q} onChange={(q) => list.set({ q }, { history: "replace" })} placeholder={searchPlaceholder ?? t("filter.search")} className="w-[260px] max-md:order-1 max-md:w-auto max-md:min-w-0 max-md:flex-1" />
        <div className="-mx-4 flex min-w-0 flex-1 items-center gap-2 overflow-x-auto px-4 [scrollbar-width:none] max-wide:order-3 max-wide:basis-full md:mx-0 md:px-0 wide:flex-wrap wide:overflow-visible">
          {list.quickFilters.map((qf) => {
            const on = list.quick.includes(qf.id);
            return (
              <button
                key={qf.id}
                type="button"
                aria-pressed={on}
                onClick={() => list.toggleQuick(qf.id)}
                className={cn(CHIP, on ? "border-ink bg-ink font-medium text-on-ink" : "border-control bg-panel text-ink-3 hover:bg-subtle hover:text-ink")}
              >
                {qf.label}
                {qf.count !== undefined && <span className={cn("mono text-[11.5px]", on ? "text-on-ink/70" : "text-ink-4")}>{qf.count}</span>}
              </button>
            );
          })}
          {list.filters.map((c, i) => (
            <ActiveChip
              key={`${c.field}-${i}`}
              clause={c}
              fields={fields}
              known={known}
              onChange={(next, k) => {
                remember(k);
                list.setFilters(list.filters.map((x, j) => (j === i ? next : x)));
              }}
              onRemove={() => list.setFilters(list.filters.filter((_, j) => j !== i))}
            />
          ))}
          {fields.length > 0 && (
            <Popover
              label={t("filter.add")}
              trigger={(p) => (
                <button {...p} ref={p.ref as (el: HTMLButtonElement | null) => void} type="button" className={cn(CHIP, "border-dashed border-ink-6 bg-panel text-ink-3 hover:bg-subtle hover:text-ink")}>
                  {list.filters.length ? <IconPlus size={12} /> : <IconFilter size={13} />}
                  {list.filters.length ? t("filter.addShort") : t("filter.add")}
                </button>
              )}
            >
              {(close) => (
                <ClauseEditor
                  fields={fields}
                  onApply={(c, k) => {
                    remember(k);
                    list.setFilters([...list.filters, c]);
                    close();
                  }}
                  onCancel={close}
                />
              )}
            </Popover>
          )}
          {list.isFiltered && (
            <button type="button" onClick={list.reset} className="h-8 shrink-0 rounded-control px-2 text-[12.5px] text-ink-4 hover:text-ink touch:h-11">
              {t("filter.clearAll")}
            </button>
          )}
        </div>
        <div className="flex items-center gap-1.5 max-md:order-2 max-wide:ms-auto">
          {groupOptions.length > 0 && (
            <Menu
              label={t("filter.groupBy")}
              trigger={(p) => <ToolButton {...p} ref={p.ref as (el: HTMLButtonElement | null) => void} icon={<IconGroup size={14} />} label={t("filter.group")} value={groupLabel} aria-label={groupLabel ? t("filter.groupedBy", { field: groupLabel }) : t("filter.groupBy")} />}
              items={[
                { id: "none", label: t("filter.noGrouping"), checked: list.group === null, onSelect: () => list.set({ group: null }) },
                ...groupOptions.map((g, i) => ({ id: g.id, label: g.label, separator: i === 0, checked: list.group === g.id, onSelect: () => list.set({ group: g.id }) })),
              ]}
            />
          )}
          {sortOptions.length > 0 && (
            <Menu
              label={t("filter.sortBy")}
              trigger={(p) => (
                <ToolButton
                  {...p}
                  ref={p.ref as (el: HTMLButtonElement | null) => void}
                  icon={<IconSort size={14} />}
                  label={t("filter.sort")}
                  value={sortLabel ? `${sortLabel} ${sort0?.desc ? "↓" : "↑"}` : undefined}
                  aria-label={sortLabel ? t("filter.sortedBy", { field: sortLabel, direction: sort0?.desc ? t("filter.descending") : t("filter.ascending") }) : t("filter.sortBy")}
                />
              )}
              items={[
                ...sortOptions.map((s) => ({
                  id: s.id,
                  label: s.label,
                  checked: sort0?.id === s.id,
                  hint: sort0?.id === s.id ? (sort0.desc ? "↓" : "↑") : undefined,
                  onSelect: () => setSort(s.id),
                })),
                list.sort.length > 0 && { id: "clear", label: t("filter.clearSort"), separator: true, onSelect: () => list.set({ sort: [] }) },
              ]}
            />
          )}
          {density && (
            <Menu
              label={t("filter.density")}
              trigger={(p) => (
                <button {...p} ref={p.ref as (el: HTMLButtonElement | null) => void} type="button" aria-label={t("filter.density")} className="press flex size-8 items-center justify-center rounded-control border border-control bg-panel text-ink-4 hover:bg-subtle hover:text-ink touch:size-11">
                  <IconDensity size={14} />
                </button>
              )}
              items={[
                { id: "comfortable", label: t("filter.comfortable"), checked: list.density === "comfortable", onSelect: () => list.set({ density: "comfortable" }) },
                { id: "compact", label: t("filter.compact"), checked: list.density === "compact", onSelect: () => list.set({ density: "compact" }) },
              ]}
            />
          )}
          {extra}
        </div>
      </div>
    </div>
  );
}
