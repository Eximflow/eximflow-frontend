/**
 * Products, HS classification, units, packing and dangerous goods (screen group E, PRD-*).
 * Every type that exists in the contract is the generated one; the only hand-written types are the
 * flattened spec line the CoA screens read and the mock's party reference.
 */
import type { OpInit } from "@/lib/api/core/ops";
import type { Schema } from "@/lib/api/core/typed";

export type ProductRead = Schema<"ProductRead">;
export type ProductDetail = Schema<"ProductDetail">;
export type ProductCreate = Schema<"ProductCreate">;
export type ProductUpdate = Schema<"ProductUpdate">;
export type ProductDuplicate = Schema<"ProductDuplicate">;
export type ProductCategory = Schema<"ProductCategory">;
export type ProductGroupBy = Schema<"ProductGroupBy">;
export type ProductBoard = Schema<"ProductBoard">;
export type ProductGroup = Schema<"ProductGroup">;
export type ProductImage = Schema<"ProductImageRead">;
export type ProductPage = Schema<"Page_ProductRead_">;

export type ClassificationRead = Schema<"ClassificationRead">;
export type ClassificationWrite = Schema<"ClassificationWrite">;
export type TariffCodeRead = Schema<"TariffCodeRead">;
export type ExportPolicyRead = Schema<"ExportPolicyRead">;
export type IncentiveRateRead = Schema<"IncentiveRateRead">;

export type DGInfoRead = Schema<"DGInfoRead">;
export type DGInfoWrite = Schema<"DGInfoWrite">;

export type ProductUnitsRead = Schema<"ProductUnitsRead">;
export type ProductUnitsWrite = Schema<"ProductUnitsWrite">;
export type UnitConversionRead = Schema<"UnitConversionRead">;
export type UnitConversionWrite = Schema<"UnitConversionWrite">;

export type PackingRead = Schema<"PackingRead">;
export type PackingCreate = Schema<"PackingCreate">;
export type PackingUpdate = Schema<"PackingUpdate">;
export type ContainerFill = Schema<"ContainerFill">;

export type PriceHistoryPage = Schema<"PriceHistoryPage">;
export type PriceHistoryEntry = Schema<"PriceHistoryEntry">;
export type BuyerPriceSummary = Schema<"BuyerPriceSummary">;

/** Reference data the product screens read (owned by lib/api/reference; mock stand-ins live in ./reference). */
export type UnitRead = Schema<"UnitRead">;
export type UnitKind = Schema<"UnitKind">;
export type PackageTypeRead = Schema<"PackageTypeRead">;
export type ImdgClassRead = Schema<"ImdgClassRead">;
export type HsEntryRead = Schema<"HsEntryRead">;
export type HsLevel = Schema<"HsLevel">;
export type TariffLineRead = Schema<"TariffLineRead">;

export type ProductListQuery = NonNullable<OpInit<"list_products">["query"]>;
export type PriceHistoryQuery = NonNullable<OpInit<"get_product_price_history">["query"]>;

/* ---------------- specifications (PRD-03e, PRD-06) and approved suppliers (PRD-03g) ---------------- */

/** One version of a grade's specification: draft, active (in force) or superseded. */
export type SpecRevision = Schema<"SpecRead">;
export type SpecParameter = Schema<"SpecParameterRead">;
export type SpecParameterIn = Schema<"SpecParameterIn">;
export type SpecCreate = Schema<"SpecCreate">;
export type SpecUpdate = Schema<"SpecUpdate">;
export type SpecPage = Schema<"SpecPage">;
export type SpecStatus = Schema<"SpecStatus">;
export type SpecListQuery = NonNullable<OpInit<"list_product_specs">["query"]>;

/** An approved supplier link of a product. */
export type ProductSupplier = Schema<"SupplierRead">;
export type SupplierCreate = Schema<"SupplierCreate">;
export type SupplierUpdate = Schema<"SupplierUpdate">;
export type SupplierPage = Schema<"SupplierPage">;
export type SupplierApproval = Schema<"SupplierApproval">;
export type SupplierListQuery = NonNullable<OpInit<"list_product_suppliers">["query"]>;

/* ---------------- bill of materials (PRD-03, backend #644) ---------------- */

/** One revision of a product's bill of materials; saving always creates the next one. */
export type Bom = Schema<"BomRead">;
export type BomLineRead = Schema<"BomLineRead">;
export type BomLineIn = Schema<"BomLineIn">;
export type BomWrite = Schema<"BomWrite">;
export type BomStatus = Schema<"BomStatus">;
export type BomRevisionList = Schema<"BomRevisionList">;

/**
 * One parameter of the specification in force, flattened for the certificate-of-analysis screens (stock lots,
 * CoA): `id` is the parameter's id (what a lot result points at), `text_limit` the accepted answers.
 * Derived from the active revisions (`activeSpecLines`); not an API shape.
 */
export interface ProductSpec {
  id: string;
  product_id: string;
  parameter: string;
  method: string | null;
  unit: string | null;
  min_value: string | null;
  max_value: string | null;
  text_limit: string | null;
  position: number;
  version: number;
  updated_at: string;
}

/** A party reference the mock fixtures use for buyers and suppliers (owned by the parties module). */
export interface PartyRef {
  id: string;
  name: string;
  country: string;
  role: "buyer" | "supplier";
  /** Every role, when the party has more than one. */
  roles?: ("buyer" | "supplier")[];
}
