"use client";

// SET-05 site detail: the address and contact of one site, plus its registrations (read-only; edited on the registrations screen).
import Link from "next/link";
import { useLocation } from "@/lib/api/locations/hooks";
import { locationAddress, type Location } from "@/lib/api/locations";
import { formatDate } from "@/lib/format";
import { ErrorPanel } from "@/components/patterns";
import { Button, Drawer, Flag, KeyValueList, Pill } from "@/components/ui";
import { countryName } from "@/components/ui/display";
import { IconEdit } from "@/components/ui/icons";
import { DrawerBody, StatusLabel, useSettingsT } from "../kit";

export function LocationDetailDrawer({ location, entityName, onClose, onEdit }: { location: Location | null; entityName: string; onClose: () => void; onEdit?: (l: Location) => void }) {
  const { t } = useSettingsT();
  return (
    <Drawer open={!!location} onClose={onClose} title={location ? t("locations.detail.title", { name: location.name }) : ""} description={location?.code} size="md">
      {location && (
        <DrawerBody>
          <Body id={location.id} entityName={entityName} onEdit={onEdit} />
        </DrawerBody>
      )}
    </Drawer>
  );
}

function Body({ id, entityName, onEdit }: { id: string; entityName: string; onEdit?: (l: Location) => void }) {
  const { t, tx } = useSettingsT();
  const q = useLocation(id);
  if (q.error) return <ErrorPanel error={q.error} onRetry={() => void q.refetch()} compact />;
  if (q.isPending) return <div className="skeleton h-[260px] rounded-card" aria-busy="true" />;
  const l = q.data;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <Pill tone="neutral">{tx(`locations.kinds.${l.kind}`)}</Pill>
        {l.archived_at && <Pill tone="neutral">{t("locations.archivedBadge")}</Pill>}
        {onEdit && !l.archived_at && (
          <Button size="sm" variant="secondary" icon={<IconEdit size={13} />} onClick={() => onEdit(l)} className="ms-auto">
            {t("locations.detail.edit")}
          </Button>
        )}
      </div>
      <KeyValueList
        items={[
          { key: "entity", label: t("locations.fields.entity"), value: entityName || null },
          { key: "country", label: t("locations.fields.country"), value: <span className="inline-flex items-center gap-1.5"><Flag country={l.country} size={14} />{countryName(l.country)}</span> },
          { key: "address", label: t("locations.sections.address"), value: locationAddress(l), wide: true },
          { key: "tz", label: t("locations.fields.timezone"), value: l.timezone },
          { key: "email", label: t("locations.fields.email"), value: l.email },
          { key: "phone", label: t("locations.fields.phone"), value: l.phone },
          { key: "notes", label: t("locations.fields.notes"), value: l.notes, wide: true },
        ]}
      />
      <section aria-labelledby={`${id}-regs`} className="flex flex-col gap-2">
        <h3 id={`${id}-regs`} className="m-0 text-[13px] font-semibold text-ink">
          {t("locations.detail.registrations")}
        </h3>
        {l.registrations?.length ? (
          <ul className="m-0 flex list-none flex-col divide-y divide-hairline rounded-card border border-hairline p-0">
            {l.registrations.map((r) => (
              <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 px-3 py-2 text-[13px]">
                <span className="text-ink-2">{r.type_name || r.type_code}</span>
                <span className="flex items-center gap-2">
                  <span className="mono text-ink">{r.number}</span>
                  {r.valid_to && <span className="text-[12px] text-ink-4">{t("locations.detail.validTo", { date: formatDate(r.valid_to) })}</span>}
                  <StatusLabel tone={r.status === "active" ? "ok" : r.status === "expired" ? "block" : "warn"}>{tx(`locations.detail.status.${r.status}`)}</StatusLabel>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 text-[13px] text-ink-4">{t("locations.detail.noRegistrations")}</p>
        )}
        <Link href="/settings/registrations" className="self-start text-[12.5px] text-action hover:underline">
          {t("locations.detail.manageRegistrations")}
        </Link>
      </section>
    </div>
  );
}
