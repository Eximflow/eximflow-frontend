"use client";

// "Government files" on one record (an invoice, a shipment): one "Download <kind>" per file the workspace's packs
// define, and "Upload <kind>" for the portal's responses. Nothing shows when the packs have no kinds for this record
// type, and the copy only ever says EximFlow prepares and reads files: the person files on the portal.
import { Button, DropdownMenu, type MenuEntry } from "@/components/ui";
import { IconChevronDown } from "@/components/ui/icons";
import { isUnverified, useGovFileKinds, type GovFileKind, type GovFileRecordType } from "@/lib/api/gov-files";
import { useGovFiles } from "./use-gov-files";
import { useGovT } from "./shared";

export interface GovFileRecord {
  id: string;
}

function Entry({ title, kind, note }: { title: string; kind: GovFileKind; note: string }) {
  return (
    <span className="flex flex-col" data-kind={kind.code}>
      <span>{title}</span>
      {isUnverified(kind) && <span className="text-[11.5px] text-warn-ink">{note}</span>}
    </span>
  );
}

export function GovFilesMenu({ recordType, records, canWrite, size = "sm" }: { recordType: GovFileRecordType; records: GovFileRecord[]; canWrite: boolean; size?: "sm" | "md" }) {
  const t = useGovT();
  const gov = useGovFiles(recordType, { enabled: canWrite });
  if (!canWrite || (gov.exports.length === 0 && gov.responses.length === 0)) return null;
  const ids = records.map((r) => r.id);
  const note = t("menu.unverified");
  const items: MenuEntry[] = [
    ...gov.exports.map((k) => ({ key: k.code, label: <Entry title={t("menu.download", { name: k.name })} kind={k} note={note} />, disabled: gov.busy || ids.length === 0, onSelect: () => void gov.download(k, ids) })),
    ...(gov.exports.length && gov.responses.length ? [{ kind: "separator" as const, key: "sep" }] : []),
    ...gov.responses.map((k) => ({ key: k.code, label: <Entry title={t("menu.upload", { name: k.name })} kind={k} note={note} />, onSelect: () => gov.openImport(k) })),
  ];
  return (
    <>
      <DropdownMenu label={t("menu.label")} items={items} trigger={<Button size={size} variant="secondary" iconEnd={<IconChevronDown size={12} />} loading={gov.busy}>{t("menu.label")}</Button>} />
      {gov.dialogs}
    </>
  );
}

/** A rail section for a record page; absent when the packs offer nothing. */
export function GovFilesPanel({ recordType, records, canWrite }: { recordType: GovFileRecordType; records: GovFileRecord[]; canWrite: boolean }) {
  const t = useGovT();
  const kinds = useGovFileKinds(recordType, { enabled: canWrite });
  if (!canWrite || !kinds.data?.length) return null;
  return (
    <section className="flex flex-col gap-2 border-b border-line-soft px-4 py-4" data-testid="gov-files-panel">
      <h2 className="m-0 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-ink-4">{t("menu.label")}</h2>
      <p className="m-0 text-[12.5px] text-ink-3">{t("menu.help")}</p>
      <div>
        <GovFilesMenu recordType={recordType} records={records} canWrite={canWrite} />
      </div>
    </section>
  );
}
