"use client";

// SET-09 Numbering: one reference series per document, with tokens, resets and a live preview.
import { useMemo, useRef, useState } from "react";
import { DEFAULT_SERIES, lowersSequence, overflowsWidth, previewNext, previewSamples, templateError, type NumberingReset, type NumberingSeries, type NumberingSeriesWrite } from "@/lib/api/numbering";
import { useNumberingSeries, useSaveNumberingSeries } from "@/lib/api/numbering/hooks";
import { useWorkspace } from "@/lib/api/workspace/hooks";
import { isConflictError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { DataTable, type TableColumn } from "@/components/patterns";
import { Button, Callout, Drawer, NumberInput, RefChip, Select, TextInput } from "@/components/ui";
import { DrawerBody, Panel, ReadOnlyNote, SettingsPage, useHas, useLabel, useRun, useSettingsT } from "../kit";

const TOKENS = ["{seq:4}", "{fy}", "{fyyyy}", "{yyyy}", "{yy}"] as const;
const RESETS: NumberingReset[] = ["never", "calendar_year", "fiscal_year"];

export function NumberingScreen() {
  const { t, tx } = useSettingsT();
  const label = useLabel();
  const has = useHas();
  const canEdit = has("settings:manage");
  const q = useNumberingSeries();
  const ws = useWorkspace();
  const fyMonth = ws.data?.fiscal_year_start_month ?? 4;
  const [editing, setEditing] = useState<NumberingSeries | null>(null);
  const today = useMemo(() => new Date(), []);
  const rows = useMemo(() => [...(q.data ?? [])].sort((a, b) => Object.keys(DEFAULT_SERIES).indexOf(a.key) - Object.keys(DEFAULT_SERIES).indexOf(b.key)), [q.data]);
  const name = (key: string) => label("numbering.series", key, DEFAULT_SERIES[key]?.label ?? key);

  const columns: TableColumn<NumberingSeries>[] = [
    { id: "name", header: t("numbering.col.document"), value: (s) => name(s.key), width: 260, card: "title", cell: (s) => <span className="font-medium text-ink">{name(s.key)}</span> },
    { id: "template", header: t("numbering.col.template"), value: (s) => s.template, width: 200, card: "subtitle", cell: (s) => <span className="mono text-[12.5px] text-ink-2">{s.template}</span> },
    { id: "reset", header: t("numbering.col.reset"), value: (s) => s.reset, width: 200, cell: (s) => <span className="text-ink-3">{tx(`numbering.reset.${s.reset}`)}</span> },
    { id: "next", header: t("numbering.col.next"), value: (s) => previewNext(s, today, fyMonth), width: 200, card: "badge", cell: (s) => <RefChip value={previewNext(s, today, fyMonth)} size="sm" /> },
  ];
  return (
    <SettingsPage screen="SET-09" title={t("sections.numbering.label")} description={t("numbering.intro")}>
      {!canEdit && <ReadOnlyNote>{t("numbering.readOnly")}</ReadOnlyNote>}
      <Panel className="overflow-hidden">
        <DataTable
          label={t("sections.numbering.label")}
          rows={rows}
          columns={columns}
          getRowId={(s) => s.key}
          loading={q.isPending}
          fill={false}
          onRowOpen={canEdit ? setEditing : undefined}
          rowActions={canEdit ? (s) => [{ id: "edit", label: t("numbering.edit"), onSelect: () => setEditing(s) }] : undefined}
        />
      </Panel>
      <Drawer open={!!editing} onClose={() => setEditing(null)} title={editing ? t("numbering.editTitle", { name: name(editing.key) }) : ""} description={t("numbering.drawerBody")} size="sm">
        {editing && (
          <DrawerBody>
            <SeriesForm key={editing.key} series={editing} fyMonth={fyMonth} onDone={() => setEditing(null)} />
          </DrawerBody>
        )}
      </Drawer>
    </SettingsPage>
  );
}

/**
 * The series editor. `submit` swaps where it saves (a legal entity's own series, SET-18); the default saves the
 * workspace series. Everything else (token buttons, live preview, warnings) is shared.
 */
export function SeriesForm({ series, fyMonth, onDone, submit }: { series: NumberingSeries; fyMonth: number; onDone: () => void; submit?: (body: NumberingSeriesWrite) => Promise<unknown> }) {
  const { t, tx } = useSettingsT();
  const save = useSaveNumberingSeries();
  const run = useRun();
  const errorText = useErrorText();
  const input = useRef<HTMLInputElement>(null);
  const [template, setTemplate] = useState(series.template);
  const [reset, setReset] = useState<NumberingReset>(series.reset);
  const [next, setNext] = useState(String(series.next_value));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const nextValue = Math.max(1, Number(next) || 1);
  const problem = templateError(template);
  const today = useMemo(() => new Date(), []);
  const samples = problem ? [] : previewSamples(template, reset, nextValue, today, fyMonth);
  const lowers = lowersSequence(series, nextValue);
  const overflow = !problem && overflowsWidth(template, nextValue);
  const insert = (token: string) => {
    const el = input.current;
    const at = el?.selectionStart ?? template.length;
    const end = el?.selectionEnd ?? at;
    const v = template.slice(0, at) + token + template.slice(end);
    setTemplate(token.startsWith("{seq") ? v.replace(/\{seq:\d\}(?=.*\{seq:\d\})/, "") : v);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + token.length, at + token.length);
    });
  };
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (problem) return;
        setError(null);
        setBusy(true);
        try {
          const body = { template, reset, next_value: nextValue };
          if (submit) await submit(body);
          else await save.mutateAsync({ series, body });
          await run(async () => undefined, { success: t("numbering.saved") });
          onDone();
        } catch (err) {
          setError(isConflictError(err) ? t("numbering.conflict") : errorText(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="flex flex-col gap-2">
        <TextInput ref={input} label={t("numbering.fields.template")} value={template} onChange={setTemplate} mono error={problem} hint={problem ? undefined : t("numbering.help.template")} />
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("numbering.insertToken")}>
          {TOKENS.map((tok) => (
            <button key={tok} type="button" onClick={() => insert(tok)} className="mono inline-flex h-7 items-center rounded-chip border border-line bg-panel px-2 text-[12px] text-ink-2 hover:bg-subtle touch:h-11" title={tx(`numbering.tokens.${tok.replace(/[{}]|:4/g, "")}`)}>
              {tok}
            </button>
          ))}
        </div>
      </div>
      <Select label={t("numbering.fields.reset")} value={reset} onChange={(v) => setReset(v as NumberingReset)} options={RESETS.map((r) => ({ value: r, label: tx(`numbering.reset.${r}`) }))} hint={t("numbering.help.reset")} />
      <NumberInput label={t("numbering.fields.next")} value={next} onChange={setNext} min="1" hint={t("numbering.help.next")} />
      {lowers && <Callout tone="warn">{t("numbering.lowers", { from: nextValue, to: series.next_value - 1 })}</Callout>}
      {overflow && <Callout tone="info">{t("numbering.overflow")}</Callout>}
      <div className="rounded-card border border-hairline bg-subtle p-3">
        <div className="eyebrow mb-2 text-ink-4">{t("numbering.preview")}</div>
        {samples.length ? (
          <ol className="m-0 flex list-none flex-col gap-1.5 p-0" aria-live="polite">
            {samples.map((s, i) => (
              <li key={i} className="flex items-baseline justify-between gap-3">
                <span className="mono text-[13.5px] text-ink">{s}</span>
                <span className="text-[12px] text-ink-4">{i === 0 ? t("numbering.sampleNext") : i === 1 ? t("numbering.sampleAfter") : t("numbering.sampleNewPeriod")}</span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="m-0 text-[12.5px] text-ink-4">{t("numbering.fixTemplate")}</p>
        )}
      </div>
      {error && (
        <p role="alert" className="m-0 text-[12.5px] text-block-ink">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onDone}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" variant="primary" disabled={!!problem} loading={save.isPending || busy}>
          {t("numbering.save")}
        </Button>
      </div>
    </form>
  );
}
