"use client";

// Everything a screen needs to offer government files for one record type: the kinds the workspace's packs give,
// a download that handles the "records incomplete" answer, and the import dialog. The menu on a record and the bulk
// action on a list both build on this, so they behave the same.
import { useState, type ReactNode } from "react";
import { useToast } from "@/components/ui";
import { useErrorText } from "@/lib/i18n/errors";
import { exportKinds, incompleteRecords, responseKinds, startDownload, useGenerateGovFile, useGovFileKinds, type GovFileKind, type GovFileRecordType, type IncompleteRecord } from "@/lib/api/gov-files";
import { IncompleteInputsDialog } from "./incomplete-dialog";
import { ImportDialog } from "./import-dialog";
import { useGovT } from "./shared";

export function useGovFiles(recordType: GovFileRecordType, opts: { enabled?: boolean } = {}) {
  const t = useGovT();
  const toast = useToast();
  const errorText = useErrorText();
  const kinds = useGovFileKinds(recordType, opts);
  const generate = useGenerateGovFile();
  const [incomplete, setIncomplete] = useState<IncompleteRecord[] | null>(null);
  const [importing, setImporting] = useState<GovFileKind | null>(null);
  const all = kinds.data ?? [];

  /** Prepare the file for these records and save it; a 422 opens the list of what's missing instead. */
  async function download(kind: GovFileKind, recordIds: string[]): Promise<boolean> {
    try {
      const run = await generate.mutateAsync({ kindCode: kind.code, recordIds });
      if (!startDownload(run.download_url, `${kind.code.toLowerCase()}.${kind.format}`)) throw new Error(errorText(null));
      toast(t("download.ready", { name: kind.name, count: run.row_count }), { tone: "ok" });
      return true;
    } catch (e) {
      const records = incompleteRecords(e);
      if (records) setIncomplete(records);
      else toast(errorText(e), { tone: "block" });
      return false;
    }
  }

  const dialogs: ReactNode = (
    <>
      <IncompleteInputsDialog records={incomplete} recordType={recordType} onClose={() => setIncomplete(null)} />
      <ImportDialog kind={importing} onClose={() => setImporting(null)} />
    </>
  );
  return { loading: kinds.isLoading, exports: exportKinds(all), responses: responseKinds(all), download, openImport: setImporting, busy: generate.isPending, dialogs };
}
