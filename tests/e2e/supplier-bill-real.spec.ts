import { expect, test, type Page } from "@playwright/test";

/**
 * Supplier bills (#14): CST-01 "Supplier bills" segment, CST-02 the supplier bill, PO-02 Bills tab. Mock mode:
 * the typed operations answer from the synthetic workspace. Shipment costs keep their own mock (E09).
 */

const po = (n: number) => `00000041-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;

test.describe("Supplier bills (CST-01, CST-02, PO-02)", () => {
  test("CST-01 has two segments: supplier bills on the real list, shipment costs unchanged", async ({ page }) => {
    await page.goto("/payments/costs?segment=supplier");
    await expect(page.getByRole("tab", { name: "Supplier bills" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByText("NB-8812").first()).toBeVisible();
    await expect(page.getByText("CW-2291").first()).toBeVisible();

    await page.getByRole("tab", { name: "Shipment costs" }).click();
    await expect(page.getByRole("tab", { name: "Shipment costs" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("button", { name: "Add vendor bill" }).first()).toBeVisible();
    await expect(page.getByText("NB-8812")).toHaveCount(0);
  });

  test("a supplier bill opens with its match, lines and issues; a mismatch is approved only with a reason", async ({ page }) => {
    test.skip(isPhone(page), "desktop flow");
    await page.goto("/payments/costs?segment=supplier");
    await page.getByText("CW-2291").first().click();
    const drawer = page.getByRole("dialog", { name: /VB-26-/ });
    await expect(drawer.getByText("Mismatch").first()).toBeVisible();
    await expect(drawer.getByText("More than ordered").first()).toBeVisible();

    await drawer.getByRole("button", { name: "Re-match" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Match re-run" }).first()).toBeVisible();

    await drawer.getByRole("button", { name: "Approve anyway" }).click();
    const reason = page.getByRole("dialog", { name: /despite the mismatch/ });
    await reason.getByRole("button", { name: "Approve anyway" }).click();
    await expect(reason.getByText("Give a reason.")).toBeVisible();
    await reason.getByLabel(/Reason/).fill("Mill agreed the extra metres");
    await reason.getByRole("button", { name: "Approve anyway" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Bill approved" }).first()).toBeVisible();
  });

  test("a bill is created from a purchase order with its lines pre-filled, then approved", async ({ page }) => {
    test.skip(isPhone(page), "desktop flow");
    await page.goto(`/payments/costs?segment=supplier&new=1&po=${po(6)}`);
    const dialog = page.getByRole("dialog", { name: "Add supplier bill" });
    await expect(dialog.getByLabel("Quantity")).toHaveValue("1000");
    await expect(dialog.getByLabel("Unit price")).toHaveValue("6.85");
    await dialog.getByLabel(/Supplier bill no\./).fill("E2E-SB-1");
    await dialog.getByRole("button", { name: "Add bill" }).click();
    await expect(dialog).toBeHidden();

    const drawer = page.getByRole("dialog", { name: /VB-26-/ });
    await expect(drawer.getByText("E2E-SB-1")).toBeVisible();
    await expect(drawer.getByText("Matched").first()).toBeVisible();
    await drawer.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Bill approved" }).first()).toBeVisible();
  });

  test("PO-02 Bills tab lists the order's bills and opens CST-02", async ({ page }) => {
    await page.goto(`/purchasing/orders/${po(6)}`);
    await page.getByRole("tab", { name: /^Bills/ }).click();
    const link = page.getByRole("link", { name: /^Open bill VB-26-/ }).first();
    await expect(link).toBeVisible();
    await link.click();
    await expect(page).toHaveURL(/\/payments\/costs\?segment=supplier&id=/);
    await expect(page.getByRole("dialog", { name: /VB-26-/ })).toBeVisible();
  });
});
