import { expect, it } from "vitest";
import { setCurrentDemo } from "@/lib/auth/demo";
import { reportsApi, resetReportsMock } from "../index";

it("links every order-book row to its original record", async () => {
  setCurrentDemo("demo_owner");
  try {
    resetReportsMock();
    const result = await reportsApi.run("order-book", { limit: 100 });
    expect(result.rows.length).toBeGreaterThan(0);
    expect(result.rows).toHaveLength(result.total_count);
    for (const row of result.rows) expect(row.href).toBe("/sales/orders/" + row.id.split(":")[0]);
  } finally {
    setCurrentDemo(null);
  }
});
