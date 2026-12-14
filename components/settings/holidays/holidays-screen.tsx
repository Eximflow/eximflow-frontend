"use client";

// SET-21 Business days and holidays: the library calendar per country, the workspace's own additions and removals,
// and a "N business days from a date" calculator (#35). Dates are calendar days (YYYY-MM-DD): never built with Date.
import { useMemo, useState } from "react";
import { useEntities } from "@/lib/api/entities/hooks";
import { usePackList } from "@/lib/api/country-packs/hooks";
import { useWorkspace } from "@/lib/api/workspace/hooks";
import { useAddHolidayOverride, useArchiveHolidayOverride, useBusinessDays, useHolidays } from "@/lib/api/holidays/hooks";
import { holidayRows, reasonFor, validateOverride, yearOfDay, yearOptions, type HolidayRow } from "@/lib/api/holidays/logic";
import { ApiError, problemCode } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { useToast } from "@/components/ui/toast";
import { dayKey, formatDay } from "@/lib/dates";
import { Button, Callout, ConfirmDialog, DateInput, Dialog, NumberInput, Select, TextInput } from "@/components/ui";
import { countryName } from "@/components/ui/display";
import { IconPlus } from "@/components/ui/icons";
import { DATE_Y, Panel, PanelHead, QueryGate, ReadOnlyNote, SettingsPage, StatusLabel, useHas, useRun, useSettingsT } from "../kit";

const WEEKDAY_FORMAT: Intl.DateTimeFormatOptions = { ...DATE_Y, weekday: "short" };

export function HolidaysScreen() {
  const { t } = useSettingsT();
  const has = useHas();
  const canEdit = has("settings:manage");
  const ws = useWorkspace();
  const packs = usePackList();
  const entities = useEntities();
  const [today] = useState(() => dayKey(Date.now()));
  const [pickedCountry, setCountry] = useState<string | null>(null);
  const [pickedYear, setYear] = useState<number | null>(null);
  const year = pickedYear ?? yearOfDay(today);

  const countries = useMemo(() => {
    const codes = [ws.data?.country, packs.data?.home, ...(packs.data?.enabled ?? []), ...(entities.data?.items ?? []).filter((e) => !e.archived_at).map((e) => e.country)];
    return [...new Set(codes.filter((c): c is string => !!c && c.length === 2))];
  }, [ws.data?.country, packs.data, entities.data]);
  const country = pickedCountry && countries.includes(pickedCountry) ? pickedCountry : (countries[0] ?? null);

  const list = useHolidays(country, year);
  const rows = useMemo(() => (list.data ? holidayRows(list.data) : []), [list.data]);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<HolidayRow | null>(null);
  const [undoing, setUndoing] = useState<HolidayRow | null>(null);
  const archive = useArchiveHolidayOverride();
  const run = useRun();

  return (
    <SettingsPage
      screen="SET-21"
      title={t("sections.holidays.label")}
      description={t("holidays.intro")}
      actions={
        canEdit && country ? (
          <Button variant="primary" size="sm" icon={<IconPlus size={13} />} onClick={() => setAdding(true)}>
            {t("holidays.add")}
          </Button>
        ) : null
      }
    >
      {!canEdit && has("trade:read") && <ReadOnlyNote>{t("holidays.readOnly")}</ReadOnlyNote>}
      <div className="flex flex-wrap items-end gap-3">
        <Select
          label={t("holidays.country")}
          value={country ?? ""}
          onChange={setCountry}
          options={countries.map((c) => ({ value: c, label: countryName(c) }))}
          disabled={countries.length === 0}
          className="min-w-[200px]"
        />
        <Select label={t("holidays.year")} value={String(year)} onChange={(v) => setYear(Number(v))} options={yearOptions(yearOfDay(today)).map((y) => ({ value: String(y), label: String(y) }))} className="min-w-[110px]" />
      </div>

      {!country ? (
        <Panel className="px-4 py-10 text-center text-[13px] text-ink-4">{t("holidays.noCountries")}</Panel>
      ) : (
        <>
          {list.data && !list.data.calendar_known && (
            <Callout tone="warn" title={t("holidays.noCalendar.title", { country: countryName(country) })}>
              {t("holidays.noCalendar.body")}
            </Callout>
          )}
          <Panel>
            <PanelHead title={t("holidays.listTitle", { country: countryName(country), year })} meta={list.data ? t("holidays.count", { count: rows.filter((r) => r.kind !== "remove").length }) : undefined} />
            <div className="px-4 pb-3">
              <QueryGate query={list} fields={4}>
                {() =>
                  rows.length === 0 ? (
                    <div className="flex flex-col items-center gap-1 px-4 py-8 text-center">
                      <div className="text-[14px] font-medium text-ink">{t("holidays.empty.title")}</div>
                      <p className="m-0 max-w-md text-[13px] text-ink-4">{t("holidays.empty.body")}</p>
                    </div>
                  ) : (
                    <ul aria-label={t("holidays.list")} className="m-0 flex list-none flex-col divide-y divide-hairline p-0">
                      {rows.map((r) => (
                        <HolidayLine key={r.key} row={r} reason={reasonFor(list.data!, r.override_id)} canEdit={canEdit} onRemove={() => setRemoving(r)} onUndo={() => setUndoing(r)} />
                      ))}
                    </ul>
                  )
                }
              </QueryGate>
            </div>
          </Panel>
          <Calculator country={country} today={today} />
        </>
      )}

      {country && (
        <>
          <OverrideDialog open={adding} onClose={() => setAdding(false)} country={country} year={year} kind="add" />
          <OverrideDialog open={!!removing} onClose={() => setRemoving(null)} country={country} year={year} kind="remove" holiday={removing} />
        </>
      )}
      <ConfirmDialog
        open={!!undoing}
        onClose={() => setUndoing(null)}
        title={undoing?.kind === "remove" ? t("holidays.restoreTitle", { name: undoing.name }) : t("holidays.undoTitle", { name: undoing?.name ?? "" })}
        confirmLabel={undoing?.kind === "remove" ? t("holidays.restoreConfirm") : t("holidays.undoConfirm")}
        tone={undoing?.kind === "remove" ? "default" : "danger"}
        onConfirm={async () => {
          const r = undoing!;
          setUndoing(null);
          await run(() => archive.mutateAsync({ path: { override_id: r.override_id! } }), { success: t("holidays.undone", { day: formatDay(r.day, DATE_Y) }) });
        }}
      >
        {undoing?.kind === "remove" ? t("holidays.restoreBody") : t("holidays.undoBody")}
      </ConfirmDialog>
    </SettingsPage>
  );
}

function HolidayLine({ row, reason, canEdit, onRemove, onUndo }: { row: HolidayRow; reason: string | null; canEdit: boolean; onRemove: () => void; onUndo: () => void }) {
  const { t } = useSettingsT();
  const removed = row.kind === "remove";
  const day = formatDay(row.day, WEEKDAY_FORMAT);
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 touch:min-h-11" data-day={row.day} data-source={row.source}>
      <span className="tabular w-[132px] shrink-0 text-[13px] text-ink-3">{day}</span>
      <span className="min-w-0 flex-1">
        <span className={removed ? "block truncate text-[13.5px] text-ink-4 line-through" : "block truncate text-[13.5px] font-medium text-ink"}>{row.name}</span>
        {removed && reason && <span className="block truncate text-[12.5px] text-ink-4">{t("holidays.reasonLine", { reason })}</span>}
      </span>
      <StatusLabel tone={removed ? "warn" : row.source === "workspace" ? "info" : "neutral"}>{removed ? t("holidays.source.removed") : row.source === "workspace" ? t("holidays.source.workspace") : t("holidays.source.library")}</StatusLabel>
      {canEdit &&
        (row.source === "library" && !removed ? (
          <Button size="sm" variant="secondary" aria-label={t("holidays.removeAria", { name: row.name, day })} onClick={onRemove}>
            {t("holidays.remove")}
          </Button>
        ) : (
          row.override_id && (
            <Button size="sm" variant="secondary" aria-label={t(removed ? "holidays.restoreAria" : "holidays.undoAria", { name: row.name, day })} onClick={onUndo}>
              {removed ? t("holidays.restore") : t("holidays.undo")}
            </Button>
          )
        ))}
    </li>
  );
}

/** Add a holiday (any day), or remove a library holiday (the day is fixed). Both need a reason. */
function OverrideDialog({ open, onClose, country, year, kind, holiday }: { open: boolean; onClose: () => void; country: string; year: number; kind: "add" | "remove"; holiday?: HolidayRow | null }) {
  const { t } = useSettingsT();
  const add = useAddHolidayOverride();
  const run = useRun();
  const [day, setDay] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [shown, setShown] = useState(false);
  const [exists, setExists] = useState(false);
  const toast = useToast();
  const errorText = useErrorText();
  const fixedDay = kind === "remove" ? (holiday?.day ?? null) : day;
  const errors = validateOverride({ day: fixedDay, reason }, year);
  const reset = () => {
    setDay(null);
    setReason("");
    setShown(false);
    setExists(false);
  };
  const close = () => {
    reset();
    onClose();
  };
  const submit = async () => {
    setShown(true);
    if (Object.keys(errors).length) return;
    setExists(false);
    try {
      await run(() => add.mutateAsync({ body: { country, day: fixedDay!, kind, reason: reason.trim() } }), {
        success: kind === "add" ? t("holidays.added", { day: formatDay(fixedDay!, DATE_Y) }) : t("holidays.removed", { name: holiday?.name ?? "" }),
        rethrow: true,
      });
      close();
    } catch (err) {
      if (err instanceof ApiError && problemCode(err.problem) === "holiday_override_exists") setExists(true);
      else toast(errorText(err), { tone: "block" });
    }
  };
  return (
    <Dialog
      open={open}
      onClose={close}
      dismissible={!add.isPending}
      title={kind === "add" ? t("holidays.dialog.addTitle") : t("holidays.dialog.removeTitle", { name: holiday?.name ?? "" })}
      description={kind === "add" ? t("holidays.dialog.addBody", { country: countryName(country) }) : t("holidays.dialog.removeBody", { day: holiday ? formatDay(holiday.day, DATE_Y) : "" })}
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={add.isPending}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={submit} loading={add.isPending}>
            {kind === "add" ? t("holidays.dialog.addConfirm") : t("holidays.dialog.removeConfirm")}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4 px-5 py-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {kind === "add" && <DateInput label={t("holidays.dialog.day")} required value={day} onChange={setDay} error={shown && errors.day ? t(`holidays.errors.${errors.day}`, { year }) : exists ? t("holidays.errors.exists") : undefined} />}
        <TextInput
          label={kind === "add" ? t("holidays.dialog.nameReason") : t("holidays.dialog.reason")}
          hint={kind === "add" ? t("holidays.dialog.nameReasonHint") : t("holidays.dialog.reasonHint")}
          required
          value={reason}
          onChange={setReason}
          maxLength={200}
          error={shown && errors.reason ? t(`holidays.errors.${errors.reason}`) : kind === "remove" && exists ? t("holidays.errors.exists") : undefined}
        />
      </form>
    </Dialog>
  );
}

/** "N business days from a date": the date comes from the API, which knows the holidays and weekends. */
function Calculator({ country, today }: { country: string; today: string }) {
  const { t } = useSettingsT();
  const [from, setFrom] = useState<string | null>(today);
  const [days, setDays] = useState("5");
  const [asked, setAsked] = useState<{ country: string; from: string; days: number } | null>(null);
  const result = useBusinessDays(asked && asked.country === country ? asked : null);
  const valid = !!from && /^\d+$/.test(days) && Number(days) <= 3660;
  return (
    <Panel>
      <PanelHead title={t("holidays.calc.title")} meta={t("holidays.calc.intro", { country: countryName(country) })} />
      <form
        className="flex flex-col gap-3 px-4 pb-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) setAsked({ country, from: from!, days: Number(days) });
        }}
      >
        <div className="flex flex-wrap items-end gap-3">
          <DateInput label={t("holidays.calc.from")} value={from} onChange={(date) => { setFrom(date); setAsked(null); }} onInvalidDate={() => { setFrom(null); setAsked(null); }} className="min-w-[200px]" />
          <NumberInput label={t("holidays.calc.days")} value={days} onChange={(value) => { setDays(value); setAsked(null); }} min="0" max="3660" scale={0} className="w-[120px]" />
          <Button type="submit" variant="secondary" disabled={!valid} loading={result.isFetching}>
            {t("holidays.calc.go")}
          </Button>
        </div>
        <div aria-live="polite" className="min-h-6 text-[13.5px] text-ink-2">
          {result.error ? (
            <span className="text-block">{t("holidays.calc.failed")}</span>
          ) : result.data && asked ? (
            <>
              <span data-testid="business-days-result">{t("holidays.calc.result", { days: asked.days, from: formatDay(asked.from, DATE_Y), date: formatDay(result.data.date, WEEKDAY_FORMAT) })}</span>
              {!result.data.calendar_known && <span className="block text-[12.5px] text-ink-4">{t("holidays.calc.weekendsOnly")}</span>}
            </>
          ) : null}
        </div>
      </form>
    </Panel>
  );
}
