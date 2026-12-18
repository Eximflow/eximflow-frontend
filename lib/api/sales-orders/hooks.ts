"use client";

/** TanStack Query hooks for sales orders and proforma invoices. Keys from `opKey`; `["orders"]` refreshes all sales. */
import { keepPreviousData, useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { callOp, defineMockOp, hasMockOp, opKey, type OpResult } from "@/lib/api/core/ops";
import { mockResponse } from "@/lib/api/core/mock";
import { etagFor } from "@/lib/api/core/etag";
import { useCursorList } from "@/lib/api/core/pagination";
import { useIdempotencyKey } from "@/lib/api/core/mutations";
import { requestAiDraft } from "@/lib/api/sales/ai-drafts";
import { rememberSalesOutboxItem } from "@/lib/api/sales/outbox";
import { invalidateSales, moveInBoard, patchEverywhere, rollback, snapshot, SALES_DOMAIN } from "@/lib/api/sales/query";
import type {
  Fulfilment,
  LineCancelRequest,
  ProformaIssue,
  PurchaseOrderSplitRequest,
  SalesOrder,
  SalesOrderAmend,
  SalesOrderCreate,
  SalesOrderPage,
  SalesOrderRow,
  SalesOrderTransition,
  SalesOrderUpdate,
  ShipmentFromOrder,
  TransportMode,
} from "@/lib/api/sales/types";
import type { SalesOrderBoardQuery, SalesOrderListQuery, ShipmentPick } from "./api";
import { salesOrdersApi } from "./mock";

const p = (id: string) => ({ path: { sales_order_id: id } });

export const salesOrderKeys = {
  list: (q: SalesOrderListQuery) => [...opKey("list_sales_orders", { query: q }), "infinite"] as const,
  board: (q: SalesOrderBoardQuery) => opKey("list_sales_orders", { query: q }),
  detail: (id: string) => opKey("get_sales_order", p(id)),
  versions: (id: string) => opKey("list_sales_order_versions", p(id)),
  fulfilment: (id: string) => opKey("get_sales_order_fulfilment", p(id)),
  documents: (id: string, mode?: TransportMode) => opKey("get_sales_order_requirements", { ...p(id), query: { mode } }),
  credit: (partyId: string) => ["parties", "exposure", partyId] as const,
  // Invoices and LCs live in other domains: the key sits under "orders" so invalidateSales() refreshes it too.
  payments: (id: string) => ["orders", "sales-order-payments", id] as const,
};

export function useSalesOrders(query: SalesOrderListQuery = {}, opts: { enabled?: boolean } = {}) {
  return useCursorList<SalesOrderRow, SalesOrderPage>({ queryKey: salesOrderKeys.list(query), fetchPage: (cursor) => salesOrdersApi.list({ ...query, cursor }), enabled: opts.enabled });
}

export function useSalesOrderBoard(query: SalesOrderBoardQuery, opts: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: salesOrderKeys.board(query), queryFn: () => salesOrdersApi.board(query), placeholderData: keepPreviousData, enabled: opts.enabled });
}

export function useSalesOrder(id: string | null | undefined) {
  return useQuery({ queryKey: salesOrderKeys.detail(id ?? ""), queryFn: () => salesOrdersApi.get(id as string), enabled: !!id });
}

export function useSalesOrderVersions(id: string | null | undefined) {
  return useQuery({ queryKey: salesOrderKeys.versions(id ?? ""), queryFn: () => salesOrdersApi.versions(id as string), enabled: !!id });
}

export function useFulfilment(id: string | null | undefined) {
  return useQuery({ queryKey: salesOrderKeys.fulfilment(id ?? ""), queryFn: () => salesOrdersApi.fulfilment(id as string), enabled: !!id });
}

/** SO-01 "shipped vs balance" for the visible rows: one fulfilment read per order (cached per order). */
export function useFulfilments(ids: readonly string[]) {
  return useQueries({ queries: ids.map((id) => ({ queryKey: salesOrderKeys.fulfilment(id), queryFn: () => salesOrdersApi.fulfilment(id), staleTime: 60_000 })) });
}

/**
 * SO-06 "combine with other orders for the same buyer": the buyer's other confirmed or partly shipped orders,
 * each with its lines and what's still unallocated. Only orders with something left to ship are returned.
 */
export function useCombinableOrders(so: Pick<SalesOrder, "id" | "customer_id"> | null, enabled = true) {
  const list = useSalesOrders({ customer_id: so?.customer_id, status: ["confirmed", "partially_shipped"], limit: 50 }, { enabled: enabled && !!so });
  const ids = list.items.filter((r) => r.id !== so?.id).map((r) => r.id);
  const details = useQueries({ queries: ids.map((id) => ({ queryKey: salesOrderKeys.detail(id), queryFn: () => salesOrdersApi.get(id), enabled })) });
  const fulfilments = useQueries({ queries: ids.map((id) => ({ queryKey: salesOrderKeys.fulfilment(id), queryFn: () => salesOrdersApi.fulfilment(id), enabled })) });
  const orders = ids
    .map((id, i) => ({ id, so: details[i]?.data, fulfilment: fulfilments[i]?.data }))
    .filter((o): o is { id: string; so: SalesOrder; fulfilment: Fulfilment } => !!o.so && !!o.fulfilment && o.fulfilment.lines.some((l) => Number(l.unallocated) > 0));
  const loading = list.query.isLoading || details.some((d) => d.isLoading) || fulfilments.some((f) => f.isLoading);
  return { orders, loading };
}

/** SO-02f the order's invoices and letters of credit. */
export function useOrderPayments(id: string | null | undefined) {
  return useQuery({ queryKey: salesOrderKeys.payments(id ?? ""), queryFn: () => salesOrdersApi.payments(id as string), enabled: !!id });
}

export function useRequiredDocuments(id: string | null | undefined, mode?: TransportMode) {
  return useQuery({ queryKey: salesOrderKeys.documents(id ?? "", mode), queryFn: () => salesOrdersApi.requiredDocuments(id as string, mode), enabled: !!id });
}

/** SO-08 the buyer's exposure vs credit limit (get_exposure). */
export function useCreditExposure(partyId: string | null | undefined, orderId?: string, version?: number) {
  const key = salesOrderKeys.credit(partyId ?? "");
  return useQuery({
    queryKey: orderId ? [...key, orderId, version] : key,
    queryFn: () => salesOrdersApi.creditExposure(partyId as string, orderId),
    enabled: !!partyId,
    staleTime: 60_000,
  });
}

export function useCreateSalesOrder() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: SalesOrderCreate) => salesOrdersApi.create(body, { idempotencyKey: idem.key() }),
    onSuccess: (so) => {
      idem.reset();
      qc.setQueryData(salesOrderKeys.detail(so.id), so);
      return invalidateSales(qc);
    },
  });
}

/** PATCH with If-Match; header fields show at once and roll back on refusal. Also SO-03 attach PO. */
export function useUpdateSalesOrder(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ body, version, buyerPo }: { body: SalesOrderUpdate; version: number; buyerPo?: FormData }) => {
      if (!buyerPo) return salesOrdersApi.update(id, body, version);
      const saved = await callOp("attach_buyer_po", {
        path: { sales_order_id: id }, form: buyerPo, ifMatch: etagFor(version),
      });
      await qc.invalidateQueries({ queryKey: ["files"] });
      return saved;
    },
    onMutate: async ({ body }) => {
      const snap = await snapshot(qc, SALES_DOMAIN);
      const header = Object.fromEntries(Object.entries(body).filter(([k, v]) => k !== "lines" && v !== undefined)) as Partial<SalesOrder>;
      patchEverywhere<SalesOrder>(qc, SALES_DOMAIN, id, (so) => ({ ...so, ...header }));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSuccess: (so) => qc.setQueryData(salesOrderKeys.detail(id), so),
    onSettled: () => invalidateSales(qc),
  });
}

/** Confirm / cancel / mark shipped / close; the board card moves at once. */
export function useTransitionSalesOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body, version }: { id: string; body: SalesOrderTransition; version?: number }) => salesOrdersApi.transition(id, body, version),
    onMutate: async ({ id, body }) => {
      // A successful HTTP response can still mean a pending credit hold.
      if (body.to === "confirmed") return;
      const snap = await snapshot(qc, SALES_DOMAIN);
      for (const [key, data] of snap) {
        if (data && typeof data === "object" && "groups" in (data as object)) qc.setQueryData(key, moveInBoard(data as Parameters<typeof moveInBoard>[0], id, body.to));
      }
      patchEverywhere<SalesOrderRow>(qc, SALES_DOMAIN, id, (r) => ({ ...r, status: body.to }));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSuccess: (so) => qc.setQueryData(salesOrderKeys.detail(so.id), so),
    onSettled: () => invalidateSales(qc),
  });
}

/** SO-04 amend with a reason (If-Match). */
export function useAmendSalesOrder(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ body, version }: { body: SalesOrderAmend; version: number }) => salesOrdersApi.amend(id, body, version),
    onSuccess: (so) => qc.setQueryData(salesOrderKeys.detail(id), so),
    onSettled: () => invalidateSales(qc, [["documents"], ["generated-documents"]]),
  });
}

/** SO-05 cancel part of a line or short-close it. */
export function useCancelSalesOrderLine(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ lineId, body, version }: { lineId: string; body: LineCancelRequest; version?: number }) => salesOrdersApi.cancelLine(id, lineId, body, version),
    onSuccess: (so) => qc.setQueryData(salesOrderKeys.detail(id), so),
    onSettled: () => invalidateSales(qc),
  });
}

/** PI-01 issue the proforma (number + PI document). */
export function useIssueProforma(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ body, version }: { body: ProformaIssue | null; version?: number }) => salesOrdersApi.issueProforma(id, body, version),
    onSuccess: (so) => qc.setQueryData(salesOrderKeys.detail(id), so),
    onSettled: () => invalidateSales(qc, [["documents"], ["generated-documents"]]),
  });
}

/** SO-07 split into supplier POs. */
export function useCreatePurchaseOrders(id: string) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: PurchaseOrderSplitRequest | null) => salesOrdersApi.createPurchaseOrders(id, body, { idempotencyKey: idem.key() }),
    onSuccess: () => idem.reset(),
    onSettled: () => invalidateSales(qc, [["purchase-orders"]]),
  });
}

/** SO-06 create a shipment (all lines, or the picked lines and quantities). */
export function useCreateShipmentFromOrder(id: string) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: ({ body, picks }: { body: ShipmentFromOrder; picks?: ShipmentPick[] }) => salesOrdersApi.createShipment(id, body, picks, { idempotencyKey: idem.key() }),
    onSuccess: () => idem.reset(),
    onSettled: () => invalidateSales(qc, [["shipments"]]),
  });
}

export function useArchiveSalesOrder() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: ({ id, version }: { id: string; version: number }) => salesOrdersApi.archive(id, version), onSettled: () => invalidateSales(qc) });
}

export function useRestoreSalesOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => salesOrdersApi.restore(id),
    onSuccess: (so) => qc.setQueryData(salesOrderKeys.detail(so.id), so),
    onSettled: () => invalidateSales(qc),
  });
}

/** "Draft with AI" on the proforma editor: ghost values to review; nothing is saved. */
export function useDraftProformaWithAi() {
  return useMutation({ mutationFn: (salesOrderId: string) => requestAiDraft({ kind: "proforma", subject: { type: "sales_order", id: salesOrderId } }) });
}

/**
 * PI-02 "Send proforma": `POST /messages` with the PI document attached (subject: the sales order). The person's
 * send is the approval; the outbox holds it for the undo window. Mock: answers like the outbox when the messages
 * domain hasn't registered `send_message`.
 */
if (!hasMockOp("send_message"))
  defineMockOp("send_message", ({ body }) => {
    const now = Date.now();
    return mockResponse({
      id: crypto.randomUUID(),
      approval_id: crypto.randomUUID(),
      outbox_item_id: rememberSalesOutboxItem(crypto.randomUUID()),
      status: "scheduled",
      status_label: "Sending",
      channel: body!.channel,
      party_id: body!.party_id,
      party_name: null,
      contacts: body!.contact_ids.map((id) => ({ id, name: null })),
      subject_type: body!.subject_type,
      subject_id: body!.subject_id,
      subject: body!.subject ?? null,
      body: body!.body ?? "",
      attachments: (body!.document_ids ?? []).map((document_id) => ({ document_id, document_type_code: "PI", filename: "proforma.pdf" })),
      template_id: null,
      whatsapp_template_name: null,
      thread_id: null,
      send_at: body!.send_at ?? null,
      sent_at: null,
      sent_by: null,
      undo_until: new Date(now + 60_000).toISOString(),
      error: null,
      created_at: new Date(now).toISOString(),
    } as unknown as OpResult<"send_message">);
  });

export function useSendProforma() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: ({ so, channel, contactIds, subject, body }: { so: SalesOrder; channel: "email" | "whatsapp"; contactIds: string[]; subject: string | null; body: string }) =>
      callOp("send_message", {
        body: { channel, contact_ids: contactIds, party_id: so.customer_id, subject_type: "sales_order", subject_id: so.id, subject, body, document_ids: so.proforma_document ? [so.proforma_document.document_id] : [], confirm_first_contact: false },
        idempotencyKey: idem.key(),
      }),
    onSuccess: () => idem.reset(),
    onSettled: () => invalidateSales(qc, [["interactions"], ["messages"], ["outbox"]]),
  });
}

/* ------------------------------------------------------------------ PI-01 bank details */

export type CompanyBankAccount = OpResult<"list_bank_accounts">["items"][number];

/**
 * Synthetic company accounts for the demo (Meridian Exports). Registered here only if the settings domain
 * (SET-04, which owns bank accounts) hasn't registered its own.
 */
if (!hasMockOp("list_bank_accounts"))
  defineMockOp("list_bank_accounts", ({ query }) => {
    const at = new Date(Date.now() - 200 * 86_400_000).toISOString();
    const base = { country: "IN", archived_at: null, created_at: at, updated_at: at, version: 1, masked: false, iban: null, routing_type: "IFSC", ad_code: "6390005", account_holder: "Meridian Exports Pvt Ltd", bank_name: "Konkan Commercial Bank Ltd", bank_address: "Fort branch, Mumbai 400001, India", swift_bic: "KNKBINBBXXX" };
    const all = [
      { ...base, id: "ba-usd", label: "USD export receipts", currency: "USD", kind: "eefc", account_number: "001205009876", account_last4: "9876", routing_code: "KNKB0000012", intermediary_bank: "Atlantic Clearing Bank, New York", intermediary_swift: "ATCBUS33XXX", is_default: true },
      { ...base, id: "ba-eur", label: "EUR export receipts", currency: "EUR", kind: "eefc", account_number: "001205011342", account_last4: "1342", routing_code: "KNKB0000012", intermediary_bank: "Rhein Clearing Bank AG, Frankfurt", intermediary_swift: "RHCBDEFFXXX", is_default: false },
      { ...base, id: "ba-inr", label: "Operating account", currency: "INR", kind: "current", account_number: "001201004417", account_last4: "4417", routing_code: "KNKB0000012", intermediary_bank: null, intermediary_swift: null, is_default: false },
    ];
    const items = query?.currency ? all.filter((a) => a.currency === query.currency) : all;
    return mockResponse({ items, next_cursor: null } as never);
  });

/** PI-01 the company's receiving accounts: the order's currency first, the default one first within it. */
export function useCompanyBankAccounts(currency: string | null | undefined) {
  return useQuery({
    queryKey: opKey("list_bank_accounts", { query: { limit: 50 } }),
    queryFn: async () => (await callOp("list_bank_accounts", { query: { limit: 50 } })).items,
    select: (items: CompanyBankAccount[]) => [...items].filter((a) => !a.archived_at).sort((a, b) => Number(b.currency === currency) - Number(a.currency === currency) || Number(b.is_default) - Number(a.is_default)),
    staleTime: 5 * 60_000,
  });
}

/** Credit approval also confirms the order. Wait for the server to enforce the limits and transition. */
export function useDecideCredit() {
  const qc = useQueryClient();
  return useMutation({
    retry: false,
    mutationFn: ({ id, version, decision }: { id: string; version: number; decision: "approve" | "reject" }) =>
      callOp("decide_credit", { path: { sales_order_id: id }, body: { decision }, ifMatch: etagFor(version) }),
    onSuccess: (so) => qc.setQueryData(salesOrderKeys.detail(so.id), so),
    onSettled: () => invalidateSales(qc, [["parties", "exposure"]]),
  });
}
