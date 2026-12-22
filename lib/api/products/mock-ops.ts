/**
 * Registers the products mock adapter under its operationIds, so generic `callOp` / `useOp` callers (the
 * product picker in other modules, the dev catalogue) get the same in-memory data in mock mode.
 */
import { defineMockOp } from "@/lib/api/core/ops";
import { mockProductsApi as m } from "./mock";
import { versionFrom } from "./mock-kit";
import { registerReferenceStandins } from "./reference";
import { registerProductFileSeeds } from "./file-seeds";
import type { DGInfoRead, ProductBoard, ProductPage } from "./types";
import { mockError } from "@/lib/api/core/mock";
import { mockHsReviewApi } from "./hs-review-mock";
import { notFoundBom } from "./mock-bom";

let done = false;

export function registerProductMockOps(): void {
  if (done) return;
  done = true;
  registerReferenceStandins();
  registerProductFileSeeds();
  defineMockOp("list_products", ({ query }) => (query?.group_by ? m.board({ ...query, group_by: query.group_by }) : m.list(query ?? {})) as Promise<ProductPage | ProductBoard>);
  defineMockOp("get_product", ({ path }) => m.get(path!.product_id));
  defineMockOp("create_product", ({ body }) => m.create(body!));
  defineMockOp("update_product", ({ path, body, ifMatch }) => m.update(path!.product_id, body!, versionFrom(ifMatch)));
  defineMockOp("delete_product", async ({ path, ifMatch }) => void (await m.archive(path!.product_id, versionFrom(ifMatch))));
  defineMockOp("restore_product", ({ path }) => m.restore(path!.product_id));
  defineMockOp("duplicate_product", ({ path, body }) => m.duplicate(path!.product_id, body!));
  defineMockOp("list_product_classifications", ({ path, query }) => m.classifications(path!.product_id, query?.date));
  defineMockOp("get_product_classification", ({ path, query }) => m.classification(path!.product_id, path!.country, query?.date));
  defineMockOp("put_product_classification", ({ path, body, ifMatch }) => m.saveClassification(path!.product_id, path!.country, body!, ifMatch ? versionFrom(ifMatch) : null));
  defineMockOp("get_hs_classification", async ({ path, query }) => {
    const overview = await mockHsReviewApi.overview(path!.product_id, query!.country);
    if (!overview) throw mockError(404, "Not found");
    return overview;
  });
  defineMockOp("create_hs_run", ({ path, body }) => mockHsReviewApi.run(path!.product_id, body!));
  defineMockOp("create_hs_decision", ({ path, body, ifMatch }) => mockHsReviewApi.decide(path!.product_id, body!, ifMatch ? versionFrom(ifMatch) : null));
  defineMockOp("get_dangerous_goods", async ({ path }) => {
    const dg = await m.dangerousGoods(path!.product_id);
    if (!dg) throw mockError(404, "No dangerous-goods details for this product.");
    return dg as DGInfoRead;
  });
  defineMockOp("put_dangerous_goods", ({ path, body }) => m.saveDangerousGoods(path!.product_id, body!));
  defineMockOp("get_product_units", ({ path }) => m.units(path!.product_id));
  defineMockOp("put_product_units", ({ path, body, ifMatch }) => m.saveUnits(path!.product_id, body!, versionFrom(ifMatch)));
  defineMockOp("list_product_packings", ({ path, query }) => m.packings(path!.product_id, query?.include_archived));
  defineMockOp("get_product_packing", ({ path }) => m.packing(path!.product_id, path!.packing_id));
  defineMockOp("create_product_packing", ({ path, body }) => m.createPacking(path!.product_id, body!));
  defineMockOp("update_product_packing", ({ path, body, ifMatch }) => m.updatePacking(path!.product_id, path!.packing_id, body!, versionFrom(ifMatch)));
  defineMockOp("delete_product_packing", async ({ path, ifMatch }) => void (await m.archivePacking(path!.product_id, path!.packing_id, versionFrom(ifMatch))));
  defineMockOp("list_product_specs", ({ path, query }) => m.specs(path!.product_id, query ?? {}));
  defineMockOp("get_product_spec", ({ path }) => m.spec(path!.product_id, path!.spec_id));
  defineMockOp("create_product_spec", ({ path, body }) => m.createSpec(path!.product_id, body!));
  defineMockOp("update_product_spec", ({ path, body, ifMatch }) => m.updateSpec(path!.product_id, path!.spec_id, body!, versionFrom(ifMatch)));
  defineMockOp("delete_product_spec", async ({ path, ifMatch }) => void (await m.deleteSpec(path!.product_id, path!.spec_id, versionFrom(ifMatch))));
  defineMockOp("list_product_suppliers", ({ path, query }) => m.suppliers(path!.product_id, query ?? {}));
  defineMockOp("create_product_supplier", ({ path, body }) => m.addSupplier(path!.product_id, body!));
  defineMockOp("update_product_supplier", ({ path, body, ifMatch }) => m.updateSupplier(path!.product_id, path!.product_supplier_id, body!, versionFrom(ifMatch)));
  defineMockOp("delete_product_supplier", async ({ path, ifMatch }) => void (await m.removeSupplier(path!.product_id, path!.product_supplier_id, versionFrom(ifMatch))));
  defineMockOp("get_product_price_history", ({ path, query }) => m.priceHistory(path!.product_id, query ?? {}));
  // Bill of materials (backend #644): the ETag is the active revision.
  defineMockOp("get_bom", async ({ path }) => (await m.bom(path!.product_id)) ?? notFoundBom());
  defineMockOp("put_bom", ({ path, body, ifMatch }) => m.saveBom(path!.product_id, body!, ifMatch ? versionFrom(ifMatch) : null));
  defineMockOp("delete_bom", async ({ path, ifMatch }) => void (await m.retireBom(path!.product_id, versionFrom(ifMatch))));
  defineMockOp("list_bom_revisions", ({ path }) => m.bomRevisions(path!.product_id));
}
