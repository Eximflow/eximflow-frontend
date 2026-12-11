"use client";

/**
 * TanStack Query hooks for products (PRD-01…PRD-06). Lists are cursor-paginated infinite queries; record
 * writes update the cache optimistically and roll back on error (the screen shows the rollback toast).
 */
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useCursorList } from "@/lib/api/core/pagination";
import { productKeys, productsApi } from "./index";
import { useOptimisticMutation } from "./optimistic";
import { activeSpecLines } from "./specs";
import type { ProductBoardParams, ProductListParams } from "./api";
import type {
  Bom,
  BomWrite,
  ClassificationWrite,
  DGInfoRead,
  DGInfoWrite,
  PackingCreate,
  PackingRead,
  PackingUpdate,
  PriceHistoryEntry,
  PriceHistoryPage,
  PriceHistoryQuery,
  ProductCreate,
  ProductDetail,
  ProductDuplicate,
  ProductPage,
  ProductRead,
  ProductSupplier,
  SpecCreate,
  SpecRevision,
  SpecUpdate,
  SupplierCreate,
  SupplierUpdate,
  ProductUnitsWrite,
  ProductUpdate,
} from "./types";

const ALL = productKeys.all;

/* ---------------- products ---------------- */

/** PRD-01 table/cards: every page so far in `items`, `loadMore()` for the next. */
export function useProducts(query: ProductListParams = {}, options: { enabled?: boolean; limit?: number } = {}) {
  return useCursorList<ProductRead, ProductPage>({
    queryKey: productKeys.list({ ...query, limit: options.limit }),
    fetchPage: (cursor, signal) => productsApi().list({ ...query, cursor, limit: options.limit }, signal),
    enabled: options.enabled,
  });
}

/** PRD-01 board (by category, HS chapter, DG or origin). */
export function useProductBoard(query: ProductBoardParams, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: productKeys.board(query),
    queryFn: ({ signal }) => productsApi().board(query, signal),
    placeholderData: keepPreviousData,
    enabled: options.enabled,
  });
}

export function useProduct(id: string | null | undefined) {
  return useQuery({
    queryKey: productKeys.detail(id ?? ""),
    queryFn: ({ signal }) => productsApi().get(id!, signal),
    enabled: !!id,
  });
}

/** PRD-02. Keeps one Idempotency-Key per create until it succeeds. */
export function useCreateProduct() {
  return useOptimisticMutation<ProductRead, ProductCreate>({
    mutationFn: (body, idempotencyKey) => productsApi().create(body, { idempotencyKey }),
    invalidate: () => [ALL],
  });
}

function mergeDetail(old: unknown, patch: Record<string, unknown>) {
  const o = old as ProductDetail;
  const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
  return { ...o, ...clean };
}

/** PRD-03a inline edits and the edit drawer. Optimistic on the detail; 412 rolls back and surfaces ConflictError. */
export function useUpdateProduct(id: string) {
  return useOptimisticMutation<ProductRead, { body: ProductUpdate; version: number }>({
    mutationFn: ({ body, version }) => productsApi().update(id, body, version),
    optimistic: ({ body }) => [{ key: productKeys.detail(id), apply: (old) => mergeDetail(old, body as Record<string, unknown>) }],
    onData: (data, _v, set) => set(productKeys.detail(id), (prev: unknown) => ({ ...(prev as ProductDetail), ...data })),
    invalidate: () => [ALL],
  });
}

export function useArchiveProduct(id: string) {
  return useOptimisticMutation<void, { version: number }>({
    mutationFn: ({ version }) => productsApi().archive(id, version),
    optimistic: () => [{ key: productKeys.detail(id), apply: (old) => ({ ...(old as ProductDetail), archived_at: new Date().toISOString() }) }],
    invalidate: () => [ALL],
  });
}

export function useRestoreProduct(id: string) {
  return useOptimisticMutation<ProductRead, void>({
    mutationFn: () => productsApi().restore(id),
    optimistic: () => [{ key: productKeys.detail(id), apply: (old) => ({ ...(old as ProductDetail), archived_at: null }) }],
    invalidate: () => [ALL],
  });
}

/** PRD-03 "Duplicate as variant". */
export function useDuplicateProduct(id: string) {
  return useOptimisticMutation<ProductRead, ProductDuplicate>({
    mutationFn: (body, idempotencyKey) => productsApi().duplicate(id, body, { idempotencyKey }),
    invalidate: () => [ALL],
  });
}

/* ---------------- classification (PRD-03b) ---------------- */

export function useClassifications(id: string | null | undefined, date?: string | null) {
  return useQuery({
    queryKey: productKeys.classifications(id ?? "", date),
    queryFn: ({ signal }) => productsApi().classifications(id!, date, signal),
    enabled: !!id,
  });
}

export function useClassification(id: string | null | undefined, country: string | null | undefined, date?: string | null) {
  return useQuery({
    queryKey: productKeys.classification(id ?? "", country ?? "", date),
    queryFn: ({ signal }) => productsApi().classification(id!, country!, date, signal),
    enabled: !!id && !!country,
    retry: false,
  });
}

export function useSaveClassification(id: string) {
  return useOptimisticMutation<Awaited<ReturnType<ReturnType<typeof productsApi>["saveClassification"]>>, { country: string; body: ClassificationWrite; version: number | null }>({
    mutationFn: ({ country, body, version }) => productsApi().saveClassification(id, country, body, version),
    invalidate: () => [ALL],
  });
}

/* ---------------- dangerous goods (PRD-03d) ---------------- */

export function useDangerousGoods(id: string | null | undefined) {
  return useQuery({
    queryKey: productKeys.dangerousGoods(id ?? ""),
    queryFn: ({ signal }) => productsApi().dangerousGoods(id!, signal),
    enabled: !!id,
  });
}

export function useSaveDangerousGoods(id: string) {
  return useOptimisticMutation<DGInfoRead, DGInfoWrite>({
    mutationFn: (body) => productsApi().saveDangerousGoods(id, body),
    optimistic: (body) => [
      {
        key: productKeys.dangerousGoods(id),
        apply: (): DGInfoRead => ({
          product_id: id,
          un_number: body.un_number,
          proper_shipping_name: body.proper_shipping_name,
          imdg_class: body.imdg_class,
          subsidiary_risks: body.subsidiary_risks ?? [],
          packing_group: body.packing_group ?? null,
          marine_pollutant: !!body.marine_pollutant,
          flash_point_c: body.flash_point_c == null ? null : String(body.flash_point_c),
          ems: body.ems ?? null,
        }),
      },
      { key: productKeys.detail(id), apply: (old) => ({ ...(old as ProductDetail), is_dg: true }) },
    ],
    invalidate: () => [ALL],
  });
}

/* ---------------- units and packing (PRD-03c, PRD-04) ---------------- */

export function useProductUnits(id: string | null | undefined) {
  return useQuery({
    queryKey: productKeys.units(id ?? ""),
    queryFn: ({ signal }) => productsApi().units(id!, signal),
    enabled: !!id,
  });
}

export function useSaveProductUnits(id: string) {
  return useOptimisticMutation<Awaited<ReturnType<ReturnType<typeof productsApi>["saveUnits"]>>, { body: ProductUnitsWrite; version: number }>({
    mutationFn: ({ body, version }) => productsApi().saveUnits(id, body, version),
    invalidate: () => [ALL],
  });
}

export function usePackings(id: string | null | undefined, includeArchived = false) {
  return useQuery({
    queryKey: productKeys.packings(id ?? "", includeArchived),
    queryFn: ({ signal }) => productsApi().packings(id!, includeArchived, signal),
    enabled: !!id,
  });
}

export function useCreatePacking(id: string) {
  return useOptimisticMutation<PackingRead, PackingCreate>({
    mutationFn: (body, idempotencyKey) => productsApi().createPacking(id, body, { idempotencyKey }),
    invalidate: () => [ALL],
  });
}

export function useUpdatePacking(id: string) {
  return useOptimisticMutation<PackingRead, { packingId: string; body: PackingUpdate; version: number }>({
    mutationFn: ({ packingId, body, version }) => productsApi().updatePacking(id, packingId, body, version),
    optimistic: ({ packingId, body }) => [
      {
        key: productKeys.packings(id),
        apply: (old) =>
          (old as PackingRead[]).map((p) =>
            p.id === packingId
              ? { ...p, ...(Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)) as Partial<PackingRead>) }
              : body.is_default
                ? { ...p, is_default: false }
                : p,
          ),
      },
    ],
    invalidate: () => [ALL],
  });
}

export function useArchivePacking(id: string) {
  return useOptimisticMutation<void, { packingId: string; version: number }>({
    mutationFn: ({ packingId, version }) => productsApi().archivePacking(id, packingId, version),
    optimistic: ({ packingId }) => [{ key: productKeys.packings(id), apply: (old) => (old as PackingRead[]).filter((p) => p.id !== packingId) }],
    invalidate: () => [ALL],
  });
}

/* ---------------- price history (PRD-03h) ---------------- */

export function usePriceHistory(id: string | null | undefined, query: PriceHistoryQuery = {}) {
  return useCursorList<PriceHistoryEntry, PriceHistoryPage>({
    queryKey: productKeys.priceHistory(id ?? "", query),
    fetchPage: (cursor, signal) => productsApi().priceHistory(id!, { ...query, cursor }, signal),
    enabled: !!id,
  });
}

/* ---------------- specifications and approved suppliers ---------------- */

/** Every revision of the product's specs, newest first per grade; archived ones only when asked. */
export function useSpecRevisions(id: string | null | undefined, includeArchived = false) {
  return useQuery({
    queryKey: productKeys.specList(id ?? "", includeArchived),
    queryFn: async ({ signal }) => (await productsApi().specs(id!, { include_archived: includeArchived || undefined, limit: 200 }, signal)).items,
    enabled: !!id,
  });
}

/** The parameters of the specification in force for the product's grade, flat: what the certificate-of-analysis screens check results against. */
export function useProductSpecs(id: string | null | undefined) {
  return useQuery({
    queryKey: productKeys.specLines(id ?? ""),
    // The product's grade picks the revision, so both load before the lines are shown.
    queryFn: async ({ signal }) => {
      const [page, product] = await Promise.all([productsApi().specs(id!, { limit: 200 }, signal), productsApi().get(id!, signal)]);
      return { items: page.items, grade: product.grade ?? null };
    },
    select: (d) => activeSpecLines(d.items, d.grade),
    enabled: !!id,
  });
}

export function useCreateSpec(id: string) {
  return useOptimisticMutation<SpecRevision, SpecCreate>({
    mutationFn: (body, idempotencyKey) => productsApi().createSpec(id, body, { idempotencyKey }),
    invalidate: () => [productKeys.specs(id)],
  });
}

/** Edit a draft's parameters and dates, or put it in force; the answer carries the new version. */
export function useUpdateSpec(id: string) {
  return useOptimisticMutation<SpecRevision, { specId: string; body: SpecUpdate; version: number }>({
    mutationFn: ({ specId, body, version }) => productsApi().updateSpec(id, specId, body, version),
    invalidate: () => [productKeys.specs(id)],
  });
}

export function useDeleteSpec(id: string) {
  return useOptimisticMutation<void, { specId: string; version: number }>({
    mutationFn: ({ specId, version }) => productsApi().deleteSpec(id, specId, version),
    invalidate: () => [productKeys.specs(id)],
  });
}

export function useProductSuppliers(id: string | null | undefined, includeArchived = false) {
  return useQuery({
    queryKey: productKeys.supplierList(id ?? "", includeArchived),
    queryFn: async ({ signal }) => (await productsApi().suppliers(id!, { include_archived: includeArchived || undefined, limit: 200 }, signal)).items,
    enabled: !!id,
  });
}

export function useAddProductSupplier(id: string) {
  return useOptimisticMutation<ProductSupplier, SupplierCreate>({
    mutationFn: (body, idempotencyKey) => productsApi().addSupplier(id, body, { idempotencyKey }),
    invalidate: () => [productKeys.suppliers(id)],
  });
}

export function useUpdateProductSupplier(id: string) {
  return useOptimisticMutation<ProductSupplier, { linkId: string; body: SupplierUpdate; version: number }>({
    mutationFn: ({ linkId, body, version }) => productsApi().updateSupplier(id, linkId, body, version),
    invalidate: () => [productKeys.suppliers(id)],
  });
}

export function useRemoveProductSupplier(id: string) {
  return useOptimisticMutation<void, { linkId: string; version: number }>({
    mutationFn: ({ linkId, version }) => productsApi().removeSupplier(id, linkId, version),
    optimistic: ({ linkId }) => [{ key: productKeys.supplierList(id, false), apply: (old) => (old as ProductSupplier[]).filter((s) => s.id !== linkId) }],
    invalidate: () => [productKeys.suppliers(id)],
  });
}

/* ---------------- bill of materials (PRD-03, #644) ---------------- */

/** The active bill of materials; `data` is null when the product has none. */
export function useProductBom(id: string | null | undefined) {
  return useQuery({
    queryKey: productKeys.bom(id ?? ""),
    queryFn: ({ signal }) => productsApi().bom(id!, signal),
    enabled: !!id,
  });
}

/** Every revision, newest first. */
export function useProductBomRevisions(id: string | null | undefined) {
  return useQuery({
    queryKey: productKeys.bomRevisions(id ?? ""),
    queryFn: ({ signal }) => productsApi().bomRevisions(id!, signal),
    enabled: !!id,
  });
}

/** Saves the whole list as the next revision; `revision` is the active one (If-Match), null on the first save. */
export function useSaveProductBom(id: string) {
  return useOptimisticMutation<Bom, { body: BomWrite; revision: number | null }>({
    mutationFn: ({ body, revision }) => productsApi().saveBom(id, body, revision),
    onData: (data, _v, set) => set(productKeys.bom(id), data),
    invalidate: () => [productKeys.bom(id), productKeys.bomRevisions(id)],
  });
}

export function useRetireProductBom(id: string) {
  return useOptimisticMutation<void, { revision: number }>({
    mutationFn: ({ revision }) => productsApi().retireBom(id, revision),
    onData: (_d, _v, set) => set(productKeys.bom(id), null),
    invalidate: () => [productKeys.bom(id), productKeys.bomRevisions(id)],
  });
}
