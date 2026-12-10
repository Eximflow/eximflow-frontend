"use client";

// FX-01 Exchange rates: latest per pair, history by date and source, add (with typo check) or paste many.
import { useMemo, useState } from "react";
import { inverse, latestByPair, parseRateRows, suspiciousJump, validateRateForm, type FxRate, type FxRateSource } from "@/lib/api/fx-rates";
import { useArchiveFxRate, useFxRateList, useRecentFxRates, useRecordFxRate, useUpdateFxRate } from "@/lib/api/fx-rates/hooks";
import { useWorkspace } from "@/lib/api/workspace/hooks";
import { isApiError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { DataTable, type TableColumn } from "@/components/patterns";
import { Button, Callout, ConfirmDialog, CurrencyPicker, DateInput, Dialog, DialogFooter, Drawer, NumberInput, Select, Textarea } from "@/components/ui";
import { IconPlus, IconUpload, IconArrowRight } from "@/components/ui/icons";
import { formatDate, formatDecimal } from "@/lib/format";
// --- #169 realised fx
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Segmented } from "@/components/ui";
import { useT } from "@/lib/i18n";
import { RealisedFxTab } from "./realised-fx-tab";
// --- end #169
import { DATE_Y, DrawerBody, Panel, ReadOnlyNote, SettingsPage, useHas, useRun, useSettingsT } from "../kit";

const SOURCES: FxRateSource[] = ["manual", "bank", "reference"];
const trim = (r: string) => r.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");

export function FxRatesScreen() {
  const { t, tx } = useSettingsT();
  const has = useHas();
  const canWrite = has("finance:write");
  const [base, setBase] = useState("");
  const [quote, setQuote] = useState("");
  const list = useFxRateList({ ...(base ? { base } : {}), ...(quote ? { quote } : {}) });
  const recent = useRecentFxRates();
  const archive = useArchiveFxRate();
  const run = useRun();
  const errorText = useErrorText();
  const [editing, setEditing] = useState<FxRate | "new" | null>(null);
  const [importing, setImporting] = useState(false);
  const [archiving, setArchiving] = useState<FxRate | null>(null);
  const [archiveError, setArchiveError] = useState<unknown>(null);
  const latest = useMemo(() => latestByPair(recent.data ?? []), [recent.data]);
  const currencies = useMemo(() => [...new Set((recent.data ?? []).flatMap((r) => [r.base, r.quote]))].sort(), [recent.data]);

  // --- #169 realised fx
  const realisedT = useT("realised-fx");
  const canRealised = has("finance:read");
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const tab: "rates" | "realised" = params.get("tab") === "realised" && canRealised ? "realised" : "rates";
  const setTab = (next: "rates" | "realised") => {
    const sp = new URLSearchParams(params.toString());
    if (next === "rates") sp.delete("tab");
    else sp.set("tab", next);
    router.replace(`${path}${sp.size ? `?${sp}` : ""}`, { scroll: false });
  };
  const tabBar = canRealised ? (
    <Segmented
      label={realisedT("tabs.label")}
      value={tab}
      onChange={setTab}
      className="self-start"
      items={[
        { key: "rates", label: realisedT("tabs.rates") },
        { key: "realised", label: realisedT("tabs.realised") },
      ]}
    />
  ) : null;
  if (tab === "realised") {
    return (
      <SettingsPage screen="FX-01" title={t("sections.fx-rates.label")} description={t("fx.intro")}>
        {tabBar}
        <RealisedFxTab />
      </SettingsPage>
    );
  }
  // --- end #169

  const columns: TableColumn<FxRate>[] = [
    { id: "date", header: t("fx.col.date"), value: (r) => r.rate_date, width: 150, card: "meta", cell: (r) => <span className="tabular text-ink-2">{formatDate(r.rate_date, DATE_Y)}</span> },
    { id: "pair", header: t("fx.col.pair"), value: (r) => `${r.base}/${r.quote}`, width: 150, card: "title", cell: (r) => <span className="mono font-medium text-ink">{r.base}/{r.quote}</span> },
    { id: "rate", header: t("fx.col.rate"), value: (r) => r.rate, width: 180, align: "end", card: "subtitle", cell: (r) => <span className="mono tabular text-ink">{formatDecimal(trim(r.rate))}</span> },
    { id: "inverse", header: t("fx.col.inverse"), value: (r) => inverse(r.rate), width: 170, align: "end", cell: (r) => <span className="mono tabular text-ink-4">{formatDecimal(trim(inverse(r.rate)))}</span> },
    { id: "source", header: t("fx.col.source"), value: (r) => r.source, width: 170, card: "badge", cell: (r) => <span className="text-ink-3">{tx(`fx.sources.${r.source}`)}</span> },
  ];

  return (
    <SettingsPage
      screen="FX-01"
      title={t("sections.fx-rates.label")}
      description={t("fx.intro")}
      actions={
        canWrite ? (
          <>
            <Button variant="secondary" size="sm" icon={<IconUpload size={13} />} onClick={() => setImporting(true)}>
              {t("fx.import")}
            </Button>
            <Button variant="primary" size="sm" icon={<IconPlus size={13} />} onClick={() => setEditing("new")}>
              {t("fx.add")}
            </Button>
          </>
        ) : null
      }
    >
      {!canWrite && <ReadOnlyNote>{t("fx.readOnly")}</ReadOnlyNote>}
      {/* --- #169 realised fx */}
      {tabBar}
      {/* --- end #169 */}
      {latest.length > 0 && (
        <ul aria-label={t("fx.latest")} className="m-0 grid list-none grid-cols-2 gap-3 p-0 md:grid-cols-3 xl:grid-cols-5">
          {latest.map((r, i) => (
            <li key={r.id} className="stagger" style={{ ["--i" as string]: i }}>
              <button type="button" onClick={() => (setBase(r.base), setQuote(r.quote))} className="flex w-full flex-col gap-1 rounded-card border border-hairline bg-panel p-3 text-start shadow-raise transition-colors hover:border-line">
                <span className="mono flex items-center gap-1 text-[12px] font-semibold text-ink-3">
                  {r.base} <IconArrowRight size={10} className="rtl:-scale-x-100" /> {r.quote}
                </span>
                <span className="mono tabular text-[18px] font-semibold leading-6 text-ink">{formatDecimal(trim(r.rate))}</span>
                <span className="text-[11.5px] text-ink-4">{t("fx.asOf", { date: formatDate(r.rate_date) })}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <Panel className="overflow-hidden">
        <div className="flex flex-wrap items-end gap-3 border-b border-line-soft px-4 py-2.5">
          <Select size="sm" label={t("fx.filterBase")} value={base} onChange={setBase} options={[{ value: "", label: t("fx.any") }, ...currencies.map((c) => ({ value: c, label: c }))]} className="w-[140px]" />
          <Select size="sm" label={t("fx.filterQuote")} value={quote} onChange={setQuote} options={[{ value: "", label: t("fx.any") }, ...currencies.map((c) => ({ value: c, label: c }))]} className="w-[140px]" />
          {(base || quote) && (
            <Button size="sm" variant="ghost" onClick={() => (setBase(""), setQuote(""))}>
              {t("fx.clear")}
            </Button>
          )}
        </div>
        <DataTable
          label={t("sections.fx-rates.label")}
          rows={list.items}
          columns={columns}
          getRowId={(r) => r.id}
          loading={list.query.isPending}
          fill={false}
          hasMore={list.hasMore}
          loadingMore={list.isLoadingMore}
          onLoadMore={list.loadMore}
          onRowOpen={canWrite ? setEditing : undefined}
          rowActions={
            canWrite
              ? (r) => [
                  { id: "edit", label: t("fx.correct"), onSelect: () => setEditing(r) },
                  { id: "archive", label: t("common.archive"), tone: "danger", onSelect: () => (setArchiveError(null), setArchiving(r)) },
                ]
              : undefined
          }
          empty={<p className="m-0 px-4 py-10 text-center text-[13px] text-ink-4">{base || quote ? t("fx.noneForPair") : t("fx.empty")}</p>}
        />
      </Panel>

      <Drawer open={!!editing} onClose={() => setEditing(null)} title={editing && editing !== "new" ? t("fx.correctTitle", { pair: `${editing.base}/${editing.quote}` }) : t("fx.add")} description={t("fx.drawerBody")} size="sm">
        {editing && (
          <DrawerBody>
            <RateForm key={editing === "new" ? "new" : editing.id} rate={editing === "new" ? null : editing} recent={recent.data ?? []} defaults={{ base: base || "USD", quote: quote }} onDone={() => setEditing(null)} />
          </DrawerBody>
        )}
      </Drawer>
      <ImportDialog open={importing} onClose={() => setImporting(false)} />
      <ConfirmDialog
        open={!!archiving}
        onClose={() => setArchiving(null)}
        tone="danger"
        title={t("fx.archiveTitle", { pair: archiving ? `${archiving.base}/${archiving.quote}` : "", date: archiving ? formatDate(archiving.rate_date) : "" })}
        confirmLabel={t("fx.archiveConfirm")}
        onConfirm={async () => {
          const r = archiving!;
          try {
            await archive.mutateAsync(r);
            setArchiving(null);
            await run(async () => undefined, { success: t("fx.archived") });
          } catch (err) {
            setArchiveError(err);
          }
        }}
      >
        {archiveError ? <p className="m-0 text-block-ink">{isApiError(archiveError) && archiveError.code === "fx_rate_in_use" ? t("fx.inUse") : errorText(archiveError)}</p> : t("fx.archiveBody")}
      </ConfirmDialog>
    </SettingsPage>
  );
}

function RateForm({ rate, recent, defaults, onDone }: { rate: FxRate | null; recent: FxRate[]; defaults: { base: string; quote: string }; onDone: () => void }) {
  const { t, tx } = useSettingsT();
  const ws = useWorkspace();
  const record = useRecordFxRate();
  const update = useUpdateFxRate();
  const errorText = useErrorText();
  const [v, setV] = useState({ base: rate?.base ?? defaults.base, quote: rate?.quote ?? (defaults.quote || ws.data?.base_currency || "INR"), rate: rate ? trim(rate.rate) : "", rate_date: rate?.rate_date ?? new Date().toISOString().slice(0, 10), source: (rate?.source ?? "bank") as FxRateSource });
  const [tried, setTried] = useState(false);
  const [confirmJump, setConfirmJump] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errors = tried ? validateRateForm(v) : {};
  const jump = v.rate ? suspiciousJump(recent.filter((r) => r.id !== rate?.id), v) : null;
  const ok = !Object.keys(validateRateForm(v)).length;
  const set = (patch: Partial<typeof v>) => (setV((x) => ({ ...x, ...patch })), setConfirmJump(false));
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setTried(true);
        if (!ok) return;
        if (jump && !confirmJump) return setConfirmJump(true);
        setError(null);
        try {
          if (rate) await update.mutateAsync({ rate, patch: { rate: v.rate, rate_date: v.rate_date, source: v.source } });
          else await record.mutateAsync(v);
          onDone();
        } catch (err) {
          setError(isApiError(err) && err.code === "fx_rate_in_use" ? t("fx.inUse") : errorText(err));
        }
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <CurrencyPicker label={t("fx.fields.base")} value={v.base} onChange={(x) => set({ base: x })} disabled={!!rate} error={errors.base} />
        <CurrencyPicker label={t("fx.fields.quote")} value={v.quote} onChange={(x) => set({ quote: x })} disabled={!!rate} error={errors.quote ? (v.base === v.quote ? t("fx.errors.same") : t("fx.errors.quote")) : undefined} />
      </div>
      <NumberInput label={t("fx.fields.rate", { base: v.base || "…", quote: v.quote || "…" })} value={v.rate} onChange={(x) => set({ rate: x })} min="0" error={errors.rate ? t("fx.errors.rate") : undefined} hint={ok ? t("fx.inverseHint", { quote: v.quote, base: v.base, rate: formatDecimal(trim(inverse(v.rate))) }) : t("fx.rateHint")} />
      <div className="grid grid-cols-2 gap-3">
        <DateInput label={t("fx.fields.date")} value={v.rate_date} onChange={(x) => set({ rate_date: x ?? "" })} error={errors.rate_date ? t("fx.errors.date") : undefined} />
        <Select label={t("fx.fields.source")} value={v.source} onChange={(x) => set({ source: x as FxRateSource })} options={SOURCES.map((s) => ({ value: s, label: tx(`fx.sources.${s}`) }))} />
      </div>
      {jump && <Callout tone="warn" title={t("fx.jumpTitle")}>{confirmJump ? t("fx.jumpConfirm") : jump}</Callout>}
      {error && (
        <p role="alert" className="m-0 text-[12.5px] text-block-ink">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onDone}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" variant="primary" loading={record.isPending || update.isPending}>
          {jump && confirmJump ? t("fx.saveAnyway") : rate ? t("fx.saveCorrection") : t("fx.save")}
        </Button>
      </div>
    </form>
  );
}

function ImportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useSettingsT();
  const record = useRecordFxRate();
  const run = useRun();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const parsed = useMemo(() => parseRateRows(text), [text]);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t("fx.importTitle")}
      description={t("fx.importBody")}
      size="lg"
      footer={
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="primary"
            disabled={!parsed.rows.length || parsed.errors.length > 0}
            loading={busy}
            onClick={async () => {
              setBusy(true);
              let n = 0;
              for (const row of parsed.rows) if (await run(() => record.mutateAsync(row))) n += 1;
              setBusy(false);
              if (n) await run(async () => undefined, { success: t("fx.imported", { count: n }) });
              setText("");
              onClose();
            }}
          >
            {t("fx.importN", { count: parsed.rows.length })}
          </Button>
        </DialogFooter>
      }
    >
      <div className="flex flex-col gap-3">
        <Textarea label={t("fx.pasteLabel")} value={text} onChange={setText} rows={7} placeholder={"2026-12-01, USD, INR, 84.62\n2026-12-01, EUR, USD, 1.0563\n2026-12-01, USD, AED, 3.6725"} className="[&_textarea]:font-mono" />
        {text.trim() && (
          <p aria-live="polite" className="m-0 text-[12.5px] text-ink-3">
            {t("fx.parsed", { count: parsed.rows.length })}
          </p>
        )}
        {parsed.errors.length > 0 && (
          <ul role="alert" className="m-0 flex list-none flex-col gap-1 p-0 text-[12.5px] text-block-ink">
            {parsed.errors.slice(0, 6).map((e) => (
              <li key={e.line}>{t("fx.lineError", { line: e.line, message: e.message })}</li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}
