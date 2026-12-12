"use client";

// SET-10 Master lists: the workspace's own units, package types and places, beside the standard lists they extend.
import { useDeferredValue, useMemo, useState } from "react";
import { codeConflictMessage, inUseOf, isCodeTooLongError, masterEntryProblems, packageCodeTooLong, matchesEntry, normaliseCode, packageSize, packageVolumeM3, PLACE_KINDS, trimZeros, unitEquation, UNIT_KINDS, type MasterEntry, type MasterEntryInput, type MasterListKind, type PlaceKind, type UnitKind } from "@/lib/api/master-lists";
import { useArchiveMasterEntry, useCreateMasterEntry, useMasterList, useRestoreMasterEntry, useUpdateMasterEntry } from "@/lib/api/master-lists/hooks";
import { matchesQuery, usePackageTypes, usePortSearch, useUnits, type PackageTypeRead, type PortRead, type UnitRead } from "@/lib/api/reference";
import { useWorkspace } from "@/lib/api/workspace/hooks";
import { isApiError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { formatDecimal } from "@/lib/format";
import { DataTable, DependentsList, SectionDrawer, type FieldSpec, type FormValues, type TableColumn } from "@/components/patterns";
import { Button, ConfirmDialog, CountryPicker, EmptyState, Flag, PortPicker, Select, Switch, TextInput } from "@/components/ui";
import { IconPlus, IconSearch } from "@/components/ui/icons";
import { Panel, PanelHead, ReadOnlyNote, str, throwIfErrors, useHas, useRun, useSettingsT } from "../kit";

/** Rows of a standard list shown at first, and per "Show more". */
const STANDARD_ROWS = 12;
const MORE_ROWS = 40;

export function MasterListTab({ kind }: { kind: MasterListKind }) {
  const { t, tx } = useSettingsT();
  const has = useHas();
  const canEdit = has("settings:manage");
  const canSeeArchived = has("records:archived");
  const [archived, setArchived] = useState(false);
  const [search, setSearch] = useState("");
  const q = useMasterList(kind, archived ? { include_archived: true } : {});
  const units = useUnits();
  const archive = useArchiveMasterEntry(kind);
  const restore = useRestoreMasterEntry(kind);
  const run = useRun();
  const errorText = useErrorText();
  const [editing, setEditing] = useState<MasterEntry | "new" | null>(null);
  const [archiving, setArchiving] = useState<MasterEntry | null>(null);
  const [archiveError, setArchiveError] = useState<unknown>(null);
  const k = `lists.master.${kind}`;

  const symbolOf = useMemo(() => new Map((units.data ?? []).map((u) => [u.code, u.symbol || u.code])), [units.data]);
  const all = useMemo(() => q.data ?? [], [q.data]);
  const rows = useMemo(() => all.filter((e) => matchesEntry(e, search)), [all, search]);
  const liveCount = all.filter((e) => !e.archived_at).length;

  const code: TableColumn<MasterEntry> = {
    id: "code",
    header: t("lists.master.col.code"),
    value: (r) => r.code,
    width: 120,
    card: "badge",
    cell: (r) => (
      <span className="inline-flex items-center gap-1.5">
        {r.country_code && <Flag country={r.country_code} size={13} />}
        <span className="mono text-[12.5px] text-ink">{r.code}</span>
        {kind === "package_types" && packageCodeTooLong(r.code) && <span className="text-[11.5px] text-warn-ink">{t("lists.master.tooLong")}</span>}
      </span>
    ),
  };
  const name: TableColumn<MasterEntry> = {
    id: "name",
    header: t("lists.master.col.name"),
    value: (r) => r.name,
    width: 280,
    card: "title",
    cell: (r) => (
      <span className="flex min-w-0 flex-col">
        <span className="truncate font-medium text-ink">{r.name}</span>
        {r.notes && <span className="truncate text-[12px] text-ink-4">{r.notes}</span>}
      </span>
    ),
  };
  const dash = <span className="text-ink-5">—</span>;
  const columns: TableColumn<MasterEntry>[] =
    kind === "units"
      ? [
          code,
          name,
          { id: "measures", header: t("lists.master.col.measures"), value: (r) => r.unit_kind ?? "", width: 130, card: "meta", cell: (r) => <span className="text-ink-2">{r.unit_kind ? tx(`lists.master.unitKinds.${r.unit_kind}`) : "—"}</span> },
          { id: "equals", header: t("lists.master.col.equals"), value: (r) => r.factor_to_base ?? "", width: 200, card: "subtitle", cell: (r) => <span className="tabular text-ink-2">{unitEquation(r, symbolOf.get(r.base_code ?? "")) ?? "—"}</span> },
        ]
      : kind === "package_types"
        ? [
            code,
            name,
            { id: "size", header: t("lists.master.col.size"), value: (r) => r.length_cm ?? "", width: 170, card: "subtitle", cell: (r) => <span className="tabular text-ink-2">{packageSize(r) ?? dash}</span> },
            { id: "volume", header: t("lists.master.col.volume"), value: (r) => packageVolumeM3(r) ?? "", width: 110, align: "end", cell: (r) => <span className="tabular text-ink-2">{packageVolumeM3(r) ? `${formatDecimal(packageVolumeM3(r)!, 3)} m³` : dash}</span> },
            { id: "tare", header: t("lists.master.col.tare"), value: (r) => r.tare_kg ?? "", width: 140, align: "end", card: "meta", cell: (r) => <span className="tabular text-ink-2">{r.tare_kg ? `${formatDecimal(trimZeros(r.tare_kg))} kg` : dash}</span> },
          ]
        : [
            code,
            name,
            { id: "placeKind", header: t("lists.master.col.placeKind"), value: (r) => r.place_kind ?? "", width: 190, card: "meta", cell: (r) => <span className="text-ink-2">{r.place_kind ? tx(`lists.master.placeKinds.${r.place_kind}`) : "—"}</span> },
            { id: "region", header: t("lists.master.col.region"), value: (r) => r.subdivision ?? "", width: 150, cell: (r) => <span className="truncate text-ink-3">{r.subdivision ?? "—"}</span> },
            { id: "via", header: t("lists.master.col.via"), value: (r) => r.nearest_port ?? "", width: 120, card: "subtitle", cell: (r) => (r.nearest_port ? <span className="mono text-[12.5px] text-ink-2">{r.nearest_port}</span> : dash) },
          ];

  return (
    <div className="flex flex-col gap-5">
      {!canEdit && <ReadOnlyNote>{t("lists.master.readOnly")}</ReadOnlyNote>}
      <Panel className="overflow-hidden" aria-labelledby={`${kind}-own-h`} as="section">
        <PanelHead
          title={<span id={`${kind}-own-h`}>{tx(`${k}.ownTitle`)}</span>}
          meta={tx(`${k}.ownMeta`, { count: liveCount })}
          actions={
            canEdit ? (
              <Button size="sm" variant="primary" icon={<IconPlus size={13} />} onClick={() => setEditing("new")}>
                {tx(`${k}.add`)}
              </Button>
            ) : null
          }
        />
        {(all.length > 4 || search || canSeeArchived) && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-soft px-4 py-2.5">
            <TextInput label={t("lists.master.searchOwn")} labelHidden value={search} onChange={setSearch} placeholder={t("lists.master.searchOwnPlaceholder")} leading={<IconSearch size={14} />} clearable className="w-full sm:w-[260px]" />
            {canSeeArchived && <Switch size="sm" checked={archived} onChange={setArchived} label={t("common.showArchived")} />}
          </div>
        )}
        <DataTable
          label={tx(`${k}.ownTitle`)}
          rows={rows}
          columns={columns}
          getRowId={(r) => r.id}
          loading={q.isPending}
          fill={false}
          rowMuted={(r) => !!r.archived_at}
          onRowOpen={canEdit ? (r) => !r.archived_at && setEditing(r) : undefined}
          rowActions={
            canEdit
              ? (r) =>
                  r.archived_at
                    ? [{ id: "restore", label: t("lists.master.restore"), onSelect: () => run(() => restore.mutateAsync(r), { success: t("lists.master.restored", { code: r.code }) }) }]
                    : [
                        { id: "edit", label: t("common.edit"), onSelect: () => setEditing(r) },
                        { id: "archive", label: t("common.archive"), tone: "danger", onSelect: () => (setArchiveError(null), setArchiving(r)) },
                      ]
              : undefined
          }
          empty={
            <EmptyState title={search ? t("lists.master.noMatch") : tx(`${k}.empty.title`)} drawing="doc">
              {search ? t("lists.master.noMatchBody") : tx(`${k}.empty.body`)}
            </EmptyState>
          }
        />
      </Panel>

      {kind === "ports" ? <StandardPorts /> : <StandardList kind={kind} />}

      <EntryDrawer kind={kind} editing={editing} onClose={() => setEditing(null)} />
      <ConfirmDialog
        open={!!archiving}
        onClose={() => setArchiving(null)}
        tone="danger"
        title={t("lists.master.archiveTitle", { code: archiving?.code ?? "", name: archiving?.name ?? "" })}
        confirmLabel={t("lists.master.archiveConfirm")}
        onConfirm={async () => {
          const r = archiving!;
          try {
            await archive.mutateAsync(r);
            setArchiving(null);
            await run(async () => undefined, { success: t("common.archivedToast", { name: r.name }) });
          } catch (err) {
            setArchiveError(err);
          }
        }}
      >
        {inUseOf(archiveError) ? (
          // custom package types and places: records still use it (409 in_use); the server's sentence carries the count.
          <div className="flex flex-col gap-2">
            <p className="m-0 text-block-ink">{inUseOf(archiveError)!.detail}</p>
            <p className="m-0 text-[13px] text-ink-3">{t("lists.master.inUseArchiveHint")}</p>
          </div>
        ) : isApiError(archiveError, "has_dependents") ? (
          <div className="flex flex-col gap-2">
            <p className="m-0 text-block-ink">{t("lists.master.inUse")}</p>
            <DependentsList dependents={archiveError.dependents} />
          </div>
        ) : archiveError ? (
          <p className="m-0 text-block-ink">{errorText(archiveError)}</p>
        ) : (
          t("lists.master.archiveBody")
        )}
      </ConfirmDialog>
    </div>
  );
}

/* ---------------------------------------------------------------- drawer */

function EntryDrawer({ kind, editing, onClose }: { kind: MasterListKind; editing: MasterEntry | "new" | null; onClose: () => void }) {
  const { t, tx } = useSettingsT();
  const units = useUnits();
  const packages = usePackageTypes();
  const ws = useWorkspace();
  const create = useCreateMasterEntry(kind);
  const update = useUpdateMasterEntry(kind);
  const r = editing === "new" ? null : editing;
  const k = `lists.master.${kind}`;
  const standardUnits = units.data ?? [];

  const fields: FieldSpec[] = [
    { name: "code", label: t("lists.master.fields.code"), type: "text", required: true, help: tx(`${k}.codeHelp`), placeholder: tx(`${k}.codePlaceholder`), maxLength: kind === "ports" ? 5 : kind === "package_types" ? 16 : 6 },
    { name: "name", label: t("lists.master.fields.name"), type: "text", required: true, placeholder: tx(`${k}.namePlaceholder`) },
  ];
  if (kind === "units") {
    fields.push(
      { name: "unit_kind", label: t("lists.master.fields.unitKind"), type: "select", required: true, options: UNIT_KINDS.map((u) => ({ value: u, label: tx(`lists.master.unitKinds.${u}`) })) },
      { name: "symbol", label: t("lists.master.fields.symbol"), type: "text", maxLength: 8, placeholder: "bag" },
      {
        name: "base_code",
        label: t("lists.master.fields.base"),
        type: "custom",
        required: true,
        render: (p) => {
          const kindNow = str(p.values.unit_kind) as UnitKind | "";
          const opts = standardUnits.filter((u) => !kindNow || u.kind === kindNow).map((u) => ({ value: u.code, label: `${u.name} (${u.symbol || u.code})` }));
          return <Select id={p.id} value={p.value} onChange={p.onChange} options={opts} invalid={p.invalid} describedBy={p.describedBy} disabled={!kindNow} placeholder={kindNow ? t("lists.master.chooseBase") : t("lists.master.chooseKindFirst")} />;
        },
      },
      { name: "factor_to_base", label: t("lists.master.fields.factor"), type: "decimal", required: true, scale: 6, min: "0", help: t("lists.master.help.factor") },
    );
  }
  if (kind === "package_types") {
    fields.push(
      { name: "length_cm", label: t("lists.master.fields.length"), type: "decimal", scale: 2, min: "0", unit: "cm", section: t("lists.master.sections.size") },
      { name: "width_cm", label: t("lists.master.fields.width"), type: "decimal", scale: 2, min: "0", unit: "cm", section: t("lists.master.sections.size") },
      { name: "height_cm", label: t("lists.master.fields.height"), type: "decimal", scale: 2, min: "0", unit: "cm", section: t("lists.master.sections.size") },
      { name: "tare_kg", label: t("lists.master.fields.tare"), type: "decimal", scale: 3, min: "0", unit: "kg", section: t("lists.master.sections.size"), help: t("lists.master.help.tare") },
    );
  }
  if (kind === "ports") {
    fields.push(
      { name: "place_kind", label: t("lists.master.fields.placeKind"), type: "select", required: true, options: PLACE_KINDS.map((p) => ({ value: p, label: tx(`lists.master.placeKinds.${p}`) })) },
      { name: "country_code", label: t("lists.master.fields.country"), type: "custom", required: true, render: (p) => <CountryPicker id={p.id} value={p.value} onChange={(v) => p.onChange(v)} invalid={p.invalid} /> },
      { name: "subdivision", label: t("lists.master.fields.subdivision"), type: "text" },
      { name: "nearest_port", label: t("lists.master.fields.via"), type: "custom", help: t("lists.master.help.via"), render: (p) => <PortPicker id={p.id} value={p.value} onChange={(v) => p.onChange(v)} invalid={p.invalid} country={str(p.values.country_code) || undefined} /> },
    );
  }
  fields.push({ name: "notes", label: t("lists.master.fields.notes"), type: "textarea", span: 2 });

  const initial: FormValues = r
    ? {
        code: r.code,
        name: r.name,
        notes: r.notes ?? "",
        unit_kind: r.unit_kind ?? "",
        symbol: r.symbol ?? "",
        base_code: r.base_code ?? "",
        factor_to_base: r.factor_to_base ?? "",
        length_cm: r.length_cm ?? "",
        width_cm: r.width_cm ?? "",
        height_cm: r.height_cm ?? "",
        tare_kg: r.tare_kg ?? "",
        place_kind: r.place_kind ?? "",
        country_code: r.country_code ?? "",
        subdivision: r.subdivision ?? "",
        nearest_port: r.nearest_port ?? "",
      }
    : kind === "units"
      ? { unit_kind: "weight", base_code: "KGM" }
      : kind === "ports"
        ? { place_kind: "icd", country_code: ws.data?.country ?? "" }
        : {};

  const toInput = (v: FormValues): MasterEntryInput => {
    const opt = (name: string) => str(v[name]) || null;
    const body: MasterEntryInput = { code: normaliseCode(str(v.code)), name: str(v.name), notes: opt("notes") };
    if (kind === "units") Object.assign(body, { unit_kind: (opt("unit_kind") as UnitKind | null) ?? null, symbol: opt("symbol"), base_code: opt("base_code"), factor_to_base: opt("factor_to_base") });
    if (kind === "package_types") Object.assign(body, { length_cm: opt("length_cm"), width_cm: opt("width_cm"), height_cm: opt("height_cm"), tare_kg: opt("tare_kg") });
    if (kind === "ports") Object.assign(body, { place_kind: (opt("place_kind") as PlaceKind | null) ?? null, country_code: opt("country_code")?.toUpperCase() ?? null, subdivision: opt("subdivision"), nearest_port: opt("nearest_port")?.toUpperCase() ?? null });
    const standard =
      kind === "units"
        ? { codes: new Set(standardUnits.map((u) => u.code)), unitKinds: new Map(standardUnits.map((u) => [u.code, u.kind])) }
        : kind === "package_types"
          ? { codes: new Set((packages.data ?? []).map((p) => p.code)) }
          : {};
    const problems = masterEntryProblems(kind, body, standard);
    // An entry kept as it is (an older code of 9 to 16 characters) can still change its name or size.
    const codeUnchanged = !!r && body.code === r.code;
    if (codeUnchanged) delete problems.code;
    throwIfErrors(Object.fromEntries(Object.entries(problems).map(([f, code]) => [f, tx(`lists.master.problems.${code}`)])));
    // The code is left out of the update when it has not changed.
    if (codeUnchanged) delete (body as Partial<MasterEntryInput>).code;
    return body;
  };

  return (
    <SectionDrawer
      key={r?.id ?? String(editing)}
      open={!!editing}
      onClose={onClose}
      title={r ? t("lists.master.editTitle", { code: r.code }) : tx(`${k}.add`)}
      saveLabel={r ? t("common.save") : tx(`${k}.addConfirm`)}
      fields={fields}
      width={600}
      initial={initial}
      onSave={async (v) => {
        const body = toInput(v);
        try {
          if (r) await update.mutateAsync({ entry: r, patch: body });
          else await create.mutateAsync(body);
        } catch (err) {
          const text = codeConflictMessage(err, tx("lists.master.problems.code_standard"));
          if (text) throwIfErrors({ code: text });
          // custom package types and places
          if (isCodeTooLongError(err)) throwIfErrors({ code: tx("lists.master.problems.package_code_too_long") });
          const used = inUseOf(err);
          if (used) {
            const fieldText = t("lists.master.inUseField");
            throwIfErrors({ _banner: t("lists.master.inUseEdit", { count: used.count, code: r?.code ?? "" }), ...Object.fromEntries(used.fields.map((f) => [f, fieldText])) });
          }
          throw err;
        }
      }}
    />
  );
}

/* ---------------------------------------------------------------- standard lists */

function StandardList({ kind }: { kind: "units" | "package_types" }) {
  const { t, tx } = useSettingsT();
  const units = useUnits();
  const packages = usePackageTypes();
  const [search, setSearch] = useState("");
  const [unitKind, setUnitKind] = useState<UnitKind | "">("");
  const deferred = useDeferredValue(search);
  const [limit, setLimit] = useState(STANDARD_ROWS);
  const k = `lists.master.${kind}`;

  const unitRows = useMemo(() => (units.data ?? []).filter((u) => (!unitKind || u.kind === unitKind) && matchesQuery(deferred, u.code, u.name, u.symbol)), [units.data, unitKind, deferred]);
  const packageRows = useMemo(() => (packages.data ?? []).filter((p) => matchesQuery(deferred, p.code, p.name)), [packages.data, deferred]);
  const total = kind === "units" ? unitRows.length : packageRows.length;
  const shown = Math.min(total, limit);
  const query = kind === "units" ? units : packages;

  const unitColumns: TableColumn<UnitRead>[] = [
    { id: "code", header: t("lists.master.col.code"), value: (u) => u.code, width: 110, card: "badge", cell: (u) => <span className="mono text-[12.5px] text-ink">{u.code}</span> },
    { id: "name", header: t("lists.master.col.name"), value: (u) => u.name, width: 280, card: "title", cell: (u) => <span className="text-ink first-letter:uppercase">{u.name}</span> },
    { id: "symbol", header: t("lists.master.col.symbol"), value: (u) => u.symbol ?? "", width: 90, cell: (u) => <span className="text-ink-2">{u.symbol ?? "—"}</span> },
    { id: "measures", header: t("lists.master.col.measures"), value: (u) => u.kind, width: 130, card: "meta", cell: (u) => <span className="text-ink-3">{tx(`lists.master.unitKinds.${u.kind}`)}</span> },
    { id: "factor", header: t("lists.master.col.factor"), value: (u) => u.factor_to_base ?? "", width: 150, align: "end", cell: (u) => <span className="tabular text-ink-3">{u.is_base ? t("lists.master.base") : u.factor_to_base ? `× ${trimZeros(u.factor_to_base)}` : "—"}</span> },
  ];
  const packageColumns: TableColumn<PackageTypeRead>[] = [
    { id: "code", header: t("lists.master.col.code"), value: (p) => p.code, width: 100, card: "badge", cell: (p) => <span className="mono text-[12.5px] text-ink">{p.code}</span> },
    { id: "name", header: t("lists.master.col.name"), value: (p) => p.name, width: 520, card: "title", cell: (p) => <span className="text-ink">{p.name}</span> },
  ];

  return (
    <Panel className="overflow-hidden" as="section" aria-labelledby={`${kind}-std-h`}>
      <PanelHead title={<span id={`${kind}-std-h`}>{t("lists.master.standardTitle")}</span>} meta={tx(`${k}.standardMeta`, { count: (query.data ?? []).length })} />
      <div className="flex flex-wrap items-center gap-3 border-b border-line-soft px-4 py-2.5">
        <TextInput label={tx(`${k}.searchStandard`)} labelHidden value={search} onChange={(v) => (setSearch(v), setLimit(STANDARD_ROWS))} placeholder={tx(`${k}.searchStandard`)} leading={<IconSearch size={14} />} clearable className="w-full sm:w-[260px]" />
        {kind === "units" && (
          <Select
            size="sm"
            label={t("lists.master.col.measures")}
            labelHidden
            className="w-full sm:w-[180px]"
            value={unitKind}
            onChange={(v) => (setUnitKind(v as UnitKind | ""), setLimit(STANDARD_ROWS))}
            options={[{ value: "", label: t("lists.master.allKinds") }, ...UNIT_KINDS.map((u) => ({ value: u, label: tx(`lists.master.unitKinds.${u}`) }))]}
          />
        )}
        <span className="ms-auto text-[12.5px] tabular text-ink-4" aria-live="polite">
          {total > shown ? t("lists.master.showingOf", { shown, total }) : t("lists.master.matches", { count: total })}
        </span>
      </div>
      {kind === "units" ? (
        <DataTable label={t("lists.master.standardTitle")} rows={unitRows.slice(0, limit)} columns={unitColumns} getRowId={(u) => u.code} loading={units.isPending} fill={false} empty={<EmptyState title={t("lists.master.noMatch")}>{t("lists.master.noMatchStandard")}</EmptyState>} />
      ) : (
        <DataTable label={t("lists.master.standardTitle")} rows={packageRows.slice(0, limit)} columns={packageColumns} getRowId={(p) => p.code} loading={packages.isPending} fill={false} empty={<EmptyState title={t("lists.master.noMatch")}>{t("lists.master.noMatchStandard")}</EmptyState>} />
      )}
      {total > shown && (
        <div className="flex justify-center border-t border-line-soft px-4 py-2.5">
          <Button variant="ghost" size="sm" onClick={() => setLimit((n) => n + MORE_ROWS)}>
            {t("lists.master.showMore", { count: Math.min(MORE_ROWS, total - shown) })}
          </Button>
        </div>
      )}
    </Panel>
  );
}

function StandardPorts() {
  const { t, tx } = useSettingsT();
  const [search, setSearch] = useState("");
  const deferred = useDeferredValue(search.trim());
  const enabled = deferred.length >= 2;
  const ports = usePortSearch(deferred, { enabled, limit: 25 });
  const rows = enabled ? (ports.data?.items ?? []) : [];
  const columns: TableColumn<PortRead>[] = [
    {
      id: "code",
      header: t("lists.master.col.code"),
      value: (p) => p.unlocode,
      width: 120,
      card: "badge",
      cell: (p) => (
        <span className="inline-flex items-center gap-1.5">
          <Flag country={p.country_code} size={13} />
          <span className="mono text-[12.5px] text-ink">{p.unlocode}</span>
        </span>
      ),
    },
    { id: "name", header: t("lists.master.col.name"), value: (p) => p.name, width: 260, card: "title", cell: (p) => <span className="text-ink">{p.name}</span> },
    { id: "region", header: t("lists.master.col.region"), value: (p) => p.subdivision ?? "", width: 120, cell: (p) => <span className="text-ink-3">{p.subdivision ?? "—"}</span> },
    { id: "functions", header: t("lists.master.col.functions"), value: (p) => p.functions.join(","), width: 260, card: "meta", cell: (p) => <span className="text-ink-3">{p.functions.map((f) => tx(`lists.master.portFunctions.${f}`)).join(" · ") || "—"}</span> },
  ];
  return (
    <Panel className="overflow-hidden" as="section" aria-labelledby="ports-std-h">
      <PanelHead title={<span id="ports-std-h">{t("lists.master.ports.standardTitle")}</span>} meta={t("lists.master.ports.standardMeta")} />
      <div className="flex flex-wrap items-center gap-3 border-b border-line-soft px-4 py-2.5">
        <TextInput label={t("lists.master.ports.searchStandard")} labelHidden value={search} onChange={setSearch} placeholder={t("lists.master.ports.searchStandard")} leading={<IconSearch size={14} />} clearable className="w-full sm:w-[300px]" />
        {enabled && !ports.isPending && (
          <span className="ms-auto text-[12.5px] tabular text-ink-4" aria-live="polite">
            {t("lists.master.matches", { count: rows.length })}
          </span>
        )}
      </div>
      {enabled ? (
        <DataTable label={t("lists.master.ports.standardTitle")} rows={rows} columns={columns} getRowId={(p) => p.unlocode} loading={ports.isPending} fill={false} empty={<EmptyState title={t("lists.master.noMatch")}>{t("lists.master.ports.noPort")}</EmptyState>} />
      ) : (
        <p className="m-0 px-4 py-6 text-center text-[13px] text-ink-4">{t("lists.master.ports.typeToSearch")}</p>
      )}
    </Panel>
  );
}
