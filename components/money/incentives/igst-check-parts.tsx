"use client";

// INC-04 parts: the upload card and the field-difference panel of a row.
import Link from "next/link";
import { useState } from "react";
import { Button, Card, Skeleton } from "@/components/ui";
import { FileDrop } from "@/components/ui/file-drop";
import { isApiError } from "@/lib/api/core/errors";
import type { TaxReturnCheck, TaxReturnCheckRow, TaxReturnFieldDiff, TaxReturnUpload } from "@/lib/api/tax-returns/api";
import { useTaxReturnUploads, useUploadTaxReturn } from "@/lib/api/tax-returns/hooks";
import { AMOUNT_FIELDS, DATE_FIELDS, diffFieldKey, monthText, rowDeclarationNumber, STATUS_TONE, uploadErrorKey } from "@/lib/api/tax-returns/logic";
import { formatDate } from "@/lib/format";
import { StatusPill, TableMoney, useProceedsT } from "../shared";

const WHEN = { day: "numeric", month: "short", year: "numeric" } as const;

/** What the last upload said; shown only while the month it names is the month on screen. */
type Notice = { period: string; kind: "uploaded"; version: number } | { period: string; kind: "current" } | { period: string; kind: "currentOtherMonth" } | { period: string; kind: "otherMonth" };

/** The month's current GSTR-1 per GSTIN (or its absence), the drop zone, and the earlier versions. */
export function UploadCard({ period, monthLabel, check, loading, canWrite, onOtherMonth }: { period: string; monthLabel: string; check: TaxReturnCheck | undefined; loading: boolean; canWrite: boolean; onOtherMonth: (period: string) => void }) {
  const t = useProceedsT();
  const [file, setFile] = useState<File | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const upload = useUploadTaxReturn();
  const earlier = useTaxReturnUploads(period, true);
  // One current upload per GSTIN; `upload` alone is only the newest of them.
  const currents = check ? (check.uploads.length > 0 ? check.uploads : check.upload ? [check.upload] : []) : [];
  const older = (earlier.data?.items ?? []).filter((u) => !!u.superseded_at).sort((a, b) => a.tax_id.localeCompare(b.tax_id) || b.version - a.version);

  const send = () => {
    if (!file) return;
    setNotice(null);
    upload.mutate(file, {
      onSuccess: (res) => {
        setFile(null);
        const there = res.upload.period;
        // The backend takes the month from the file, so show that month whatever the answer was.
        if (there !== period) {
          setNotice({ period: there, kind: res.alreadyCurrent ? "currentOtherMonth" : "otherMonth" });
          onOtherMonth(there);
        } else setNotice(res.alreadyCurrent ? { period, kind: "current" } : { period, kind: "uploaded", version: res.upload.version });
      },
    });
  };

  const err = upload.error;
  const mapped = err ? uploadErrorKey(err) : null;
  const errorText = err ? (mapped ? t(`igstCheck.error.${mapped.key}`, { reason: mapped.params.reason, taxId: mapped.params.taxId || "—" }) : isApiError(err) && err.problem.detail ? err.problem.detail : t("igstCheck.error.generic")) : null;
  const shown = notice && notice.period === period ? notice : null;
  const noticeMonth = shown ? monthText(shown.period) : "";

  return (
    <Card className="flex flex-col gap-4 p-4" aria-labelledby="igst-upload-title">
      <div className="flex flex-col gap-1">
        <h2 id="igst-upload-title" className="m-0 text-[14px] font-semibold">
          {t("igstCheck.uploadTitle", { month: monthLabel })}
        </h2>
        {loading && !check ? (
          <Skeleton className="h-4 w-64" />
        ) : currents.length > 0 ? (
          <div className="flex flex-col gap-2">
            {currents.map((u) => (
              <CurrentUpload key={u.id} upload={u} />
            ))}
          </div>
        ) : (
          <>
            <p className="m-0 text-[13.5px] font-medium">{t("igstCheck.noUpload", { month: monthLabel })}</p>
            <p className="m-0 text-[12.5px] text-ink-4">{t("igstCheck.noUploadHint")}</p>
          </>
        )}
      </div>
      {canWrite && (
        <div className="flex flex-col gap-2">
          <FileDrop
            compact
            multiple={false}
            accept=".json,application/json"
            disabled={upload.isPending}
            hint={t("igstCheck.dropHint")}
            onFiles={(files) => {
              upload.reset();
              setNotice(null);
              setFile(files[0] ?? null);
            }}
            onReject={() => {
              // A refused drop must not leave the earlier pick ready to send.
              upload.reset();
              setFile(null);
            }}
          />
          {file && (
            <p className="m-0 text-[12.5px] text-ink-3">
              <span className="font-medium">{t("igstCheck.chosen", { name: file.name })}</span>
              {currents.length === 1 && <span className="ml-1.5 text-ink-4">{t("igstCheck.replaces", { version: currents[0]!.version })}</span>}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" onClick={send} disabled={!file} loading={upload.isPending}>
              {t("igstCheck.uploadButton")}
            </Button>
            {upload.isPending && (
              <span role="status" className="text-[12.5px] text-ink-4">
                {t("igstCheck.uploading")}
              </span>
            )}
          </div>
          {errorText && (
            <div role="alert" className="flex flex-col gap-1 text-[12.5px] text-block-ink">
              <p className="m-0">{errorText}</p>
              {mapped?.key === "taxIdUnknown" && (
                <Link className="hit-y w-fit text-action hover:underline" href="/settings/registrations">
                  {t("igstCheck.openRegistrations")}
                </Link>
              )}
            </div>
          )}
          {shown && !errorText && (
            <p role="status" className="m-0 text-[12.5px] text-ok-ink">
              {shown.kind === "uploaded"
                ? t("igstCheck.uploaded", { version: shown.version })
                : shown.kind === "current"
                  ? t("igstCheck.alreadyCurrent")
                  : shown.kind === "currentOtherMonth"
                    ? t("igstCheck.alreadyCurrentMonth", { month: noticeMonth })
                    : t("igstCheck.otherMonth", { month: noticeMonth })}
            </p>
          )}
        </div>
      )}
      {older.length > 0 && (
        <details className="text-[12.5px]">
          <summary className="hit-y cursor-pointer font-medium text-ink-3">{t("igstCheck.earlierVersions", { count: older.length })}</summary>
          <ul className="m-0 mt-2 flex list-none flex-col gap-1 p-0 text-ink-3">
            {older.map((u) => (
              <li key={u.id}>{t("igstCheck.earlierItem", { version: u.version, gstin: u.tax_id, filename: u.filename, when: formatDate(u.created_at, WHEN) })}</li>
            ))}
          </ul>
        </details>
      )}
    </Card>
  );
}

function CurrentUpload({ upload }: { upload: TaxReturnUpload }) {
  const t = useProceedsT();
  return (
    <div className="flex flex-col gap-0.5 text-[13px]">
      <span className="mono text-[12.5px] font-medium">{upload.filename}</span>
      <span className="text-ink-4">
        {t("igstCheck.gstin", { gstin: upload.tax_id })} · {t("igstCheck.version", { version: upload.version })} · {t("igstCheck.lineCount", { count: upload.line_count })} · {t("igstCheck.uploadedAt", { when: formatDate(upload.created_at, WHEN) })}
      </span>
    </div>
  );
}

function DiffValue({ diff, side }: { diff: TaxReturnFieldDiff; side: "return_value" | "our_value" }) {
  const t = useProceedsT();
  const v = diff[side];
  if (v === null || v === undefined || v === "") return <span className="text-ink-5">—</span>;
  if (AMOUNT_FIELDS.includes(diff.field)) return <TableMoney amount={v} currency="INR" />;
  if (DATE_FIELDS.includes(diff.field) && /^\d{4}-\d{2}-\d{2}$/.test(v)) return <span className="tabular-nums">{formatDate(v, WHEN, "UTC")}</span>;
  if (diff.field === "tax_paid") return <span>{/^(true|yes|1)$/i.test(v) ? t("igstCheck.yes") : t("igstCheck.no")}</span>;
  return <span className="mono break-all text-[12.5px]">{v}</span>;
}

/** Each field that differs: GSTR-1 value, ours, the refund error customs is likely to raise, and the fix. Stacks on a phone. */
export function DiffTable({ diffs }: { diffs: TaxReturnFieldDiff[] }) {
  const t = useProceedsT();
  const cell = "px-3 py-2 align-top max-md:flex max-md:flex-col max-md:gap-0.5 max-md:px-0 max-md:py-1 max-md:before:text-[11.5px] max-md:before:font-medium max-md:before:text-ink-4 max-md:before:content-[attr(data-label)]";
  return (
    <table role="table" className="w-full border-collapse text-left text-[13px] max-md:block">
      <thead role="rowgroup" className="max-md:sr-only">
        <tr role="row" className="border-b border-line text-[12px] text-ink-4">
          {(["field", "returnValue", "ourValue", "refundError", "fix"] as const).map((k) => (
            <th key={k} role="columnheader" scope="col" className="px-3 py-2 font-medium">
              {t(`igstCheck.diff.${k}`)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody role="rowgroup" className="max-md:block">
        {diffs.map((d, i) => (
          <tr key={`${d.field}-${i}`} role="row" className="border-b border-line-soft max-md:mb-3 max-md:block max-md:rounded-card max-md:border max-md:border-line max-md:p-3">
            <th role="rowheader" scope="row" data-label={t("igstCheck.diff.field")} className={`${cell} font-medium max-md:text-[13.5px]`}>
              {t(`igstCheck.field.${diffFieldKey(d.field)}`)}
            </th>
            <td role="cell" data-label={t("igstCheck.diff.returnValue")} className={cell}>
              <DiffValue diff={d} side="return_value" />
            </td>
            <td role="cell" data-label={t("igstCheck.diff.ourValue")} className={cell}>
              <DiffValue diff={d} side="our_value" />
            </td>
            <td role="cell" data-label={t("igstCheck.diff.refundError")} className={cell}>
              {d.refund_error ? <span className="mono text-[12.5px] font-medium text-block-ink">{d.refund_error}</span> : <span className="text-ink-5">—</span>}
            </td>
            <td role="cell" data-label={t("igstCheck.diff.fix")} className={`${cell} text-ink-3`}>
              {d.fix}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The body of a row's panel: its status, the differences, and the links to the shipment and the claim. */
export function RowDetail({ row }: { row: TaxReturnCheckRow }) {
  const t = useProceedsT();
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <StatusPill tone={STATUS_TONE[row.status]}>{t(`igstCheck.status.${row.status}`)}</StatusPill>
        {rowDeclarationNumber(row) && <span className="mono text-[12.5px] text-ink-3">{rowDeclarationNumber(row)}</span>}
        {row.gstin && <span className="text-[12.5px] text-ink-3">{t("igstCheck.gstin", { gstin: row.gstin })}</span>}
      </div>
      {row.diffs.length > 0 ? (
        <DiffTable diffs={row.diffs} />
      ) : (
        <p className="m-0 text-[13px] text-ink-3">{t(`igstCheck.noDiffs.${row.status}`)}</p>
      )}
      {(row.shipment_id || row.claim_id) && (
        <div className="flex flex-wrap gap-4 text-[13px]">
          {row.shipment_id && (
            <Link className="hit-y text-action hover:underline" href={`/shipments/${row.shipment_id}`}>
              {t("igstCheck.openShipment")}
            </Link>
          )}
          {row.claim_id && (
            <Link className="hit-y text-action hover:underline" href={`/payments/incentives?id=${row.claim_id}`}>
              {t("igstCheck.openClaim")}
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
