"use client";

// PRL-01 Price lists
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { DataTable, ListPage, NotStated, StatusText, useListState, type FilterField, type QuickFilter, type TableColumn } from "@/components/patterns";
import { useFormDraft } from "@/components/ai";
import { useUiT } from "@/components/ui/i18n";
import { useDraftOutcome } from "@/lib/api/ai-drafts/form-drafts";
import { Button, CountryPicker, CurrencyPicker, DateInput, Dialog, Flag, IncotermPicker, PartyPicker, Tag, TextInput, useToast } from "@/components/ui";
import { usePaletteAction } from "@/components/shell/palette-actions";
import { useShortcut } from "@/components/shell/shortcuts";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { checkHeader, daysToExpiry, listScope, priceListGuards, toPriceListRow, validityState, type IncotermCode, type PriceListRead } from "@/lib/api/price-lists";
import { useCreatePriceList, usePriceLists } from "@/lib/api/price-lists/hooks";
import { applyPriceListHeader, isHeaderDraftPath } from "./draft-adapter";
import { issuesByField, useApiErrorText, useApiFieldErrors, useIssueText, useLooseT, usePermSet, useToday } from "../shared";
import type { Tone } from "@/lib/api/core/types";
import { useParty } from "@/lib/api/reference";

const STATUS_TONE: Record<string, Tone> = { draft: "neutral", active: "ok", inactive: "neutral" };

export function ValidityText({ pl, today }: { pl: Pick<PriceListRead, "valid_from" | "valid_to">; today: string }) {
  const lt = useLooseT("products");
  const v = validityState(pl, today);
  const days = daysToExpiry(pl, today);
  const d = (x: string) => formatDate(x, { day: "numeric", month: "short", year: "numeric" });
  const text = v === "open" ? lt("validity.open") : v === "upcoming" ? lt("validity.upcoming", { date: d(pl.valid_from!) }) : v === "expired" ? lt("validity.expired", { date: d(pl.valid_to!) }) : pl.valid_to ? lt("validity.current", { date: d(pl.valid_to) }) : lt("validity.currentOpen");
  const tone = v === "expired" ? "text-ink-4" : v === "current" && days !== null && days <= 14 ? "text-warn-ink" : "text-ink-2";
  return <span className={`whitespace-nowrap ${tone}`}>{text}</span>;
}

export function PriceListsScreen() {
  const t = useT("products");
  const lt = useLooseT("products");
  const today = useToday();
  const params = useSearchParams();
  const router = useRouter();
  const { perms } = usePermSet();
  const canWrite = perms.has("master:write");
  const [creating, setCreating] = useState(params.get("new") === "1");

  const fields = useMemo<FilterField<PriceListRead>[]>(
    () => [
      { id: "status", label: t("pl.status"), type: "enum", options: ["draft", "active", "inactive"].map((s) => ({ value: s, label: lt(`status.${s}`) })), value: (r) => r.status },
      { id: "currency", label: t("pl.currency"), type: "text", operators: ["eq"], value: (r) => r.currency },
      { id: "scope", label: t("pl.appliesTo"), type: "enum", options: ["buyer", "country", "general"].map((s) => ({ value: s, label: lt(`scope.${s}`) })), value: (r) => listScope(r) },
    ],
    [t, lt],
  );
  const quick = useMemo<QuickFilter[]>(
    () => [
      { id: "active", label: lt("status.active"), clauses: [{ field: "status", op: "in", values: ["active"] }] },
      { id: "drafts", label: lt("status.draft"), clauses: [{ field: "status", op: "in", values: ["draft"] }] },
    ],
    [lt],
  );
  const list = useListState<PriceListRead>({ page: "price-lists", fields, quickFilters: quick, defaults: { sort: [{ id: "name", desc: false }] }, sortToQuery: () => ({}) });
  const lists = usePriceLists({ q: list.q || undefined, include_archived: list.archived || undefined });
  const rows = useMemo(() => list.apply(lists.items, { search: (r) => `${r.ref} ${r.name} ${r.buyers.map((b) => b.name).join(" ")} ${r.countries.join(" ")}` }), [list, lists.items]);

  const openNew = () => setCreating(true);
  useShortcut(canWrite ? { id: "price-lists-new", keys: "n", group: "lists", label: t("pl.new"), run: openNew } : null);
  usePaletteAction(canWrite ? { id: "price-lists-new", label: t("pl.new"), keywords: t("pl.newKeywords"), icon: "price", run: openNew } : null);

  const columns = useMemo<TableColumn<PriceListRead>[]>(
    () => [
      {
        id: "name",
        header: t("pl.name"),
        minWidth: 260,
        hideable: false,
        value: (r) => r.name,
        cell: (r) => (
          <span className="flex min-w-0 flex-col">
            <span className="truncate font-medium text-ink">{r.name}</span>
            <span className="mono text-[11.5px] text-ink-4">{r.ref}</span>
          </span>
        ),
        card: "title",
      },
      { id: "status", header: t("pl.status"), width: 100, value: (r) => r.status, cell: (r) => (r.archived_at ? <StatusText tone="neutral">{lt("status.archived")}</StatusText> : <StatusText tone={STATUS_TONE[r.status]}>{lt(`status.${r.status}`)}</StatusText>), card: "badge" },
      { id: "currency", header: t("pl.currency"), width: 92, value: (r) => r.currency, cell: (r) => <span className="mono text-ink-2">{r.currency}</span>, card: "meta" },
      { id: "basis", header: t("pl.basis"), width: 160, value: (r) => toPriceListRow(r, today).basis, cell: (r) => { const b = toPriceListRow(r, today).basis; return b ? <span className="text-ink-2">{b}</span> : <NotStated />; }, card: "meta" },
      { id: "validity", header: t("pl.validity"), width: 170, value: (r) => r.valid_to ?? r.valid_from, cell: (r) => <ValidityText pl={r} today={today} />, card: "subtitle" },
      {
        id: "applies",
        header: t("pl.appliesTo"),
        minWidth: 220,
        value: (r) => listScope(r),
        cell: (r) => {
          const scope = listScope(r);
          return (
            <span className="flex min-w-0 items-center gap-1.5">
              <Tag>{lt(`scope.${scope}`)}</Tag>
              {scope === "buyer" && <span className="truncate text-[12.5px] text-ink-3">{r.buyers.map((b) => b.name).join(", ")}</span>}
              {scope === "country" && (
                <span className="flex items-center gap-1">
                  {r.countries.slice(0, 5).map((c) => (
                    <Flag key={c} country={c} size={14} title={c} />
                  ))}
                  {r.countries.length > 5 && <span className="text-[12px] text-ink-4">+{r.countries.length - 5}</span>}
                </span>
              )}
            </span>
          );
        },
        card: "hidden",
      },
      { id: "lines", header: t("pl.lines"), width: 80, align: "end", value: (r) => r.line_count, cell: (r) => <span className="mono tabular text-ink-2">{r.line_count}</span>, card: "hidden" },
    ],
    [t, lt, today],
  );

  return (
    <>
      <ListPage
        list={list}
        screen="PRL-01"
        title={t("pl.title")}
        noun={t("pl.noun")}
        count={rows.length}
        primaryAction={canWrite ? { label: t("pl.new"), onClick: openNew, shortcut: "N" } : null}
        exportResource="price_lists"
        archivable={perms.has("records:archived")}
        sortOptions={[{ id: "name", label: t("pl.name") }, { id: "validity", label: t("pl.validity") }]}
        searchPlaceholder={t("pl.search")}
        loading={lists.query.isLoading}
        error={lists.query.error}
        onRetry={() => void lists.query.refetch()}
        isEmpty={rows.length === 0}
        empty={{ title: t("pl.emptyTitle"), body: t("pl.emptyBody") }}
      >
        <DataTable
          label={t("pl.title")}
          list={list}
          rows={rows}
          columns={columns}
          getRowId={(r) => r.id}
          sorting="client"
          rowHref={(r) => `/price-lists/${r.id}`}
          rowMuted={(r) => !!r.archived_at}
          rowActions={(r) => {
            const g = priceListGuards(r, perms);
            return [{ id: "open", label: t("pl.open"), href: `/price-lists/${r.id}` }, ...(g.canClone ? [{ id: "clone", label: t("pl.clone"), href: `/price-lists/${r.id}?clone=1` }] : [])];
          }}
          hasMore={lists.hasMore}
          loadingMore={lists.isLoadingMore}
          onLoadMore={() => void lists.loadMore()}
          persistKey="price-lists"
          renderCard={(r) => (
            <span className="flex min-w-0 flex-col gap-1">
              <span className="flex items-center justify-between gap-2">
                <span className="mono text-[12px] text-ink-4">{r.ref}</span>
                <StatusText tone={STATUS_TONE[r.status]}>{lt(`status.${r.status}`)}</StatusText>
              </span>
              <span className="truncate text-[14px] font-medium text-ink">{r.name}</span>
              <span className="flex flex-wrap items-center gap-x-2 text-[12.5px] text-ink-4">
                <span className="mono">{r.currency}</span>
                {r.incoterm && <span>· {[r.incoterm, r.incoterm_place].filter(Boolean).join(" ")}</span>}
                <span>
                  · <ValidityText pl={r} today={today} />
                </span>
              </span>
            </span>
          )}
        />
      </ListPage>
      {creating && (
        <NewPriceListDialog
          onClose={() => {
            setCreating(false);
            if (params.get("new")) router.replace("/price-lists");
          }}
        />
      )}
    </>
  );
}

function NewPriceListDialog({ onClose }: { onClose: () => void }) {
  const t = useT("products");
  const ui = useUiT();
  const outcome = useDraftOutcome();
  const issueText = useIssueText("products");
  const errorText = useApiErrorText("products");
  const fieldErrorsOf = useApiFieldErrors("products");
  const toast = useToast();
  const router = useRouter();
  const create = useCreatePriceList();
  const [f, setF] = useState({ name: "", currency: "USD", incoterm: "", incoterm_place: "", valid_from: "", valid_to: "", buyer: "", buyers: [] as string[], countries: [] as string[], country: "" });
  const [submitted, setSubmitted] = useState(false);
  const [server, setServer] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const issues = checkHeader({ name: f.name, valid_from: f.valid_from || null, valid_to: f.valid_to || null, incoterm: f.incoterm || null, incoterm_place: f.incoterm_place || null });
  const errs = { ...issuesByField(issues, issueText), ...server };
  const show = (k: string) => (submitted ? errs[k] : undefined);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const close = () => {
    outcome.discarded();
    onClose();
  };

  // The lines come on the editor's grid: here the draft fills the header. The source and review dialogs render beside this one.
  const draft = useFormDraft({
    kind: "price_list",
    outcome,
    only: isHeaderDraftPath,
    // The currency starts as USD: it counts as filled only once the person changed it.
    current: () => ({ ...(f.name.trim() ? { name: f.name } : {}), ...(f.currency !== "USD" ? { currency: f.currency } : {}), ...(f.incoterm ? { incoterm: f.incoterm } : {}), ...(f.incoterm_place ? { incoterm_place: f.incoterm_place } : {}), ...(f.valid_from ? { valid_from: f.valid_from } : {}), ...(f.valid_to ? { valid_to: f.valid_to } : {}) }),
    apply: (picked) => {
      const r = applyPriceListHeader(picked);
      setF((x) => ({ ...x, ...r.patch }));
      return r.applied;
    },
  });

  const submit = async () => {
    setSubmitted(true);
    setFormError(null);
    if (issues.length || !f.currency) return;
    try {
      const created = await create.mutateAsync({
        name: f.name.trim(),
        currency: f.currency,
        incoterm: (f.incoterm || null) as IncotermCode | null,
        incoterm_place: f.incoterm_place || null,
        valid_from: f.valid_from || null,
        valid_to: f.valid_to || null,
        buyer_ids: f.buyers.length ? f.buyers : null,
        countries: f.countries.length ? f.countries : null,
      });
      outcome.saved({ name: f.name.trim(), currency: f.currency, incoterm: f.incoterm || null, incoterm_place: f.incoterm_place || null, valid_from: f.valid_from || null, valid_to: f.valid_to || null });
      toast(t("pl.created", { ref: created.ref }), { tone: "ok" });
      onClose();
      router.push(`/price-lists/${created.id}`);
    } catch (err) {
      const fields = fieldErrorsOf(err);
      setServer(fields);
      if (!Object.keys(fields).length) setFormError(errorText(err));
    }
  };

  return (
    <>
    <Dialog
      open
      onClose={close}
      size="lg"
      title={t("pl.newTitle")}
      description={t("pl.newHint")}
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            {t("form.cancel")}
          </Button>
          <Button variant="primary" loading={create.isPending} onClick={() => void submit()}>
            {t("pl.createAndOpen")}
          </Button>
        </>
      }
    >
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        className="grid gap-4 px-5 py-4 sm:grid-cols-2"
      >
        {formError && (
          <p role="alert" className="col-span-full m-0 text-[13px] text-block-ink">
            {formError}
          </p>
        )}
        {draft.available && (
          <Button variant="ai" className="col-span-full max-md:min-h-11 max-md:w-full sm:justify-self-start" onClick={draft.open} loading={draft.pending}>
            {ui("ai.draft.button")}
          </Button>
        )}
        <TextInput label={t("pl.name")} required value={f.name} onChange={(v) => set("name", v)} error={show("name")} placeholder={t("pl.namePlaceholder")} autoFocus className="sm:col-span-2" />
        <CurrencyPicker label={t("pl.currency")} required value={f.currency} onChange={(v) => set("currency", v)} />
        <div className="grid grid-cols-[120px_minmax(0,1fr)] gap-2">
          <IncotermPicker label={t("pl.incoterm")} value={f.incoterm} onChange={(v) => set("incoterm", v)} showHint={false} error={show("incoterm")} />
          <TextInput label={t("pl.place")} value={f.incoterm_place} onChange={(v) => set("incoterm_place", v)} placeholder={t("pl.placePlaceholder")} />
        </div>
        <DateInput label={t("pl.validFrom")} value={f.valid_from} onChange={(v) => set("valid_from", v ?? "")} optional />
        <DateInput label={t("pl.validTo")} value={f.valid_to} onChange={(v) => set("valid_to", v ?? "")} error={show("valid_to")} optional />
        <div className="flex flex-col gap-2 sm:col-span-2">
          <PartyPicker label={t("pl.buyers")} role="customer" value={f.buyer} onChange={(v) => { if (v && !f.buyers.includes(v)) set("buyers", [...f.buyers, v]); set("buyer", ""); }} optional hint={t("pl.buyersHint")} />
          {f.buyers.length > 0 && <BuyerChips ids={f.buyers} onRemove={(id) => set("buyers", f.buyers.filter((x) => x !== id))} />}
        </div>
        <CountriesField value={f.countries} onChange={(v) => set("countries", v)} className="sm:col-span-2" />
      </form>
    </Dialog>
    {draft.element}
    </>
  );
}

/** Chosen buyers as removable chips (names from the parties search). */
export function BuyerChips({ ids, names, onRemove }: { ids: string[]; names?: Record<string, string>; onRemove: (id: string) => void }) {
  const t = useT("products");
  return (
    <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
      {ids.map((id) => (
        <li key={id} className="inline-flex items-center gap-1 rounded-chip border border-hairline bg-subtle py-0.5 pe-1 ps-2 text-[12.5px] text-ink-2">
          {names?.[id] ?? <BuyerName id={id} />}
          <button type="button" aria-label={t("pl.removeBuyer", { name: names?.[id] ?? id })} onClick={() => onRemove(id)} className="flex size-5 items-center justify-center rounded text-ink-4 hover:bg-hover hover:text-ink max-md:size-8">
            ×
          </button>
        </li>
      ))}
    </ul>
  );
}

function BuyerName({ id }: { id: string }) {
  const party = useParty(id);
  return <>{party.data?.display_name ?? party.data?.legal_name ?? "…"}</>;
}

/** Countries a list applies to: a country picker that adds flags. */
export function CountriesField({ value, onChange, className, disabled }: { value: string[]; onChange: (v: string[]) => void; className?: string; disabled?: boolean }) {
  const t = useT("products");
  const [pick, setPick] = useState("");
  return (
    <div className={`flex flex-col gap-2 ${className ?? ""}`}>
      <CountryPicker label={t("pl.countries")} value={pick} disabled={disabled} onChange={(v) => { if (v && !value.includes(v)) onChange([...value, v]); setPick(""); }} optional hint={t("pl.countriesHint")} />
      {value.length > 0 && (
        <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
          {value.map((c) => (
            <li key={c} className="inline-flex items-center gap-1.5 rounded-chip border border-hairline bg-subtle py-0.5 pe-1 ps-2 text-[12.5px] text-ink-2">
              <Flag country={c} size={12} />
              {c}
              {!disabled && (
                <button type="button" aria-label={t("pl.removeCountry", { country: c })} onClick={() => onChange(value.filter((x) => x !== c))} className="flex size-5 items-center justify-center rounded text-ink-4 hover:bg-hover hover:text-ink max-md:size-8">
                  ×
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

