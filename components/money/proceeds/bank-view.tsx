"use client";

// #488 The bank's view of one shipping bill: the "Bank view" cell, the "Differs from our records" pill and the drawer section.
// Pack-neutral wording: the bank's export tracking is named by the country pack only where the pack gives a label.
import { NotStated } from "@/components/patterns";
import { Button, Pill } from "@/components/ui";
import type { ExportProceedsRow } from "@/lib/api/proceeds/api";
import { formatDate } from "@/lib/format";
import { useProceedsT } from "../shared";

type BankRow = Pick<ExportProceedsRow, "bank_confirmation" | "differs_from_records" | "open">;

/** "Bank shows open, checked 5 Dec 2026", or "Not checked with the bank". Every string is plain text. */
export function BankViewText({ row }: { row: Pick<BankRow, "bank_confirmation"> }) {
  const t = useProceedsT();
  const c = row.bank_confirmation;
  if (!c) return <span className="text-[12.5px] text-ink-4">{t("countdown.bankView.notChecked")}</span>;
  const date = formatDate(c.confirmed_on, { day: "numeric", month: "short", year: "numeric" });
  return <span className="text-[12.5px]">{t(c.bank_status === "open" ? "countdown.bankView.shownOpen" : "countdown.bankView.shownClosed", { date })}</span>;
}

export function DiffersPill({ row }: { row: Pick<BankRow, "differs_from_records"> }) {
  const t = useProceedsT();
  return row.differs_from_records ? <Pill tone="warn">{t("countdown.bankView.differs")}</Pill> : null;
}

/** The row's cell: the bank's answer, the pill when it differs, and the sentence for a bill we show closed. */
export function BankViewCell({ row }: { row: BankRow }) {
  const t = useProceedsT();
  return (
    <span className="flex min-w-0 flex-col items-start gap-1 leading-tight" data-bank-view={row.bank_confirmation?.bank_status ?? "none"}>
      <BankViewText row={row} />
      <DiffersPill row={row} />
      {row.differs_from_records && !row.open && <span className="text-[11.5px] text-ink-4">{t("countdown.bankView.closedButBankOpen")}</span>}
    </span>
  );
}

/** The drawer section: the same facts, the note, and the action that opens the record dialog (absent without `finance:write`). */
export function BankViewSection({ row, canWrite, onRecord }: { row: BankRow; canWrite: boolean; onRecord: () => void }) {
  const t = useProceedsT();
  const c = row.bank_confirmation;
  return (
    <section aria-label={t("countdown.bankView.title")} className="flex flex-col gap-2">
      <h3 className="m-0 text-[13px] font-semibold">{t("countdown.bankView.title")}</h3>
      <div className="flex flex-wrap items-center gap-2">
        <BankViewText row={row} />
        <DiffersPill row={row} />
      </div>
      {row.differs_from_records && !row.open && <p className="m-0 text-[12.5px] text-ink-3">{t("countdown.bankView.closedButBankOpen")}</p>}
      {c?.note && <p className="m-0 whitespace-pre-wrap break-words text-[12.5px] text-ink-3">{c.note}</p>}
      {!c && !canWrite && <NotStated />}
      {canWrite && (
        <div>
          <Button variant="secondary" onClick={onRecord}>
            {t("countdown.bankView.record")}
          </Button>
        </div>
      )}
    </section>
  );
}
