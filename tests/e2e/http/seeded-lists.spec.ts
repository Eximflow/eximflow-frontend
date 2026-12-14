import { test } from "@playwright/test";
import { api, expect, signIn, type Person } from "./support";

/**
 * The seeded buying_stock rows (lots, goods receipts, supplier bills) render on their list pages against the real
 * backend: the cells read the backend's own shape, and nothing asks for the retired `/warehouses`.
 */
type Row = Record<string, unknown>;
const rowsOf = (found: unknown): Row[] => (found && typeof found === "object" && "items" in found ? ((found as { items: Row[] }).items ?? []) : []);

for (const person of ["owner", "viewer"] as Person[]) {
  test.describe(`as the demo ${person}`, () => {
    test.beforeEach(async ({ page }) => {
      await signIn(page, { workspace: "meridian", person });
    });

    test("/stock lists the seeded lots", async ({ page }) => {
      const requests: string[] = [];
      page.on("request", (r) => requests.push(new URL(r.url()).pathname));
      const lots = rowsOf(await api("meridian", person).get("/lots", { query: { with_stock: true, limit: 200 } }));
      expect(lots.length).toBeGreaterThan(0);
      await page.goto("/stock?by=lot");
      await expect(page.getByRole("heading", { level: 1, name: "Stock" })).toBeVisible();
      await expect(page.getByText(String(lots[0].ref), { exact: true }).first()).toBeVisible();
      await expect(page.getByText("This didn't load")).toHaveCount(0);
      expect(requests.filter((p) => p.endsWith("/warehouses"))).toEqual([]);
    });

    test("/purchasing/receipts lists the seeded goods receipts", async ({ page }) => {
      const requests: string[] = [];
      page.on("request", (r) => requests.push(new URL(r.url()).pathname));
      const receipts = rowsOf(await api("meridian", person).get("/goods-receipts", { query: { limit: 50 } }));
      expect(receipts.length).toBeGreaterThan(0);
      await page.goto("/purchasing/receipts");
      await expect(page.getByRole("heading", { level: 1, name: "Goods receipts" })).toBeVisible();
      await expect(page.getByText(String(receipts[0].ref), { exact: true }).first()).toBeVisible();
      await expect(page.getByText("This didn't load")).toHaveCount(0);
      expect(requests.filter((p) => p.endsWith("/warehouses"))).toEqual([]);
    });

    test("/payments/costs lists the seeded vendor bills", async ({ page }) => {
      // The backend hides what we pay suppliers from the viewer role (403 costs_hidden): the page shows no access, not a crash.
      if (person === "viewer") {
        const denied = await api("meridian", person).raw("GET", "/vendor-bills", { query: { limit: 100 } });
        expect(denied.status).toBe(403);
        await page.goto("/payments/costs");
        await expect(page.getByRole("heading", { level: 1, name: "Your role can’t open this page" })).toBeVisible();
        await expect(page.getByText("This didn't load")).toHaveCount(0);
        return;
      }
      // Both segments share the page. Check each against its own API result.
      const bills = rowsOf(await api("meridian", person).get("/vendor-bills", { query: { kind: "service", limit: 100 } }));
      await page.goto("/payments/costs");
      await expect(page.getByRole("heading", { level: 1, name: "Costs and vendor bills" })).toBeVisible();
      if (bills.length) await expect(page.getByText(String(bills[0].supplier_bill_number), { exact: true }).first()).toBeVisible();
      else await expect(page.getByText("No vendor bills yet", { exact: true }).filter({ visible: true }).first()).toBeVisible();
      const goods = rowsOf(await api("meridian", person).get("/vendor-bills", { query: { kind: "goods", limit: 100 } }));
      expect(goods.length).toBeGreaterThan(0);
      const supplier = page.getByRole("tab", { name: "Supplier bills" });
      await supplier.click();
      await expect(supplier).toHaveAttribute("aria-selected", "true");
      await expect(page.getByText(String(goods[0].supplier_bill_number), { exact: true }).first()).toBeVisible();
      await expect(page.getByText("This didn't load")).toHaveCount(0);
    });
  });
}
