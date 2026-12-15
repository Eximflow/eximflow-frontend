"use client";

import { useMemo } from "react";
import { AiMark } from "@/components/ai";
import type { ListState } from "@/components/patterns";
import { Board, type BoardColumn } from "@/components/views/board";
import { SALES_ROUTES, statusTone, type QuotationBoard, type QuotationRow } from "@/lib/api/sales";
import { useStageMoves } from "../stage-moves";
import { Amount, CurrencyTotals, ValidityText, useSalesT, useSalesTx } from "../shared";

const BOARD = ["draft", "sent", "accepted", "rejected", "expired"] as const;

const refOf = (r: Pick<QuotationRow, "ref" | "revision">) => (r.revision > 1 ? `${r.ref} r${r.revision}` : r.ref);

export default function QuotationBoardView({ data, list }: { data?: QuotationBoard; list: ListState<QuotationRow> }) {
  const t = useSalesT();
  const tx = useSalesTx();
  const moves = useStageMoves();
  const boardColumns = useMemo<BoardColumn<QuotationRow>[]>(
    () =>
      BOARD.map((s) => {
        const g = data?.groups.find((x) => x.key === s);
        const items = list.apply(g?.items ?? [], { search: (r) => `${r.ref} ${r.customer_name ?? ""}` });
        return {
          key: s,
          label: tx(`status.${s}`),
          items,
          glyph: <span aria-hidden="true" className={statusTone(s) === "ok" ? "size-2 rounded-full bg-ok" : statusTone(s) === "warn" ? "size-2 rounded-full bg-warn" : statusTone(s) === "block" ? "size-2 rounded-full bg-block" : "size-2 rounded-full bg-action"} />,
          meta: g?.totals.length ? <CurrencyTotals totals={g.totals} className="text-[11.5px]" max={2} /> : undefined,
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nonce resets cancelled drops
    [data, list, tx, moves.nonce],
  );

  return (
    <>
      <Board
        label={t("titles.quotations")}
        columns={boardColumns}
        getId={(r) => r.id}
        getLabel={(r) => `${refOf(r)} · ${r.customer_name ?? ""}`}
        href={(r) => SALES_ROUTES.quotation(r.id)}
        move={moves.canMove ? { check: (r, f, to) => moves.check({ kind: "quotation", id: r.id, ref: refOf(r), version: r.version }, f, to), onMove: (r, f, to) => moves.onMove({ kind: "quotation", id: r.id, ref: refOf(r), version: r.version }, f, to) } : undefined}
        lockedReason={moves.canMove ? undefined : t("common.readOnlyRole")}
        emptyText={t("pipeline.emptyColumn")}
        renderCard={(r) => (
          <>
            <span className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5">
                <span className="mono text-[12px] font-medium text-ink-3">{refOf(r)}</span>
                {r.source_approval_id && <AiMark size={13} title={t("quotation.fromPurserMark")} />}
              </span>
              {r.total_amount ? <Amount amount={r.total_amount} currency={r.currency} size="sm" /> : <span className="text-[11.5px] text-warn-ink">{t("quotation.pricingIncomplete")}</span>}
            </span>
            <span className="line-clamp-2 text-[13px] font-medium leading-tight">{r.customer_name}</span>
            <span className="flex items-center justify-between gap-2 text-[12px] text-ink-4">
              <span>{[r.incoterm, r.incoterm_place].filter(Boolean).join(" ")}</span>
              <ValidityText q={r} className="text-[12px]" />
            </span>
          </>
        )}
      />
      {moves.dialog}
    </>
  );
}
