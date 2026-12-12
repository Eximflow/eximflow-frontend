"use client";

import { useMemo, useState } from "react";
import { ALERT_KINDS, ALERT_SEVERITIES, NO_FILTERS, filterCount, hasFilters, type AlertFilters, type AlertKind, type AlertSeverity } from "@/lib/api/alerts";
import { usePhone } from "@/components/patterns/hooks";
import { Button, DateInput, IconFilter, MultiSelect, Select, Sheet, Switch } from "@/components/ui";
import { useAssignableMembers } from "./assign-dialog";
import type { AlertsT } from "./use-alerts-t";

const ANYONE = "any";

/** The five filters as one set of controls: the bar on a desktop, the body of the sheet on a phone. */
function Controls({ filters, onChange, t, stacked }: { filters: AlertFilters; onChange: (next: AlertFilters) => void; t: AlertsT; stacked?: boolean }) {
  const { options: members } = useAssignableMembers();
  const kindOptions = useMemo(() => ALERT_KINDS.map((k) => ({ value: k, label: t(`kinds.${k}`) })), [t]);
  const severityOptions = useMemo(() => ALERT_SEVERITIES.map((s) => ({ value: s, label: t(`severity.${s}`) })), [t]);
  const assigneeOptions = useMemo(
    () => [{ value: ANYONE, label: t("filters.anyone") }, { value: "me", label: t("filters.me") }, { value: "none", label: t("filters.nobody") }, ...members.map((m) => ({ value: m.value, label: m.label }))],
    [members, t],
  );
  const cls = stacked ? "w-full" : "w-[220px]";
  return (
    <>
      <div className={cls} data-filter="kind">
        <MultiSelect label={t("filters.kind")} value={[...filters.kinds]} onChange={(v) => onChange({ ...filters, kinds: ALERT_KINDS.filter((k) => v.includes(k)) as AlertKind[] })} options={kindOptions} placeholder={t("filters.kindAll")} maxChips={2} />
      </div>
      <div className={cls} data-filter="severity">
        <MultiSelect label={t("filters.severity")} value={[...filters.severities]} onChange={(v) => onChange({ ...filters, severities: ALERT_SEVERITIES.filter((s) => v.includes(s)) as AlertSeverity[] })} options={severityOptions} placeholder={t("filters.severityAll")} />
      </div>
      <div className={stacked ? "w-full" : "w-[190px]"} data-filter="assignee">
        <Select label={t("filters.assignee")} value={filters.assignee ?? ANYONE} onChange={(v) => onChange({ ...filters, assignee: v === ANYONE ? null : v })} options={assigneeOptions} />
      </div>
      <div className={stacked ? "w-full" : "w-[190px]"} data-filter="due">
        <DateInput label={t("filters.dueBefore")} value={filters.dueBefore} onChange={(v) => onChange({ ...filters, dueBefore: v })} />
      </div>
      <div className="flex min-h-11 items-end pb-1" data-filter="snoozed">
        <Switch checked={filters.includeSnoozed} onChange={(v) => onChange({ ...filters, includeSnoozed: v })} label={t("filters.showSnoozed")} />
      </div>
    </>
  );
}

/**
 * The filter bar. Desktop: the controls in a row with "Clear filters". Phone (< 768 px): one "Filters" button with
 * the number in use, and the controls in a sheet; the controls render once, in one place, never twice. `clearable`
 * is false while the empty state offers "Clear filters" itself.
 */
export function AlertFilterBar({ filters, onChange, t, clearable = true }: { filters: AlertFilters; onChange: (next: AlertFilters) => void; t: AlertsT; clearable?: boolean }) {
  const phone = usePhone();
  const [open, setOpen] = useState(false);
  const n = filterCount(filters);

  if (phone)
    return (
      <div data-filter-bar="" className="flex items-center gap-2">
        <Button variant="secondary" className="max-md:min-h-11" icon={<IconFilter size={14} />} onClick={() => setOpen(true)} aria-haspopup="dialog">
          {n > 0 ? `${t("filters.open")} (${n})` : t("filters.open")}
        </Button>
        {hasFilters(filters) && clearable && (
          <Button variant="ghost" className="max-md:min-h-11" onClick={() => onChange(NO_FILTERS)}>
            {t("filters.clear")}
          </Button>
        )}
        <Sheet open={open} onClose={() => setOpen(false)} title={t("filters.title")}>
          <div className="flex flex-col gap-4 px-5 py-4">
            <Controls filters={filters} onChange={onChange} t={t} stacked />
            <div className="flex flex-col gap-2 pt-2">
              <Button variant="primary" className="max-md:min-h-11" onClick={() => setOpen(false)}>
                {t("filters.show")}
              </Button>
              {hasFilters(filters) && (
                <Button variant="secondary" className="max-md:min-h-11" onClick={() => onChange(NO_FILTERS)}>
                  {t("filters.clear")}
                </Button>
              )}
            </div>
          </div>
        </Sheet>
      </div>
    );

  return (
    <div data-filter-bar="" role="search" aria-label={t("filters.title")} className="flex flex-wrap items-end gap-x-3 gap-y-2">
      <Controls filters={filters} onChange={onChange} t={t} />
      {hasFilters(filters) && clearable && (
        <Button variant="ghost" className="max-md:min-h-11" onClick={() => onChange(NO_FILTERS)}>
          {t("filters.clear")}
        </Button>
      )}
    </div>
  );
}
