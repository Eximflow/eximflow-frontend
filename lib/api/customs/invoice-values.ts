import { useQueries } from "@tanstack/react-query";
import { documentsApi } from "@/lib/api/documents/adapter";
import type { DocumentData } from "@/lib/api/documents/types";
import { gt, max, money, sub, sum, tryDec } from "@/lib/api/lc/decimal";
import type { DocumentOption } from "./lookup";

function record(value: unknown) {
  return value && typeof value === "object" ? value as Record<string, unknown> : null;
}

function decimal(value: unknown) {
  return typeof value === "string" || typeof value === "number" ? tryDec(value) : null;
}

/** Mirror compose.goods_total and amount_drawn using this CI's saved snapshot.
 * A shipment's cargo value excludes the allocated freight and insurance. */
export function invoiceValues(doc: Pick<DocumentData, "document_type_code" | "status" | "data">) {
  if (doc.document_type_code !== "CI" || !["issued", "proposed"].includes(doc.status)) return null;
  const master = record(doc.data.master);
  const currency = master?.currency;
  if (!master || typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency)) return null;
  let total = decimal(record(master.totals)?.total);
  if (master.totals == null && Array.isArray(master.lines) && master.lines.length) {
    const amounts: string[] = [];
    for (const line of master.lines) {
      const amount = decimal(record(line)?.amount);
      if (!amount) return null;
      amounts.push(money(amount, currency));
    }
    total = sum(amounts);
  }
  const advance = decimal(master.advance_received ?? "0");
  if (!total || !advance || !gt(total, 0)) return null;
  return {
    currency,
    incoterm: master.incoterm,
    gross: money(total, currency),
    drawn: money(max(0, sub(total, max(0, advance))), currency),
  };
}

/** Resolve exactly one current generated CI per shipment. Ambiguous or unreadable
 * documents require manual entry, never a partial sum or a cargo-value fallback. */
export function useInvoiceValues(ids: string[], docs: DocumentOption[] = []) {
  const selected = ids.map((id) => {
    const matches = docs.filter((d) => d.shipmentId === id && d.documentTypeCode === "CI");
    return matches.length === 1 && matches[0].generated ? matches[0] : null;
  });
  const results = useQueries({ queries: selected.flatMap((doc) => doc ? [{
    queryKey: ["customs-lookup", "invoice-values", doc.id],
    retry: false,
    refetchOnWindowFocus: false,
    gcTime: 0,
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      const data = await documentsApi.data(doc.id, { signal });
      return data.document_id === doc.id ? invoiceValues(data) : null;
    },
  }] : []) });
  const values = results.flatMap((q) => q.data && !q.error && !q.isFetching ? [q.data] : []);
  return { loading: results.some((q) => q.isPending), values: values.length === ids.length ? values : [] };
}
