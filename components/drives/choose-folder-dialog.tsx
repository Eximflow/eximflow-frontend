"use client";

// SET-13 "Choose folder": browse the drive and pick the folder shipment folders are created under.
import { useState } from "react";
import { Button, Dialog } from "@/components/ui";
import { useRun } from "@/components/settings/kit";
import { useSetDriveRoot } from "@/lib/api/drives/hooks";
import type { Crumb } from "@/lib/api/drives/logic";
import type { DriveConnection } from "@/lib/api/drives/types";
import { FolderBrowser } from "./folder-browser";
import { useDriveT } from "./shared";

export function ChooseFolderDialog({ open, onClose, connection, name }: { open: boolean; onClose: () => void; connection: DriveConnection; name: string }) {
  const t = useDriveT();
  const run = useRun();
  const setRoot = useSetDriveRoot();
  const [folder, setFolder] = useState<Crumb | null>(null);
  const picked = folder?.id ? folder : null;
  const save = async () => {
    if (!picked?.id) return;
    const r = await run(() => setRoot.mutateAsync({ connection, folder: { root_folder_id: picked.id!, root_folder_name: picked.name } }), { success: t("drives.folderSet", { folder: picked.name }) });
    if (r) onClose();
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="md"
      dismissible={!setRoot.isPending}
      title={t("drives.folderDialog.title", { name })}
      description={t("drives.folderDialog.description")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={setRoot.isPending}>
            {t("drives.cancel")}
          </Button>
          <Button variant="primary" onClick={save} loading={setRoot.isPending} disabled={!picked}>
            {picked ? t("drives.folderDialog.use", { folder: picked.name }) : t("drives.folderDialog.useNone")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 px-5 py-4">
        {connection.root_folder_id && <p className="m-0 text-[12.5px] text-ink-4">{t("drives.folder", { folder: connection.root_folder_name ?? connection.root_folder_id })}</p>}
        <FolderBrowser connectionId={connection.id} mode="folders" onFolder={setFolder} />
      </div>
    </Dialog>
  );
}
