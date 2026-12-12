"use client";

// A government file is built only when every record has what it needs. This lists each record that doesn't, what it
// lacks, and a link to fix it; nothing was downloaded.
import Link from "next/link";
import { Button, Dialog } from "@/components/ui";
import { recordHref, type GovFileRecordType, type IncompleteRecord } from "@/lib/api/gov-files";
import { useGovT } from "./shared";

export function IncompleteInputsDialog({ records, recordType, onClose }: { records: IncompleteRecord[] | null; recordType: GovFileRecordType; onClose: () => void }) {
  const t = useGovT();
  return (
    <Dialog open={!!records} onClose={onClose} size="md" title={t("incomplete.title")} description={t("incomplete.description")} footer={<Button variant="secondary" onClick={onClose}>{t("incomplete.close")}</Button>}>
      <ul className="m-0 flex list-none flex-col divide-y divide-hairline px-5 py-2" data-testid="gov-incomplete">
        {(records ?? []).map((r) => {
          const ref = r.record_ref ?? t("incomplete.draft");
          return (
            <li key={r.record_id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-2.5">
              <div className="min-w-0 flex-1 basis-56">
                <Link href={recordHref(recordType, r.record_id)} className="mono text-[13px] font-medium text-ink hover:text-action" aria-label={t("incomplete.fix", { ref })}>
                  {ref}
                </Link>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[12.5px] text-ink-3">
                  {r.missing.length > 0 && <span className="text-ink-4">{t("incomplete.missing")}:</span>}
                  {r.missing.map((m) => (
                    <code key={m} className="mono rounded-sm bg-subtle px-1.5 py-0.5 text-[12px]">
                      {m}
                    </code>
                  ))}
                  {r.message && <span>{r.message}</span>}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </Dialog>
  );
}
