"use client";

/** SAL-01 hooks: the pipeline heads plus the three stage boards that fill its columns. */
import { keepPreviousData, useQuery, type QueryKey } from "@tanstack/react-query";
import { opKey } from "@/lib/api/core/ops";
import { enquiryKeys } from "@/lib/api/enquiries/hooks";
import { enquiriesApi } from "@/lib/api/enquiries/mock";
import { quotationKeys } from "@/lib/api/quotations/hooks";
import { quotationsApi } from "@/lib/api/quotations/mock";
import { salesOrderKeys } from "@/lib/api/sales-orders/hooks";
import { salesOrdersApi } from "@/lib/api/sales-orders/mock";
import { pipelineApi } from "./pipeline";
import type { CursorPage, PageGroup } from "@/lib/api/core/pagination";
import type { PipelineQuery, RequirementRow, QuotationRow, SalesOrderRow } from "./types";

export const pipelineKeys = { get: (q: PipelineQuery = {}) => opKey("get_sales_pipeline", { query: q }) };

export function usePipeline(query: PipelineQuery = {}) {
  return useQuery({ queryKey: pipelineKeys.get(query), queryFn: () => pipelineApi.get(query), placeholderData: keepPreviousData });
}

// A grouped orders response includes only the first cards in each stage. Continue each
// cursor on the ungrouped list with that single status (orders.py _board_args).
function useStageBoard<Row extends { id: string; status: string }>(
  key: QueryKey,
  first: () => Promise<{ groups: PageGroup<Row>[] }>,
  next: (status: Row["status"], cursor: string) => Promise<CursorPage<Row>>,
) {
  return useQuery({
    queryKey: [...key, "pipeline"],
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => {
      const board = await first();
      const groups = await Promise.all(board.groups.map(async (group) => {
        if (!group.next_cursor) return group;
        const status = group.items[0].status;
        const rows = new Map(group.items.map((row) => [row.id, row]));
        const seen = new Set<string>();
        let cursor: string | null | undefined = group.next_cursor;
        while (cursor) {
          signal.throwIfAborted();
          if (seen.has(cursor)) throw new Error("Repeated sales pipeline cursor");
          seen.add(cursor);
          const page = await next(status, cursor);
          for (const row of page.items) rows.set(row.id, row);
          cursor = page.next_cursor;
        }
        return { ...group, items: [...rows.values()], next_cursor: null };
      }));
      return { ...board, groups };
    },
  });
}

/** Cards for the SAL-01 board: enquiries, quotations and orders grouped by stage. */
export function usePipelineBoards(query: { customer_id?: string | null; q?: string | null; include_closed?: boolean } = {}) {
  const open = query.include_closed ? undefined : { requirement: ["new", "analysing", "quoted"] as const, quotation: ["draft", "sent"] as const, sales_order: ["draft", "pi_issued", "confirmed", "partially_shipped", "shipped"] as const };
  const filters = { customer_id: query.customer_id, q: query.q };
  const base = { ...filters, group_by: "stage" as const, show_empty: true };
  const enquiriesQuery = { ...base, status: open ? [...open.requirement] : undefined };
  const enquiries = useStageBoard<RequirementRow>(
    enquiryKeys.board(enquiriesQuery),
    () => enquiriesApi.board(enquiriesQuery),
    (status, cursor) => enquiriesApi.list({ ...filters, status: [status], cursor, limit: 100 }),
  );
  const quotationsQuery = { ...base, status: open ? [...open.quotation] : undefined };
  const quotations = useStageBoard<QuotationRow>(
    quotationKeys.board(quotationsQuery),
    () => quotationsApi.board(quotationsQuery),
    (status, cursor) => quotationsApi.list({ ...filters, status: [status], cursor, limit: 100 }),
  );
  const ordersQuery = { ...base, status: open ? [...open.sales_order] : undefined };
  const orders = useStageBoard<SalesOrderRow>(
    salesOrderKeys.board(ordersQuery),
    () => salesOrdersApi.board(ordersQuery),
    (status, cursor) => salesOrdersApi.list({ ...filters, status: [status], cursor, limit: 100 }),
  );
  return { enquiries, quotations, orders, isLoading: enquiries.isLoading || quotations.isLoading || orders.isLoading };
}
