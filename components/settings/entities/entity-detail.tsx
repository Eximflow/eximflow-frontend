"use client";

// SET-18 entity detail: profile (registrations, bank accounts, locations) and the entity's own numbering series.
import Link from "next/link";
import { useMemo, useState } from "react";
import { useEntity, useEntityNumbering, usePutEntityNumbering } from "@/lib/api/entities/hooks";
import type { Entity, EntityDetail } from "@/lib/api/entities";
import { DEFAULT_SERIES, previewNext, type NumberingSeries, type NumberingSeriesWrite } from "@/lib/api/numbering";
import { etagOf } from "@/lib/api/core/etag";
import { formatAddress } from "@/lib/api/workspace";
import { formatDate } from "@/lib/format";
import { ErrorPanel } from "@/components/patterns";
import { Button, Drawer, Flag, KeyValueList, Pill, RefChip, Segmented } from "@/components/ui";
import { countryName } from "@/components/ui/display";
import { IconEdit } from "@/components/ui/icons";
import { SeriesForm } from "../numbering/numbering-screen";
// BEGIN #227 REX
import { useRegistrationTypes } from "@/lib/api/registrations/hooks";
// END #227 REX
import { DrawerBody, StatusLabel, useHas, useLabel, useSettingsT } from "../kit";
import { useEntitiesT } from "./t";

type Tab = "profile" | "numbering";

export function EntityDetailDrawer({ entity, onClose, onEdit }: { entity: Entity | null; onClose: () => void; onEdit: (e: Entity) => void }) {
  const { t } = useEntitiesT();
  const [tab, setTab] = useState<Tab>("profile");
  return (
    <Drawer open={!!entity} onClose={onClose} title={entity ? t("detail.title", { code: entity.code }) : ""} description={entity?.legal_name} size="md">
      {entity && (
        <DrawerBody>
          <div className="flex flex-col gap-4">
            <Segmented label={t("detail.tabs.label")} value={tab} onChange={setTab} items={[{ key: "profile", label: t("detail.tabs.profile") }, { key: "numbering", label: t("detail.tabs.numbering") }]} className="self-start" />
            {tab === "profile" ? <Profile id={entity.id} onEdit={onEdit} /> : <Numbering entity={entity} />}
          </div>
        </DrawerBody>
      )}
    </Drawer>
  );
}

function Profile({ id, onEdit }: { id: string; onEdit: (e: Entity) => void }) {
  const { t, tx } = useEntitiesT();
  const { tx: settings } = useSettingsT();
  const has = useHas();
  const q = useEntity(id);
  if (q.error) return <ErrorPanel error={q.error} onRetry={() => void q.refetch()} compact />;
  if (q.isPending) return <div className="skeleton h-[260px] rounded-card" aria-busy="true" />;
  const e = q.data;
  const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        {e.is_default && <Pill tone="ok">{t("badge.default")}</Pill>}
        {e.archived_at && <Pill tone="neutral">{t("badge.archived", { date: formatDate(e.archived_at) })}</Pill>}
        {has("settings:manage") && !e.archived_at && (
          <Button size="sm" variant="secondary" icon={<IconEdit size={13} />} onClick={() => onEdit(e)} className="ms-auto">
            {t("detail.edit")}
          </Button>
        )}
      </div>
      <KeyValueList
        items={[
          { key: "legal", label: t("form.legalName"), value: e.legal_name, wide: true },
          { key: "trade", label: t("form.tradeName"), value: e.trade_name },
          { key: "country", label: t("form.country"), value: <span className="inline-flex items-center gap-1.5"><Flag country={e.country} size={14} />{countryName(e.country)}</span> },
          { key: "currency", label: t("form.baseCurrency"), value: e.base_currency, mono: true },
          { key: "fy", label: t("form.fyStart"), value: settings(`company.months.${months[e.fiscal_year_start_month - 1]}`) },
          { key: "tz", label: t("form.timezone"), value: e.timezone },
          { key: "address", label: t("detail.address"), value: formatAddress(e.registered_address), wide: true },
          { key: "notes", label: t("form.notes"), value: e.notes, wide: true },
        ]}
      />
      <section aria-labelledby={`${id}-regs`} className="flex flex-col gap-2">
        <h3 id={`${id}-regs`} className="m-0 text-[13px] font-semibold text-ink">
          {t("detail.registrations")}
        </h3>
        {e.registrations?.length ? (
          <ul className="m-0 flex list-none flex-col divide-y divide-hairline rounded-card border border-hairline p-0">
            {e.registrations.map((r) => (
              <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 px-3 py-2 text-[13px]">
                <span className="text-ink-2">{r.type_name}</span>
                <span className="flex items-center gap-2">
                  <span className="mono text-ink">{r.number}</span>
                  <StatusLabel tone={r.status === "active" ? "ok" : r.status === "expired" ? "block" : "warn"}>{tx(`detail.status.${r.status}`)}</StatusLabel>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 text-[13px] text-ink-4">{t("detail.noRegistrations")}</p>
        )}
        <Link href="/settings/registrations" className="self-start text-[12.5px] text-action hover:underline">
          {t("detail.manageRegistrations")}
        </Link>
        {/* BEGIN #227 REX */}
        <AddRexLink entity={e} />
        {/* END #227 REX */}
      </section>
      <section aria-label={t("detail.linked")} className="grid grid-cols-2 gap-3">
        <Link href="/settings/bank-accounts" className="flex flex-col gap-0.5 rounded-card border border-hairline px-3 py-2.5 hover:bg-subtle">
          <span className="mono text-[18px] font-semibold text-ink">{e.bank_account_count}</span>
          <span className="text-[12.5px] text-ink-3">{t("detail.bankAccounts", { count: e.bank_account_count })}</span>
        </Link>
        <Link href="/settings/locations" className="flex flex-col gap-0.5 rounded-card border border-hairline px-3 py-2.5 hover:bg-subtle">
          <span className="mono text-[18px] font-semibold text-ink">{e.location_count}</span>
          <span className="text-[12.5px] text-ink-3">{t("detail.locations", { count: e.location_count })}</span>
        </Link>
      </section>
    </div>
  );
}

// BEGIN #227 REX
/** Offered when the entity's country pack lists a REX type and the entity has no live one (valid today, not archived). */
function AddRexLink({ entity: e }: { entity: EntityDetail }) {
  const { t } = useSettingsT();
  const has = useHas();
  const types = useRegistrationTypes(e.country);
  const live = (e.registrations ?? []).some((r) => r.type_code === "REX" && !r.archived_at && (r.status === "active" || r.status === "expiring"));
  if (!has("settings:manage") || e.archived_at || live || !types.data?.types.some((x) => x.code === "REX")) return null;
  return (
    <Link href={`/settings/registrations?new=REX&entity=${encodeURIComponent(e.id)}`} className="self-start text-[12.5px] font-medium text-action hover:underline touch:min-h-11">
      {t("registrations.addRex")}
    </Link>
  );
}
// END #227 REX

function Numbering({ entity }: { entity: Entity }) {
  const { t } = useEntitiesT();
  const { tx } = useSettingsT();
  const label = useLabel();
  const has = useHas();
  const canEdit = has("settings:manage") && !entity.archived_at;
  const q = useEntityNumbering(entity.id);
  const save = usePutEntityNumbering();
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const today = useMemo(() => new Date(), []);
  // The API lists only the series an entity has of its own; every other key follows the workspace series until set up.
  const rows = useMemo(() => {
    const own = new Map((q.data ?? []).map((s) => [s.key, s]));
    return Object.keys(DEFAULT_SERIES).map((key) => ({ key, own: own.get(key) ?? null }));
  }, [q.data]);
  const name = (key: string) => label("numbering.series", key, DEFAULT_SERIES[key]?.label ?? key);
  const editingRow = rows.find((r) => r.key === editingKey);
  // A series the entity doesn't have yet starts from the default pattern; version 0 means "create" (no If-Match).
  const editing: NumberingSeries | undefined = editingRow && (editingRow.own ?? { key: editingRow.key, template: DEFAULT_SERIES[editingRow.key].template, reset: DEFAULT_SERIES[editingRow.key].reset, next_value: 1, period_label: null, version: 0 });
  if (q.error) return <ErrorPanel error={q.error} onRetry={() => void q.refetch()} compact />;
  if (q.isPending) return <div className="skeleton h-[160px] rounded-card" aria-busy="true" />;
  if (editing) {
    return (
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="m-0 text-[14px] font-semibold text-ink">{t("numbering.editTitle", { name: name(editing.key) })}</h3>
        </div>
        <SeriesForm
          key={editing.key}
          series={editing}
          fyMonth={entity.fiscal_year_start_month}
          onDone={() => setEditingKey(null)}
          submit={(body: NumberingSeriesWrite) => save.mutateAsync({ path: { entity_id: entity.id, key: editing.key }, body, ifMatch: editing.version > 0 ? etagOf(editing) : undefined })}
        />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-[13px] text-ink-3">{t("numbering.intro", { code: entity.code })}</p>
      <ul aria-label={t("numbering.list")} className="m-0 flex list-none flex-col divide-y divide-hairline rounded-card border border-hairline p-0">
        {rows.map(({ key, own: s }) => (
          <li key={key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-3 py-2.5">
            <div className="min-w-0">
              <div className="text-[13.5px] font-medium text-ink">{name(key)}</div>
              {s ? (
                <>
                  <div className="mono text-[12.5px] text-ink-3">{s.template}</div>
                  <div className="text-[12px] text-ink-4">{tx(`numbering.reset.${s.reset}`)}</div>
                </>
              ) : (
                <div className="text-[12.5px] text-ink-4">{t("numbering.workspaceSeries")}</div>
              )}
            </div>
            <div className="flex items-center gap-2">
              {s && <RefChip value={previewNext(s, today, entity.fiscal_year_start_month)} size="sm" />}
              {canEdit && (
                <Button size="sm" variant="secondary" aria-label={s ? t("numbering.editSeries", { name: name(key) }) : t("numbering.setUpSeries", { name: name(key) })} onClick={() => setEditingKey(key)}>
                  {s ? t("numbering.edit") : t("numbering.setUp")}
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
