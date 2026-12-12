import { expect, test } from "@playwright/test";

/**
 * Bank guarantees (GTE-01 register, GTE-02 record) in mock mode: the register with countdown tones and the
 * "Expiring within 30 days" filter, the record's terms, linked record and events, a reduction with If-Match, and
 * cancelling with a reason. Desktop and phone.
 */
test.describe("bank guarantees", () => {
  test("the register lists guarantees with countdowns and filters the ones expiring soon", async ({ page }) => {
    await page.goto("/guarantees");
    await expect(page.getByText("BG-ADV-0007").first()).toBeVisible();
    await expect(page.getByText("BG-BID-0005").first()).toBeVisible();
    await page.getByRole("button", { name: /Expiring within 30 days/ }).click();
    await expect(page.getByText("BG-ADV-0007")).toHaveCount(0);
    await expect(page.getByText("BG-BID-0005").first()).toBeVisible();
  });

  test("a reduction lowers the current amount and cancelling asks for a reason", async ({ page }) => {
    await page.goto("/guarantees");
    await page.getByText("BG-ADV-0007").first().click();
    await expect(page).toHaveURL(/\/guarantees\//);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Advance payment");
    await page.getByRole("button", { name: "Add event" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Add event" });
    await dialog.getByRole("combobox", { name: /Event/ }).click();
    await page.getByRole("option", { name: "Reduction" }).click();
    await dialog.getByRole("textbox", { name: /New amount/ }).fill("15000");
    await dialog.getByRole("button", { name: "Record event" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText("Reduced").first()).toBeVisible();
    await expect(page.getByText(/15,000/).first()).toBeVisible();
    // On a phone the cancel action sits in the more menu.
    const direct = page.getByRole("button", { name: "Cancel guarantee" });
    if (!(await direct.first().isVisible())) {
      await page.getByRole("button", { name: "More actions" }).first().click();
      await page.getByRole("menuitem", { name: "Cancel guarantee" }).click();
    } else {
      await direct.first().click();
    }
    const cancel = page.getByRole("dialog", { name: "Cancel guarantee" });
    await cancel.getByRole("button", { name: "Cancel guarantee" }).click();
    await expect(cancel.getByText("Say why.")).toBeVisible();
    await cancel.getByRole("textbox", { name: /Reason/ }).fill("Order cancelled");
    await cancel.getByRole("button", { name: "Cancel guarantee" }).click();
    await expect(cancel).toHaveCount(0);
    await expect(page.getByText("Cancelled").first()).toBeVisible();
  });

  // Mock state lives in the page's memory, so each test starts from the seeded guarantees (no cleanup needed).
  test("a draft's terms are edited", async ({ page }) => {
    await page.goto("/guarantees");
    await page.getByText("BG-CUS-0001").first().click();
    await expect(page).toHaveURL(/\/guarantees\//);
    await page.getByRole("button", { name: "Edit terms", exact: true }).filter({ visible: true }).first().click();
    const drawer = page.getByRole("dialog", { name: "Edit terms", exact: true });
    await expect(drawer.getByRole("textbox", { name: /Amount/ })).toBeEnabled();
    const amount = drawer.getByRole("textbox", { name: /Amount/ });
    await amount.fill("300000");
    await drawer.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(drawer).toHaveCount(0);
    await expect(page.getByText(/3,00,000/).first()).toBeVisible();
  });

  test("an active guarantee keeps its amount fixed", async ({ page }) => {
    await page.goto("/guarantees");
    await page.getByText("BG-ADV-0007").first().click();
    await page.getByRole("button", { name: "Edit terms", exact: true }).filter({ visible: true }).first().click();
    const active = page.getByRole("dialog", { name: "Edit terms", exact: true });
    await expect(active.getByRole("textbox", { name: /Amount/ })).toBeDisabled();
    await expect(active.getByText(/fixed once a guarantee is active/)).toBeVisible();
  });
});
