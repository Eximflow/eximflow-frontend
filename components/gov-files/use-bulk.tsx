"use client";

// The list-page side: one bulk action per file the packs define for the record type, up to 100 selected records.
// More than that disables the action with a hint (the contract's limit), so nothing is sent.
import type { ReactNode } from "react";
import type { BulkAction } from "@/components/patterns";
import { GOV_FILE_MAX_RECORDS, type GovFileRecordType } from "@/lib/api/gov-files";
import { useGovFiles } from "./use-gov-files";
import { useGovT } from "./shared";

export function useGovFilesBulk<Row extends { id: string }>(recordType: GovFileRecordType, canWrite: boolean): { actions: BulkAction<Row>[]; dialogs: ReactNode } {
  const t = useGovT();
  const gov = useGovFiles(recordType, { enabled: canWrite });
  const actions: BulkAction<Row>[] = canWrite
    ? gov.exports.map((k) => ({
        id: `gov-${k.code}`,
        label: t("bulk.download", { name: k.name }),
        disabledReason: (rows) => (rows.length > GOV_FILE_MAX_RECORDS ? t("bulk.limit", { max: GOV_FILE_MAX_RECORDS }) : null),
        run: async (rows, clear) => {
          if (rows.length > GOV_FILE_MAX_RECORDS) return;
          if (await gov.download(k, rows.map((r) => r.id))) clear();
        },
      }))
    : [];
  return { actions, dialogs: gov.dialogs };
}
