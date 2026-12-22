import { test, type Page } from "@playwright/test";
import { api, expect, expectToast, signIn, uniq } from "./support";

/**
 * HS code review on the real backend (PRD-03b): choosing a code by hand with a reason, the decision history, and a code
 * that is not in force. Needs a backend with AI_HS_CLASSIFICATION_ENABLED=true; with it off the panel must be absent.
 * The AI's own suggestions are tested only with E2E_HS_LIVE_AI=1, against a backend with a real model.
 */
const owner = api("meridian", "owner");

interface Overview {
  classification: { export_tariff: { code: string } | null } | null;
  decisions: { outcome: string; code: string | null; reason: string | null }[];
}

async function arrangeProduct(name: string, description?: string): Promise<string> {
  const res = await owner.raw<{ id: string }>("POST", "/products", {
    body: { name: uniq(name), sku: uniq("HS").replace(/\s/g, "-"), category: "other", unit: "KGM", description },
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.id;
}

const overview = (id: string) => owner.raw<Overview>("GET", `/products/${id}/hs-classification`, { query: { country: "IN" } });

async function open(page: Page, id: string) {
  await signIn(page, { workspace: "meridian", person: "owner" });
  await page.goto(`/products/${id}?tab=classification`);
  await expect(page.locator("main h1").first()).toBeAttached();
}

const panel = (page: Page) => page.getByRole("region", { name: /HS code suggestion/ });

/** The picker takes a listed line only: typed text by itself is not a choice. */
async function pickCode(page: Page, code: string, shown: RegExp) {
  await page.getByRole("dialog").getByRole("combobox", { name: /export code/i }).fill(code);
  await page.getByRole("option", { name: shown }).first().click();
}

test("the panel is absent while the feature is off", async ({ page }) => {
  const id = await arrangeProduct("Frozen shrimp");
  test.skip((await overview(id)).status !== 404, "HS classification is on for this backend");
  const refused = page.waitForResponse((r) => r.url().includes("/hs-classification") && r.request().method() === "GET");
  await open(page, id);
  expect((await refused).status()).toBe(404);
  await expect(page.getByRole("tab", { name: "Classification", selected: true })).toBeVisible();
  await expect(page.getByText("Classification by country")).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
});

test("a person chooses a code by hand, and it is kept in the history", async ({ page }) => {
  const id = await arrangeProduct("Frozen shrimp");
  test.skip((await overview(id)).status === 404, "HS classification is off for this backend");
  await open(page, id);
  await panel(page).getByRole("button", { name: "Choose another code" }).click();
  const dialog = page.getByRole("dialog");
  await pickCode(page, "03061740", /0306\.?17\.?40/);
  await dialog.getByLabel(/^Reason/).fill("Species confirmed on the packing list");
  await dialog.getByRole("button", { name: "Save this code" }).click();
  await expectToast(page, /0306\.?17\.?40 saved/);
  await expect(panel(page).getByTestId("hs-saved-code")).toContainText("black tiger");
  const { body } = await overview(id);
  expect(body.classification?.export_tariff?.code).toBe("03061740");
  expect(body.decisions.map((d) => [d.outcome, d.code])).toEqual([["corrected", "03061740"]]);
});

test("a code that is not in force is refused and nothing is saved", async ({ page }) => {
  const id = await arrangeProduct("Basmati rice");
  test.skip((await overview(id)).status === 404, "HS classification is off for this backend");
  await open(page, id);
  await panel(page).getByRole("button", { name: "Choose another code" }).click();
  const dialog = page.getByRole("dialog");
  await pickCode(page, "10063020", /1006\.?30\.?20/);
  await dialog.getByLabel(/^Reason/).fill("Old basmati code");
  await dialog.getByRole("button", { name: "Save this code" }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  const { body } = await overview(id);
  expect(body.classification?.export_tariff ?? null).toBeNull();
  expect(body.decisions).toEqual([]);
});

test("a suggestion is asked for, answered and approved", async ({ page }) => {
  test.skip(process.env.E2E_HS_LIVE_AI !== "1", "Needs a real model (E2E_HS_LIVE_AI=1)");
  test.setTimeout(150_000);
  const id = await arrangeProduct("Frozen shrimp", "Headless shell-on, raw");
  await open(page, id);
  await panel(page).getByRole("button", { name: "Suggest HS code" }).click();
  await expect(panel(page).getByText("One question first")).toBeVisible({ timeout: 100_000 });
  expect((await overview(id)).body.classification?.export_tariff ?? null).toBeNull();
  await panel(page).getByRole("button", { name: /vannamei/i }).or(panel(page).getByRole("radio", { name: /vannamei/i })).first().click();
  const approve = panel(page).getByRole("button", { name: /Approve code 0306\.?17\.?20/ });
  await expect(approve).toBeVisible({ timeout: 100_000 });
  await page.screenshot({ path: test.info().outputPath("options.png"), fullPage: true });
  await approve.click();
  await expectToast(page, /approved/);
  expect((await overview(id)).body.classification?.export_tariff?.code).toBe("03061720");
});
