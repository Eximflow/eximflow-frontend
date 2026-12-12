/**
 * The products domain's one interface (PRD-01…PRD-06). Two adapters implement it: `http` (typed client,
 * real paths from openapi.json) and `mock` (in-memory, the backend's rules). Screens use the hooks only.
 *
 * Writes take the record's `version` (from the last read) and send it as If-Match; the adapters answer 412
 * when someone else saved first and 428 when a write that needs it has none.
 */
import type { Dependent } from "@/lib/api/core/errors";
import type {
  Bom,
  BomRevisionList,
  BomWrite,
  ClassificationRead,
  ClassificationWrite,
  DGInfoRead,
  DGInfoWrite,
  PackingCreate,
  PackingRead,
  PackingUpdate,
  PriceHistoryPage,
  PriceHistoryQuery,
  ProductBoard,
  ProductCreate,
  ProductDetail,
  ProductDuplicate,
  ProductGroupBy,
  ProductListQuery,
  ProductPage,
  ProductRead,
  ProductSupplier,
  ProductUnitsRead,
  ProductUnitsWrite,
  ProductUpdate,
  SpecCreate,
  SpecListQuery,
  SpecPage,
  SpecRevision,
  SpecUpdate,
  SupplierCreate,
  SupplierListQuery,
  SupplierPage,
  SupplierUpdate,
} from "./types";

export interface WriteOptions {
  /** Reuse one key per logical create so a retry after a network error creates one record. */
  idempotencyKey?: string;
  signal?: AbortSignal;
}

export type ProductListParams = Omit<ProductListQuery, "group_by" | "show_empty">;
export type ProductBoardParams = ProductListParams & { group_by: ProductGroupBy; show_empty?: boolean };

export interface ProductsApi {
  list(query?: ProductListParams, signal?: AbortSignal): Promise<ProductPage>;
  board(query: ProductBoardParams, signal?: AbortSignal): Promise<ProductBoard>;
  get(productId: string, signal?: AbortSignal): Promise<ProductDetail>;
  create(body: ProductCreate, opts?: WriteOptions): Promise<ProductRead>;
  update(productId: string, body: ProductUpdate, version: number): Promise<ProductRead>;
  /** Archive (DELETE). 409 `has_dependents` lists the open orders and shipments that use it. */
  archive(productId: string, version: number): Promise<void>;
  restore(productId: string): Promise<ProductRead>;
  duplicate(productId: string, body: ProductDuplicate, opts?: WriteOptions): Promise<ProductRead>;

  classifications(productId: string, date?: string | null, signal?: AbortSignal): Promise<ClassificationRead[]>;
  classification(productId: string, country: string, date?: string | null, signal?: AbortSignal): Promise<ClassificationRead>;
  /** Create (version null, 201) or replace (version from the last read) the codes in one country. */
  saveClassification(productId: string, country: string, body: ClassificationWrite, version: number | null): Promise<ClassificationRead>;

  /** The DG details, or null when the product has none yet (the API answers 404). */
  dangerousGoods(productId: string, signal?: AbortSignal): Promise<DGInfoRead | null>;
  /** Setting DG details marks the product as dangerous goods. */
  saveDangerousGoods(productId: string, body: DGInfoWrite): Promise<DGInfoRead>;

  units(productId: string, signal?: AbortSignal): Promise<ProductUnitsRead>;
  /** Replace the conversions; `version` is the product's (units are part of the product). */
  saveUnits(productId: string, body: ProductUnitsWrite, version: number): Promise<ProductUnitsRead>;

  packings(productId: string, includeArchived?: boolean, signal?: AbortSignal): Promise<PackingRead[]>;
  packing(productId: string, packingId: string, signal?: AbortSignal): Promise<PackingRead>;
  createPacking(productId: string, body: PackingCreate, opts?: WriteOptions): Promise<PackingRead>;
  updatePacking(productId: string, packingId: string, body: PackingUpdate, version: number): Promise<PackingRead>;
  /** Archive a packing; 409 while live price lists use it. */
  archivePacking(productId: string, packingId: string, version: number): Promise<void>;

  priceHistory(productId: string, query?: PriceHistoryQuery, signal?: AbortSignal): Promise<PriceHistoryPage>;

  /** Specification revisions (draft, active, superseded) of every grade; archived ones only with `include_archived`. */
  specs(productId: string, query?: SpecListQuery, signal?: AbortSignal): Promise<SpecPage>;
  spec(productId: string, specId: string, signal?: AbortSignal): Promise<SpecRevision>;
  /** A new draft; with `based_on_spec_id` it copies that revision's grade and parameters. */
  createSpec(productId: string, body: SpecCreate, opts?: WriteOptions): Promise<SpecRevision>;
  /** Edit a draft, or put it in force (`status: "active"`, which supersedes the one in force for the grade). */
  updateSpec(productId: string, specId: string, body: SpecUpdate, version: number): Promise<SpecRevision>;
  /** Archive a revision; 409 while checks use it. */
  deleteSpec(productId: string, specId: string, version: number): Promise<void>;

  suppliers(productId: string, query?: SupplierListQuery, signal?: AbortSignal): Promise<SupplierPage>;
  addSupplier(productId: string, body: SupplierCreate, opts?: WriteOptions): Promise<ProductSupplier>;
  updateSupplier(productId: string, linkId: string, body: SupplierUpdate, version: number): Promise<ProductSupplier>;
  /** Archive the approved-supplier link. */
  removeSupplier(productId: string, linkId: string, version: number): Promise<void>;

  /** The active bill of materials, or null when the product has none (the API answers 404 `bom_not_found`). */
  bom(productId: string, signal?: AbortSignal): Promise<Bom | null>;
  /**
   * Save the whole bill of materials as the next revision. `revision` is the active one from the last read
   * (sent as If-Match); null for the first save.
   */
  saveBom(productId: string, body: BomWrite, revision: number | null): Promise<Bom>;
  /** Retire the active bill of materials (its last revision stays in the history). */
  retireBom(productId: string, revision: number): Promise<void>;
  /** Every revision, newest first. */
  bomRevisions(productId: string, signal?: AbortSignal): Promise<BomRevisionList>;
}

/**
 * Other domains' mocks tell the products mock what still uses a product or a packing, without products
 * importing them (price lists use packings; purchase orders and lots use products).
 */
export type ProductDependentsProvider = (productId: string) => Dependent[];
export type PackingUsersProvider = (packingId: string) => Dependent | null;
