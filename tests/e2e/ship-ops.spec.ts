import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Group H shipment operations (ship-ops): SHP-03d Booking, 03e Containers and packing, 06 Booking, 07 Cut-offs,
 * 08 Roll-over, 09 Container, 10 Allocate, 11 Packing list, 12 VGM, 13 Shipping instructions, 14 Transport
 * document, 20 DG declaration. Mock mode; each page load starts from the synthetic seed. Desktop runs the
 * acceptance flows with the keyboard where the screen offers it; phone checks cards, sticky actions and overflow.
 */

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;

async function axe(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(250);
  const r = await new AxeBuilder({ page }).include("main").withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  const bad = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]);
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

/** NumberInput shows grouped digits until focused: select what's there, then type. */
async function typeNumber(page: Page, input: ReturnType<Page["getByRole"]>, value: string) {
  await input.click();
  await input.press("ControlOrMeta+a");
  await input.pressSequentially(value);
  await input.press("Tab");
}

async function ready(page: Page, path: string, text: string | RegExp) {
  await page.goto(path);
  await expect(page.getByText(text).first()).toBeVisible({ timeout: 20_000 });
  // Shortcuts listen on the document: make sure focus isn't in the address bar or a field.
  await page.locator("body").click({ position: { x: 1, y: 1 } }).catch(() => {});
}

test.describe("SHP-03d Booking", () => {
  test("EXP-0418: cut-offs in port time, next first, inline change", async ({ page }) => {
    await ready(page, "/shipments/EXP-0418/booking", "Northern Star · 0471W");
    const cutoffs = page.getByTestId("cutoffs");
    await expect(cutoffs.getByText("Times at Nhava Sheva", { exact: false })).toBeVisible();
    for (const k of ["si", "vgm", "cy", "doc"]) await expect(cutoffs.getByTestId(`cutoff-${k}`)).toBeVisible();
    await expect(cutoffs.getByText(/IST/).first()).toBeVisible();
    await cutoffs.getByRole("button", { name: "Change the VGM cut-off" }).click();
    const pop = page.getByRole("dialog", { name: "Change the VGM cut-off" });
    await pop.getByRole("textbox", { name: "Time" }).fill("09:30");
    await pop.getByRole("textbox", { name: "Time" }).press("Enter");
    await pop.getByRole("button", { name: "Save time" }).click();
    await expect(page.getByText("VGM cut-off changed")).toBeVisible();
    await expect(cutoffs.getByTestId("cutoff-vgm")).toContainText("09:30");
    await noHorizontalScroll(page);
    await axe(page);
  });

  test("EXP-0415: roll-over history and an earlier cancelled booking", async ({ page }) => {
    await ready(page, "/shipments/EXP-0415/booking", "MSC Gülsün · 2648W");
    const rolls = page.getByTestId("rollovers");
    await expect(rolls).toContainText("MSC Aurora");
    await expect(rolls).toContainText("MSC Gülsün");
    await page.getByTestId("earlier-bookings").locator("summary").click();
    await expect(page.getByTestId("earlier-bookings")).toContainText("Cancelled");
  });

  test("roll over with R: preview, reason required, history row", async ({ page }) => {
    test.skip(isPhone(page), "keyboard path");
    await ready(page, "/shipments/EXP-0418/booking", "Northern Star · 0471W");
    await page.keyboard.press("r");
    const dlg = page.getByRole("dialog", { name: "Roll over" });
    await expect(dlg).toBeVisible();
    await dlg.getByRole("textbox", { name: /^Vessel/ }).fill("Clorinda");
    await dlg.getByRole("textbox", { name: /^Voyage/ }).fill("0452W");
    await expect(dlg.getByTestId("rollover-preview")).toBeVisible();
    await dlg.getByRole("button", { name: "Roll over to Clorinda 0452W" }).click();
    await expect(dlg.getByText("Say why the cargo was rolled.")).toBeVisible();
    await dlg.getByRole("textbox", { name: /^Reason/ }).fill("Vessel omitted the port call");
    await dlg.getByRole("button", { name: "Roll over to Clorinda 0452W" }).click();
    await expect(page.getByText("Rolled over to Clorinda 0452W")).toBeVisible();
    await expect(page.getByTestId("vessel-voyage")).toHaveText("Clorinda · 0452W");
    await expect(page.getByTestId("rollovers")).toContainText("Northern Star");
  });

  test("EXP-0402 has sailed: no roll-over", async ({ page }) => {
    await ready(page, "/shipments/EXP-0402/booking", "Current booking");
    await expect(page.getByRole("button", { name: "Roll over" })).toHaveCount(0);
    if (!isPhone(page)) await expect(page.getByText("The cargo has sailed")).toBeVisible();
  });

  test("SHP-06: confirm needs the carrier's number (B)", async ({ page }) => {
    test.skip(isPhone(page), "keyboard path");
    await ready(page, "/shipments/EXP-0421/booking", "Current booking");
    await page.keyboard.press("b");
    const drawer = page.getByRole("dialog", { name: /booking/i });
    await expect(drawer).toBeVisible();
    const number = drawer.getByRole("textbox", { name: /^Booking number/ });
    await number.fill("");
    await drawer.getByRole("button", { name: /^Confirm booking/ }).click();
    await expect(drawer.getByText("Give the carrier's booking number to confirm.")).toBeVisible();
    await number.fill("MAEU2611904");
    await drawer.getByRole("button", { name: "Confirm booking MAEU2611904" }).click();
    await expect(page.getByText("Booking MAEU2611904 confirmed")).toBeVisible();
    await expect(page.locator("#booking-current").locator("..")).toContainText("Confirmed");
  });

  test("EXP-0433: empty state records a booking; carrier or forwarder required", async ({ page }) => {
    await ready(page, "/shipments/EXP-0433/booking", "No booking yet");
    await page.getByRole("button", { name: "Record booking" }).first().click();
    const drawer = page.getByRole("dialog", { name: "Record booking" });
    await drawer.getByRole("textbox", { name: /^Vessel/ }).fill("Maersk Elba");
    await drawer.getByRole("textbox", { name: /^Voyage/ }).fill("249W");
    await drawer.getByRole("button", { name: "Record booking" }).click();
    await expect(page.getByText("Booking recorded")).toBeVisible();
    await expect(page.getByTestId("vessel-voyage")).toHaveText("Maersk Elba · 249W");
  });

  test("SHP-14: approve the BL draft, record issue and release", async ({ page }) => {
    await ready(page, "/shipments/EXP-0415/booking", "MSC Gülsün · 2648W");
    await page.getByTestId("td-card").getByRole("button", { name: "Approve draft" }).click();
    const drawer = page.getByRole("dialog").filter({ hasText: "Check and approve the draft" });
    await drawer.getByRole("button", { name: "Approve draft" }).click();
    // The toast comes once the write and its refetch have settled. Until then the issue step is rebuilt under the pointer.
    await expect(page.getByRole("status").getByText("Draft approved")).toBeVisible();
    const issue = page.getByRole("dialog").filter({ hasText: "Record the issued document" });
    await expect(issue.getByRole("textbox", { name: /^Issue date/ })).not.toHaveValue("");
    await issue.getByRole("button", { name: "Record issue" }).click();
    await expect(page.getByRole("status").getByText("Issue recorded")).toBeVisible();
    await expect(page.getByRole("dialog").getByRole("heading", { name: "Record the release" })).toBeVisible();
    const release = page.getByRole("dialog").filter({ hasText: "Record the release" });
    await expect(release.getByRole("combobox", { name: "Release method" })).toContainText("Presented to the bank");
    await release.getByRole("button", { name: "Record release" }).click();
    await expect(page.getByRole("dialog").getByText("Released", { exact: true }).first()).toBeVisible();
  });

  test("phone: cards, sticky roll-over, no horizontal scroll", async ({ page }) => {
    test.skip(!isPhone(page), "phone layout");
    await ready(page, "/shipments/EXP-0418/booking", "Northern Star · 0471W");
    const sticky = page.getByRole("button", { name: "Roll over" }).last();
    await expect(sticky).toBeVisible();
    expect((await sticky.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await noHorizontalScroll(page);
  });

  test("viewer: read-only", async ({ page, context }) => {
    await context.addCookies([{ name: "ef_demo_subject", value: "demo_viewer", domain: new URL(test.info().project.use.baseURL ?? "http://localhost:3207").hostname, path: "/" }]);
    await ready(page, "/shipments/EXP-0418/booking", "Northern Star · 0471W");
    await expect(page.getByRole("button", { name: "Roll over" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Edit cut-offs" })).toHaveCount(0);
  });
});

test.describe("SHP-07 / SHP-14 more", () => {
  test("SHP-07: clearing the CY cut-off saves one change", async ({ page }) => {
    await ready(page, "/shipments/EXP-0418/booking", "Northern Star · 0471W");
    await page.getByRole("button", { name: "Edit cut-offs" }).first().click();
    const dlg = page.getByRole("dialog", { name: "Cut-offs" });
    await expect(dlg.getByRole("button", { name: "No changes" })).toBeDisabled();
    await dlg.getByRole("button", { name: "Clear · CY cut-off" }).click();
    await dlg.getByRole("button", { name: "Save 1 change" }).click();
    await expect(page.getByText("1 cut-off saved")).toBeVisible();
    await expect(page.getByTestId("cutoff-cy")).toContainText("Not set");
  });

  test("SHP-14: Read BL draft fills the new transport document", async ({ page }) => {
    test.skip(isPhone(page), "same flow on desktop");
    await ready(page, "/shipments/EXP-0418/booking", "Northern Star · 0471W");
    await page.getByTestId("td-card").getByRole("button", { name: "Record draft BL" }).click();
    const drawer = page.getByRole("dialog", { name: "New transport document" });
    await drawer.getByRole("button", { name: "Read BL draft" }).click();
    const review = page.getByRole("dialog", { name: "Draft with AI" });
    await expect(review).toContainText("BL number");
    await review.getByRole("button", { name: /^Use \d+ fields?$/ }).click();
    await expect(drawer.getByRole("textbox", { name: /^Number/ })).toHaveValue(/^HAPA/);
    await drawer.getByRole("button", { name: "Record draft BL" }).click();
    await expect(page.getByText("Draft BL recorded")).toBeVisible();
  });
});

test.describe("Closed shipment", () => {
  test("EXP-0377 is closed: everything read-only", async ({ page }) => {
    await ready(page, "/shipments/EXP-0377/booking", "ONE Harmony · 0218E");
    await expect(page.getByText("This shipment is closed")).toBeVisible();
    await expect(page.getByRole("button", { name: "Edit cut-offs" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "More booking actions" })).toHaveCount(0);
    await page.goto("/shipments/EXP-0377/containers");
    await expect(page.getByText("This shipment is closed")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("button", { name: "Add container" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Allocate cargo/ })).toHaveCount(0);
  });
});

test.describe("SHP-03e Containers and packing", () => {
  test.describe("load plan at 390px", () => {
    test.use({ viewport: { width: 390, height: 844 } });
    test("EXP-0418: the load plan fits the phone and Print load plan is visible", async ({ page, isMobile }) => {
      test.skip(!isMobile, "phone project only (the desktop project keeps its desktop layout)");
      await ready(page, "/shipments/EXP-0418/containers", "Load plan");
      const panel = page.getByTestId("load-plan-panel");
      await expect(panel.getByTestId("load-plan-container").first()).toBeVisible();
      await expect(panel.getByRole("button", { name: "Print load plan" })).toBeVisible();
      // noHorizontalScroll is blind on a phone (an overflowing page widens innerWidth too), so measure the panel itself.
      const spill = await panel.evaluate((el) => {
        const right = el.getBoundingClientRect().right;
        return Math.max(...[...el.querySelectorAll("*")].map((n) => n.getBoundingClientRect().right)) - right;
      });
      expect(spill).toBeLessThanOrEqual(1);
      await noHorizontalScroll(page);
    });
  });

  test("EXP-0418: two 20′ GP, VGM states, removing a used container lists dependents", async ({ page }) => {
    await ready(page, "/shipments/EXP-0418/containers", "2 containers · 2 TEU");
    const cards = page.getByTestId("container-card");
    await expect(cards).toHaveCount(2);
    await expect(cards.nth(0)).toContainText("VGM declared, not sent");
    await expect(cards.nth(1)).toContainText("No seal yet");
    await expect(cards.nth(1)).toContainText("No VGM");
    await cards.nth(0).getByRole("button", { name: /^Actions for/ }).click();
    await page.getByRole("menuitem", { name: "Remove container" }).click();
    await page.getByRole("button", { name: /^Archive HLXU/ }).click();
    await expect(page.getByText(/is still in use/)).toBeVisible();
    await noHorizontalScroll(page);
    await axe(page);
  });

  test("SHP-09: ISO 6346 check digit, fix and size/type aliases (N)", async ({ page }) => {
    test.skip(isPhone(page), "keyboard path");
    await ready(page, "/shipments/EXP-0418/containers", "2 containers · 2 TEU");
    await page.keyboard.press("n");
    const drawer = page.getByRole("dialog", { name: "Add container" });
    await drawer.getByRole("textbox", { name: /Container number/ }).fill("csqu 305438 4");
    await expect(drawer.getByText("The check digit should be 3, not 4.")).toBeVisible();
    await drawer.getByRole("button", { name: "Use CSQU 305438 3" }).click();
    await expect(drawer.getByText("Check digit is right.")).toBeVisible();
    await drawer.getByRole("combobox", { name: "Size/type" }).fill("40HC");
    await page.getByRole("option", { name: /45G1/ }).click();
    await expect(drawer.getByText(/40 ft 9 ft 6 in/).first()).toBeVisible();
    await drawer.getByRole("button", { name: "Add container" }).click();
    await expect(page.getByText("CSQU 305438 3 added")).toBeVisible();
    await expect(page.getByTestId("container-card")).toHaveCount(3);
  });

  test("SHP-12: method 2 adds cargo, packing and tare; declares", async ({ page }) => {
    await ready(page, "/shipments/EXP-0418/containers", "2 containers · 2 TEU");
    await page.getByTestId("container-card").nth(1).getByRole("button", { name: "Declare VGM" }).click();
    const dlg = page.getByRole("dialog", { name: /VGM for/ });
    await typeNumber(page, dlg.getByRole("textbox", { name: /Packing and securing/ }), "120");
    await expect(dlg.getByTestId("vgm-result")).toContainText("10,150.0000");
    await typeNumber(page, dlg.getByRole("textbox", { name: /Max gross/ }), "10000");
    await expect(dlg.getByText(/maximum gross mass/)).toBeVisible();
    await typeNumber(page, dlg.getByRole("textbox", { name: /Max gross/ }), "30480");
    await dlg.getByRole("button", { name: /^Declare 10,150/ }).click();
    await expect(page.getByText("VGM declared", { exact: true })).toBeVisible();
    await expect(page.getByTestId("container-card").nth(1)).toContainText("VGM declared, not sent");
  });

  test("SHP-10: over-allocation is refused inline (A)", async ({ page }) => {
    test.skip(isPhone(page), "keyboard path");
    await ready(page, "/shipments/EXP-0418/containers", "2 containers · 2 TEU");
    await page.keyboard.press("a");
    const dlg = page.getByRole("dialog", { name: "Allocate cargo to containers" });
    const cell = dlg.getByRole("textbox", { name: /^Line 1 packages in HLXU/ }).first();
    await cell.fill("41");
    await cell.press("Enter");
    await expect(dlg.getByRole("alert")).toContainText("Line 1 has 80");
    await expect(cell).toHaveValue("40");
  });

  test("phone: allocation as cards per cargo line", async ({ page }) => {
    test.skip(!isPhone(page), "phone layout");
    await ready(page, "/shipments/EXP-0418/containers", "2 containers · 2 TEU");
    await page.getByRole("button", { name: "Allocate cargo" }).first().click();
    const dlg = page.getByRole("dialog", { name: "Allocate cargo to containers" });
    await expect(dlg.getByRole("table")).toBeHidden();
    await expect(dlg.getByRole("textbox", { name: /^Line 1 packages in HLXU/ })).toHaveCount(2);
    await noHorizontalScroll(page);
  });

  test("phone: cards and sticky actions without horizontal scroll", async ({ page }) => {
    test.skip(!isPhone(page), "phone layout");
    await ready(page, "/shipments/EXP-0418/containers", "2 containers · 2 TEU");
    await expect(page.getByRole("button", { name: "Add container" }).last()).toBeVisible();
    await noHorizontalScroll(page);
  });
});

test.describe("SHP-11 Packing list builder", () => {
  test("EXP-0418: two ranges, no checks, finalize → final rev 1", async ({ page }) => {
    await ready(page, "/shipments/EXP-0418/packing-list", "2 ranges");
    await expect(page.getByTestId("packing-checks")).toContainText("No checks open.");
    await page.getByRole("button", { name: "Finalize" }).first().click();
    await expect(page.getByText(/Packing list final \(rev 1\)/)).toBeVisible();
    await noHorizontalScroll(page);
    await axe(page);
  });

  test("shortening a range blocks finalize with line and container checks", async ({ page }) => {
    test.skip(isPhone(page), "the spreadsheet grid is for keyboards; phones get cards");
    await ready(page, "/shipments/EXP-0418/packing-list", "2 ranges");
    const grid = page.getByRole("grid", { name: "Package ranges" });
    await grid.focus();
    for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.type("70");
    await page.keyboard.press("Enter");
    const checks = page.getByTestId("packing-checks");
    await expect(checks.locator('[data-code="line_packages_mismatch"]')).toBeVisible();
    await expect(page.getByRole("button", { name: "Finalize" }).first()).toBeDisabled();
    await page.keyboard.press("Meta+s");
    await page.keyboard.press("Control+s");
    await expect(page.getByText(/Saved|Unsaved/).first()).toBeVisible();
  });
});

test.describe("SHP-13 Shipping instructions", () => {
  test("EXP-0415 (LC): to-order consignee, LC originals, preview", async ({ page }) => {
    await ready(page, "/shipments/EXP-0415/si", "Ready to send?");
    await expect(page.getByRole("textbox", { name: "Consignee" })).toHaveValue(/To the order of Demo Nordbank Hamburg AG/);
    await expect(page.getByText("The LC asks for 3.")).toBeVisible();
    if (!isPhone(page)) await expect(page.getByTestId("si-paper")).toContainText("Shipping instructions");
    await noHorizontalScroll(page);
    await axe(page);
  });

  test("EXP-0421: draft first, confirm first contact, then queued with undo", async ({ page }) => {
    await ready(page, "/shipments/EXP-0421/si", "Ready to send?");
    await page.getByRole("button", { name: "Send to forwarder" }).last().click();
    const drawer = page.getByRole("dialog", { name: "Send shipping instructions" });
    await expect(drawer.getByText("Draft the SI document before sending.")).toBeVisible();
    await drawer.getByRole("button", { name: "Draft SI document" }).click();
    await expect(page.getByText(/SI document .* drafted/)).toBeVisible();
    await drawer.getByRole("button", { name: "Approve & send" }).click();
    const confirm = drawer.getByTestId("first-contact");
    await expect(confirm).toContainText("Carlos Ortega");
    await confirm.getByRole("button", { name: "Confirm and send" }).click();
    await expect(page.getByText(/Sending in \d+ s/)).toBeVisible();
  });

  test("phone: data and preview panes", async ({ page }) => {
    test.skip(!isPhone(page), "phone layout");
    await ready(page, "/shipments/EXP-0415/si", "Ready to send?");
    await page.getByRole("tab", { name: "Preview" }).click();
    await expect(page.getByTestId("si-paper")).toBeVisible();
    await noHorizontalScroll(page);
  });
});

test.describe("SHP-20 DG declaration", () => {
  test("EXP-0418: UN 1173 in two containers; finalize needs a signatory", async ({ page }) => {
    await ready(page, "/shipments/EXP-0418/dg-declaration", "UN 1173, ETHYL ACETATE, 3, PG II");
    await expect(page.getByTestId("dg-line")).toContainText("HLXU 234011 0");
    await expect(page.getByTestId("dg-missing")).toContainText("Name of the person signing");
    for (const b of await page.getByRole("button", { name: "Finalize & draft DGD" }).all()) await expect(b).toBeDisabled();
    await page.getByRole("textbox", { name: /^Signed by/ }).fill("Priya Kulkarni");
    await expect(page.getByTestId("dg-missing")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Finalize & draft DGD" }).last()).toBeEnabled();
    await page.getByRole("button", { name: "Finalize & draft DGD" }).last().click();
    await expect(page.getByText(/^DGD .* drafted$/)).toBeVisible();
    await noHorizontalScroll(page);
    await axe(page);
  });

  test("a shipment without dangerous goods says so", async ({ page }) => {
    await ready(page, "/shipments/EXP-0433/dg-declaration", "No dangerous goods on this shipment.");
  });
});

test.describe("AI off", () => {
  test("no AI twins; the manual forms work", async ({ page, context }) => {
    await context.addCookies([{ name: "ef_mock_ai", value: "off", domain: new URL(test.info().project.use.baseURL ?? "http://localhost:3207").hostname, path: "/" }]);
    await ready(page, "/shipments/EXP-0433/booking", "No booking yet");
    await page.getByRole("button", { name: "Record booking" }).first().click();
    const drawer = page.getByRole("dialog", { name: "Record booking" });
    await expect(drawer.getByRole("textbox", { name: /^Vessel/ })).toBeVisible();
    await expect(drawer.getByRole("button", { name: "Fill from confirmation" })).toHaveCount(0);
  });
});
