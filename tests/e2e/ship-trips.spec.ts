import { expect, test, type Page } from "@playwright/test";

/**
 * SHP-18 inland trips on the plan tab (SHP-03a), mock mode: add a pre-carriage trip, dispatch it (the India pack
 * asks for the e-way bill first), move it to in transit and delivered. Mock state lives in the page, so the test
 * starts from the synthetic fixtures (EXP-0415 has no trips).
 */

async function openPlan(page: Page, ref: string) {
  await page.goto(`/shipments/${ref}`);
  await expect(page.getByRole("heading", { level: 1, name: ref })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "Inland transport" })).toBeVisible();
}

test.describe("SHP-18 Inland trips", () => {
  test("EXP-0415: create, dispatch, deliver", async ({ page }) => {
    await openPlan(page, "EXP-0415");
    const section = page.locator("section", { has: page.getByRole("heading", { name: "Inland transport" }) });
    await expect(section.getByText("No inland trips yet")).toBeVisible();

    // Create: a new trip is always planned.
    await section.getByRole("button", { name: "Add trip" }).click();
    const dialog = page.getByRole("dialog", { name: "Add inland trip" });
    await expect(dialog.getByRole("combobox", { name: /Status/ })).toHaveCount(0);
    await dialog.getByRole("textbox", { name: "Transporter name" }).fill("Synthetic Roadways");
    await dialog.getByRole("textbox", { name: /^From/ }).fill("Synthetic warehouse");
    await dialog.getByRole("textbox", { name: /^To/ }).fill("Mundra terminal");
    await dialog.getByRole("button", { name: "Add trip" }).click();
    await expect(page.getByText("Trip added")).toBeVisible();
    const row = section.locator("li", { hasText: "Mundra terminal" });
    await expect(row).toContainText("Synthetic Roadways");
    await expect(row).toContainText("Planned");

    // Dispatch: the e-way bill is asked for before the truck leaves; only valid next statuses are offered.
    await row.getByRole("button", { name: "Edit" }).click();
    const edit = page.getByRole("dialog", { name: "Edit inland trip" });
    await edit.getByRole("combobox", { name: /Status/ }).click();
    await expect(page.getByRole("option")).toHaveText(["Planned", "Dispatched", "In transit", "Delivered", "Cancelled"]);
    await page.getByRole("option", { name: "Dispatched" }).click();
    await edit.getByRole("button", { name: "Save trip" }).click();
    await expect(edit.getByText(/E-way bill is needed before the truck leaves/).first()).toBeVisible();
    await edit.getByRole("textbox", { name: "E-way bill number" }).fill("331000000777");
    await edit.getByRole("button", { name: "Save trip" }).click();
    await expect(page.getByText("Trip saved")).toBeVisible();
    await expect(row).toContainText("Dispatched");

    // Deliver: in transit, then delivered, from the quick buttons.
    await row.getByRole("button", { name: "Mark In transit" }).click();
    await expect(row).toContainText("In transit");
    await row.getByRole("button", { name: "Mark Delivered" }).click();
    await expect(row).toContainText("Delivered");
    await expect(row.getByRole("button", { name: /^Mark / })).toHaveCount(0);
  });
});
