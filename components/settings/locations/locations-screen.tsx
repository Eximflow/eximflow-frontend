"use client";

// SET-05 Branches and locations: the sites of each legal entity (offices, plants, warehouses), on the real API.
import { useEffect, useMemo, useState } from "react";
import { LOCATION_KINDS, locationAddress, validateLocationForm, type Location, type LocationCreate, type LocationKind, type LocationUpdate } from "@/lib/api/locations";
import { useArchiveLocation, useCreateLocation, useLocations, useUpdateLocation, type LocationFilters } from "@/lib/api/locations/hooks";
import { useEntities } from "@/lib/api/entities/hooks";
import { useWorkspace } from "@/lib/api/workspace/hooks";
import { etagOf } from "@/lib/api/core/etag";
import { isApiError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { DependentsList, ErrorPanel, SectionDrawer, type FieldSpec, type FormValues } from "@/components/patterns";
import { Button, Checkbox, Combobox, ConfirmDialog, CountryPicker, EmptyState, Flag, IconButton, Pill, Select, TextInput, DropdownMenu } from "@/components/ui";
import { IconBuilding, IconMore, IconPlus } from "@/components/ui/icons";
import { Panel, ReadOnlyNote, SettingsPage, str, throwIfErrors, useHas, useRun, useSettingsT, zoneOptions } from "../kit";
import { LocationDetailDrawer } from "./location-detail";

export function LocationsScreen() {
  const { t, tx } = useSettingsT();
  const has = useHas();
  const canEdit = has("settings:manage");
  const canSeeArchived = has("records:archived");
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("");
  const [country, setCountry] = useState("");
  const [entityId, setEntityId] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setQ(search.trim()), 250);
    return () => clearTimeout(id);
  }, [search]);

  const filters: LocationFilters = {
    q: q || undefined,
    kind: (kind || undefined) as LocationKind | undefined,
    country: country || undefined,
    entity_id: entityId || undefined,
    include_archived: showArchived && canSeeArchived ? true : undefined,
  };
  const filtered = !!(q || kind || country || entityId || showArchived);
  const list = useLocations(filters);
  const entities = useEntities();
  const entityList = useMemo(() => entities.data?.items ?? [], [entities.data]);
  const entityName = (id: string) => entityList.find((e) => e.id === id)?.code ?? "";
  const multiEntity = entityList.length > 1;

  const archive = useArchiveLocation();
  const run = useRun();
  const errorText = useErrorText();
  // Keep ids, not records: after a refetch (say, a 412) the drawers and the next write use the current version.
  const [openId, setOpenId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | "new" | null>(null);
  const [archivingId, setArchivingId] = useState<string | null>(null);
  const [archiveError, setArchiveError] = useState<unknown>(null);
  const rows = list.items;
  const editing = editingId && editingId !== "new" ? (rows.find((l) => l.id === editingId) ?? null) : null;
  const archiving = rows.find((l) => l.id === archivingId) ?? null;
  const opened = rows.find((l) => l.id === openId) ?? null;

  return (
    <SettingsPage
      screen="SET-05"
      title={t("sections.locations.label")}
      description={t("locations.intro")}
      actions={
        canEdit ? (
          <Button variant="primary" size="sm" icon={<IconPlus size={13} />} onClick={() => setEditingId("new")}>
            {t("locations.add")}
          </Button>
        ) : null
      }
    >
      {!canEdit && <ReadOnlyNote>{t("locations.readOnly")}</ReadOnlyNote>}
      <div role="search" aria-label={t("locations.filters.label")} className="flex flex-wrap items-end gap-2">
        <TextInput className="w-full sm:w-[240px]" label={t("locations.filters.search")} labelHidden value={search} onChange={setSearch} placeholder={t("locations.filters.search")} clearable />
        <Select
          className="w-[170px]"
          label={t("locations.filters.kind")}
          labelHidden
          value={kind}
          onChange={setKind}
          options={[{ value: "", label: t("locations.filters.allKinds") }, ...LOCATION_KINDS.map((k) => ({ value: k, label: tx(`locations.kinds.${k}`) }))]}
        />
        <CountryPicker className="w-[200px]" label={t("locations.filters.country")} labelHidden value={country} onChange={setCountry} placeholder={t("locations.filters.allCountries")} />
        {multiEntity && (
          <Select
            className="w-[190px]"
            label={t("locations.filters.entity")}
            labelHidden
            value={entityId}
            onChange={setEntityId}
            options={[{ value: "", label: t("locations.filters.allEntities") }, ...entityList.map((e) => ({ value: e.id, label: `${e.code} · ${e.legal_name}` }))]}
          />
        )}
        {canSeeArchived && <Checkbox checked={showArchived} onChange={setShowArchived} label={t("locations.filters.showArchived")} />}
        {filtered && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setSearch("");
              setQ("");
              setKind("");
              setCountry("");
              setEntityId("");
              setShowArchived(false);
            }}
          >
            {t("locations.filters.clear")}
          </Button>
        )}
      </div>

      {list.query.error ? (
        <ErrorPanel error={list.query.error} onRetry={() => void list.query.refetch()} />
      ) : list.query.isPending ? (
        <div className="grid gap-3 md:grid-cols-2" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="skeleton h-[132px] rounded-card" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <Panel>
          <EmptyState title={filtered ? t("locations.noMatch.title") : t("locations.empty.title")} drawing="doc">
            {filtered ? t("locations.noMatch.body") : t("locations.empty.body")}
          </EmptyState>
        </Panel>
      ) : (
        <>
          <ul className="m-0 grid list-none gap-3 p-0 md:grid-cols-2 ultra:grid-cols-3">
            {rows.map((l) => (
              <li key={l.id}>
                <Panel as="article" className="flex h-full flex-col gap-2 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-control bg-subtle text-ink-3">
                        <IconBuilding size={15} />
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="m-0 truncate text-[14px] font-semibold text-ink">
                            <button type="button" onClick={() => setOpenId(l.id)} className="max-w-full truncate text-start hover:underline">
                              {l.name}
                            </button>
                          </h3>
                          {l.kind === "head_office" && <Pill tone="ok">{tx("locations.kinds.head_office")}</Pill>}
                          {l.archived_at && <Pill tone="neutral">{t("locations.archivedBadge")}</Pill>}
                        </div>
                        <div className="text-[12.5px] text-ink-4">
                          {l.kind === "head_office" ? l.code : `${tx(`locations.kinds.${l.kind}`)} · ${l.code}`}
                          {multiEntity && entityName(l.entity_id) ? ` · ${entityName(l.entity_id)}` : ""}
                        </div>
                      </div>
                    </div>
                    <DropdownMenu
                      label={t("locations.actionsFor", { name: l.name })}
                      trigger={<IconButton label={t("locations.actionsFor", { name: l.name })} noTooltip icon={<IconMore size={15} />} variant="ghost" size="sm" />}
                      items={[
                        { key: "view", label: t("locations.view"), onSelect: () => setOpenId(l.id) },
                        ...(canEdit && !l.archived_at
                          ? [
                              { key: "edit", label: t("common.edit"), onSelect: () => setEditingId(l.id) },
                              { kind: "separator" as const, key: "s" },
                              { key: "archive", label: t("common.archive"), tone: "danger" as const, onSelect: () => (setArchiveError(null), setArchivingId(l.id)) },
                            ]
                          : []),
                      ]}
                    />
                  </div>
                  <p className="m-0 flex items-start gap-1.5 text-[13px] text-ink-2">
                    <Flag country={l.country} size={13} className="mt-1" />
                    {locationAddress(l)}
                  </p>
                </Panel>
              </li>
            ))}
          </ul>
          {list.hasMore && (
            <Button variant="secondary" size="sm" className="self-center" onClick={() => void list.loadMore()} disabled={list.isLoadingMore}>
              {t("locations.loadMore")}
            </Button>
          )}
        </>
      )}

      <LocationDetailDrawer
        location={opened}
        entityName={opened ? entityName(opened.entity_id) : ""}
        onClose={() => setOpenId(null)}
        onEdit={
          canEdit
            ? (l) => {
                setOpenId(null);
                setEditingId(l.id);
              }
            : undefined
        }
      />
      <LocationForm
        key={editing?.id ?? String(editingId)}
        location={editing}
        open={editingId === "new" || !!editing}
        onClose={() => setEditingId(null)}
        entities={entityList.filter((e) => !e.archived_at || e.id === editing?.entity_id).map((e) => ({ value: e.id, label: `${e.code} · ${e.legal_name}` }))}
        defaultEntityId={entityList.find((e) => e.is_default)?.id ?? entityList[0]?.id}
      />
      <ConfirmDialog
        open={!!archiving}
        onClose={() => setArchivingId(null)}
        tone="danger"
        title={t("locations.archiveTitle", { name: archiving?.name ?? "" })}
        confirmLabel={t("locations.archiveConfirm")}
        onConfirm={async () => {
          const l = archiving!;
          try {
            await archive.mutateAsync({ path: { location_id: l.id }, ifMatch: etagOf(l) });
            setArchivingId(null);
            await run(async () => undefined, { success: t("common.archivedToast", { name: l.name }) });
          } catch (err) {
            setArchiveError(err);
          }
        }}
      >
        {isApiError(archiveError, "has_dependents") ? (
          <div className="flex flex-col gap-2">
            <p className="m-0 text-block-ink">{t("locations.inUse")}</p>
            <DependentsList dependents={archiveError.dependents} />
          </div>
        ) : archiveError ? (
          <p role="alert" className="m-0 text-block-ink">
            {errorText(archiveError)}
          </p>
        ) : (
          t("locations.archiveBody")
        )}
      </ConfirmDialog>
    </SettingsPage>
  );
}

function LocationForm({ location, open, onClose, entities, defaultEntityId }: { location: Location | null; open: boolean; onClose: () => void; entities: { value: string; label: string }[]; defaultEntityId: string | undefined }) {
  const { t, tx } = useSettingsT();
  const ws = useWorkspace();
  const create = useCreateLocation();
  const update = useUpdateLocation();

  const fields: FieldSpec[] = [
    { name: "name", label: t("locations.fields.name"), type: "text", required: true, span: 2, placeholder: t("locations.placeholders.name") },
    { name: "code", label: t("locations.fields.code"), type: "text", required: true, help: t("locations.help.code"), placeholder: "BHW-1" },
    { name: "kind", label: t("locations.fields.kind"), type: "select", required: true, options: LOCATION_KINDS.map((k) => ({ value: k, label: tx(`locations.kinds.${k}`) })) },
    // The entity is fixed once a site exists (the backend does not move sites between entities).
    ...(entities.length > 1 || location
      ? [{ name: "entity_id", label: t("locations.fields.entity"), type: "select" as const, required: true, readOnly: !!location, options: entities, span: 2 as const }]
      : []),
    { name: "country", label: t("locations.fields.country"), type: "custom", required: true, render: (p) => <CountryPicker id={p.id} value={p.value} onChange={(v) => p.onChange(v)} invalid={p.invalid} /> },
    { name: "timezone", label: t("locations.fields.timezone"), type: "custom", required: !!location, render: (p) => <Combobox id={p.id} value={p.value} onChange={(v) => p.onChange(v)} options={zoneOptions(p.value)} invalid={p.invalid} /> },
    { name: "line1", label: t("company.fields.line1"), type: "text", required: true, span: 2, section: t("locations.sections.address") },
    { name: "line2", label: t("company.fields.line2"), type: "text", span: 2, section: t("locations.sections.address") },
    { name: "city", label: t("company.fields.city"), type: "text", required: true, section: t("locations.sections.address") },
    { name: "region", label: t("company.fields.region"), type: "text", section: t("locations.sections.address") },
    { name: "postal_code", label: t("company.fields.postalCode"), type: "text", section: t("locations.sections.address") },
    { name: "email", label: t("locations.fields.email"), type: "text", section: t("locations.sections.contact") },
    { name: "phone", label: t("locations.fields.phone"), type: "text", section: t("locations.sections.contact") },
    { name: "notes", label: t("locations.fields.notes"), type: "textarea", span: 2 },
  ];

  const initial: FormValues = location
    ? {
        name: location.name, code: location.code, kind: location.kind, entity_id: location.entity_id, country: location.country, timezone: location.timezone,
        line1: location.line1, line2: location.line2 ?? "", city: location.city, region: location.region ?? "", postal_code: location.postal_code ?? "",
        email: location.email ?? "", phone: location.phone ?? "", notes: location.notes ?? "",
      }
    : { kind: "warehouse", entity_id: defaultEntityId ?? "", country: ws.data?.country ?? "", timezone: ws.data?.timezone ?? "" };

  const save = async (v: FormValues) => {
    const problems = validateLocationForm({ name: str(v.name), code: str(v.code), kind: str(v.kind), line1: str(v.line1), city: str(v.city), country: str(v.country), phone: str(v.phone), email: str(v.email), ...(location ? { timezone: str(v.timezone) } : {}) });
    throwIfErrors(problems);
    const core = {
      name: str(v.name),
      code: str(v.code),
      kind: str(v.kind) as LocationKind,
      line1: str(v.line1),
      line2: str(v.line2) || null,
      city: str(v.city),
      region: str(v.region) || null,
      postal_code: str(v.postal_code) || null,
      country: str(v.country).toUpperCase(),
      email: str(v.email) || null,
      phone: str(v.phone) || null,
      notes: str(v.notes) || null,
    };
    if (location) {
      const body: LocationUpdate = { ...core, timezone: str(v.timezone) };
      await update.mutateAsync({ path: { location_id: location.id }, body, ifMatch: etagOf(location) });
    } else {
      const body: LocationCreate = { ...core, timezone: str(v.timezone) || null, entity_id: str(v.entity_id) || undefined };
      await create.mutateAsync({ body });
    }
  };

  return (
    <SectionDrawer
      open={open}
      onClose={onClose}
      title={location ? t("locations.editTitle", { name: location.name }) : t("locations.add")}
      saveLabel={location ? t("common.save") : t("locations.addConfirm")}
      fields={fields}
      width={620}
      initial={initial}
      onSave={save}
    />
  );
}
