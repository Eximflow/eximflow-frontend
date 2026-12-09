import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api/core/errors";
import { setCurrentDemo } from "@/lib/auth/demo";
import { savedViewsStore } from "@/lib/api/saved-views";
import { etagFor } from "@/lib/api/core/etag";
import { reportsApi, resetReportsMock, defaultViewState, reportDefinition } from "../index";

const ob = reportDefinition("order-book")!;

beforeEach(() => {
  setCurrentDemo("demo_owner");
  resetReportsMock();
});
afterEach(() => setCurrentDemo(null));

describe("saved report views: the store holds the new contract shape", () => {
  it("keeps sort, columns and display as fields of the view, not inside filters", async () => {
    const state = { ...defaultViewState(ob), filters: { delayed: true }, group_by: "buyer", sort: "-balance_value_base", columns: ["order", "buyer"], show: "table" as const };
    const v = await reportsApi.createView("order-book", { name: "Late by buyer", scope: "user", state });
    const row = savedViewsStore.get(v.id);
    expect(row.page).toBe("report:order-book");
    expect(row.sort).toBe("-balance_value_base");
    expect(row.columns).toEqual(["order", "buyer"]);
    expect(row.display).toMatchObject({ show: "table" });
    expect(row.filters).toEqual({ rf: { delayed: true } });
    expect(v.state).toMatchObject({ sort: "-balance_value_base", columns: ["order", "buyer"], show: "table", group_by: "buyer" });
  });

  it("files ageing views under the backend page and a default sort is stored as null", async () => {
    const ageing = reportDefinition("ageing")!;
    const v = await reportsApi.createView("ageing", { name: "Default", scope: "user", state: { ...defaultViewState(ageing), sort: ageing.default_sort } });
    expect(savedViewsStore.get(v.id).page).toBe("report:receivables-ageing");
    expect(savedViewsStore.get(v.id).sort).toBeNull();
    expect((await reportsApi.listViews("ageing")).map((x) => x.id)).toContain(v.id);
  });

  it("an explicit null on update clears sort and columns", async () => {
    const v = await reportsApi.createView("order-book", { name: "X", scope: "user", state: { ...defaultViewState(ob), sort: "-balance_value_base", columns: ["order"] } });
    expect(savedViewsStore.get(v.id).columns).toEqual(["order"]);
    await reportsApi.updateView("order-book", v.id, { state: { ...defaultViewState(ob), group_by: null } }, etagFor(v.version));
    const row = savedViewsStore.get(v.id);
    expect(row.sort).toBeNull();
    expect(row.columns).toBeNull();
  });

  it("refuses amount or cost columns and sorts in a team view, but not a personal one", async () => {
    const withCost = { ...defaultViewState(ob), columns: ["order", "unit_cost"] };
    const e = await reportsApi.createView("order-book", { name: "T", scope: "team", state: withCost }).catch((x) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect((e as ApiError).code).toBe("unknown_column");
    const s = await reportsApi.createView("order-book", { name: "T2", scope: "team", state: { ...defaultViewState(ob), sort: "-margin_pct" } }).catch((x) => x);
    expect((s as ApiError).code).toBe("unknown_sort");
    await expect(reportsApi.createView("order-book", { name: "Mine", scope: "user", state: withCost })).resolves.toMatchObject({ scope: "user" });
  });
});

describe("groups_only in the mock", () => {
  it("returns groups and totals without rows; needs a group_by", async () => {
    const r = await reportsApi.run("order-book", { group_by: "buyer", groups_only: true });
    expect(r.rows).toEqual([]);
    expect(r.groups.length).toBeGreaterThan(0);
    const e = await reportsApi.run("order-book", { group_by: null, groups_only: true }).catch((x) => x);
    expect((e as ApiError).code).toBe("group_by_required");
  });
});
