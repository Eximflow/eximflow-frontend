import { test } from "@playwright/test";
import { api, expect, signIn } from "./support";

/**
 * Purchase order preview (PO-03) on the real backend (FE #432). The owner's preview renders the document from
 * `POST /documents/generate/preview` and asks for it once; a viewer, whose role can't see supplier costs, gets
 * a 403 and a no-access state, not a failed load. Mock-mode twin: tests/e2e/purchasing.spec.ts.
 */
test.setTimeout(120_000);

async function firstOrder() {
  const found = await api("meridian", "owner").get("/orders/purchase-orders", { query: { limit: 20 } });
  const row = ("items" in found ? found.items : []).find((o) => o.status !== "draft");
  if (!row) throw new Error("The demo seed has no issued purchase order to preview");
  return row;
}

test("the backend renders the owner's purchase order preview, and refuses a viewer", async () => {
  const order = await firstOrder();
  const body = { type: "SUPPLIER_PO", purchase_order_id: order.id, doc_date: new Date().toISOString().slice(0, 10), template_id: null, ai_assist: false };
  const owner = await api("meridian", "owner").raw<string>("POST", "/documents/generate/preview", { body });
  expect(owner.status, `owner preview answered ${owner.status}: ${JSON.stringify(owner.body).slice(0, 600)}`).toBe(200);
  expect(String(owner.body)).toContain("<html");
  const viewer = await api("meridian", "viewer").raw("POST", "/documents/generate/preview", { body });
  expect(viewer.status).toBe(403);
});

test("the owner's preview page shows the document and asks for it once", async ({ page }) => {
  const order = await firstOrder();
  const posts: number[] = [];
  const failed: string[] = [];
  page.on("request", (r) => r.method() === "POST" && r.url().includes("/documents/generate/preview") && posts.push(1));
  page.on("requestfailed", (r) => r.url().includes("/documents/generate/preview") && r.failure()?.errorText !== "net::ERR_ABORTED" && failed.push(r.failure()?.errorText ?? "failed"));
  await signIn(page, { workspace: "meridian", person: "owner" });
  await page.goto(`/purchasing/orders/${order.id}/preview`);
  await expect(page.locator("iframe").filter({ visible: true }).first()).toBeVisible();
  // "Up to date" shows once the debounced key has settled and nothing is in flight: a late second request would have started by now.
  await expect(page.getByText("Preview up to date", { exact: true }).filter({ visible: true }).first()).toBeVisible();
  expect(failed).toEqual([]);
  expect(posts).toHaveLength(1);
});

test("a viewer's preview page says they have no access, not that it failed", async ({ page }) => {
  const order = await firstOrder();
  await signIn(page, { workspace: "meridian", person: "viewer" });
  await page.goto(`/purchasing/orders/${order.id}/preview`);
  await expect(page.getByText("You don't have access to this").filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText("Your role can't see costs and margins.").filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText("This didn't load")).toHaveCount(0);
});
