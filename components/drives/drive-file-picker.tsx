"use client";

// DOC-02 "From drive": pick a drive, browse its folders and choose one file. The upload dialog then imports it
// with the metadata its own form collects.
import Link from "next/link";
import { useState } from "react";
import { Select } from "@/components/ui";
import { usePermission } from "@/lib/permissions";
import { savable } from "@/lib/api/drives/logic";
import { useDrives } from "@/lib/api/drives/hooks";
import type { DriveFile } from "@/lib/api/drives/types";
import { FolderBrowser } from "./folder-browser";
import { PROVIDER_NAMES, useDriveT } from "./shared";

export interface DrivePick {
  connectionId: string;
  file: DriveFile;
}

export function DriveFilePicker({ onPick, selectedFileId }: { onPick: (pick: DrivePick) => void; selectedFileId?: string | null }) {
  const t = useDriveT();
  const q = useDrives();
  const manage = usePermission("integrations:manage");
  const connections = savable(q.data?.providers ?? []);
  const [chosen, setChosen] = useState("");
  const connectionId = connections.find((c) => c.id === chosen)?.id ?? connections[0]?.id;
  if (q.isPending) return <div aria-busy="true" className="skeleton h-40 rounded-card" />;
  if (q.error) return <p role="alert" className="m-0 text-[13px] text-block-ink">{t("drives.picker.error")}</p>;
  if (!connectionId) {
    return (
      <p className="m-0 rounded-card bg-subtle px-4 py-6 text-center text-[13px] text-ink-3">
        {t("drives.picker.none")}{" "}
        {manage && (
          <Link href="/integrations" className="text-action hover:underline">
            {t("drives.save.openIntegrations")}
          </Link>
        )}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {connections.length > 1 && (
        <Select label={t("drives.save.drive")} value={connectionId} onChange={setChosen} options={connections.map((c) => ({ value: c.id, label: PROVIDER_NAMES[c.provider] }))} />
      )}
      <FolderBrowser key={connectionId} connectionId={connectionId} mode="files" selectedFileId={selectedFileId} onPickFile={(file) => onPick({ connectionId, file })} />
      <p className="m-0 text-[12.5px] text-ink-4">{t("drives.picker.hint")}</p>
    </div>
  );
}
