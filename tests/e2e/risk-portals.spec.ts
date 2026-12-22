import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Groups R (risk and claims: SCR-01, INS-01, CLM-01, CLM-02) and S (portals and share links: SHP-21, POR-01…06,
 * outside people, upload review) in mock mode. Each test starts from a fresh page (the mock state lives in the tab),
 * acts as a demo person through cookies, and drives the main actions with the keyboard where the screen offers it.
 * Desktop runs the acceptance flows; phone checks cards, sheets, sticky actions and overflow.
 */

test.describe.configure({ timeout: 90_000 });

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;
const CLAIM = { c33: "0190f0d4-6000-7000-9000-000000000005", c28: "0190f0d4-6000-7000-9000-000000000006", c29: "0190f0d4-6000-7000-9000-000000000003", c15: "0190f0d4-6000-7000-9000-000000000010" };
const TOKENS = { shipment: "Rw7kQm2pX9vLc4Hn8sT3bZ6yJd5fGa2E", commercial: "Lk3sV7cN9pQx2Mb6Tw8Rz4Hy5Jf2Gd7A", expired: "Ex9pR2mK7vLq4Ns8Tb3Wc6Yz5Hd2Jf7G", revoked: "Rv2kT8nM4pXq7Lb3Sw9Zc6Hy5Jd2Gf7A" };
const SHIP_0418 = "0190f0d4-2000-7000-9000-000000000002";
const PO_0171 = "0190f0d4-9200-7000-9000-000000000001";

async function as(page: Page, cookies: Record<string, string>) {
  const url = test.info().project.use.baseURL ?? "http://localhost:3100";
  await page.context().addCookies(Object.entries(cookies).map(([name, value]) => ({ name, value, url })));
}

async function axe(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(300);
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  const bad = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]);
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

/* ------------------------------------------------------------------ SCR-01 */

test.describe("SCR-01 screening log", () => {
  test("owner confirms Baltica's exact match with a reason, by keyboard", async ({ page }) => {
    test.skip(isPhone(page), "desktop flow");
    await page.goto("/compliance/screening");
    await expect(page.getByRole("heading", { level: 1, name: "Screening log" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Needs a decision/ }).first()).toHaveAttribute("aria-pressed", "true");
    await page.getByText("Baltica Petrotrade OÜ").first().click();
    const drawer = page.getByRole("dialog");
    await expect(drawer.getByText("Formerly known as").first()).toBeVisible();
    await expect(drawer.getByText("100% similar")).toBeVisible();
    await drawer.locator("[data-match]").first().focus();
    await page.keyboard.press("f");
    const reason = page.getByRole("textbox", { name: /^Why/ });
    await expect(reason).toBeFocused();
    await reason.fill("Registry extract matches the listed company's former name and address.");
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(drawer.getByText(/Confirmed by Asha Mehta/)).toBeVisible();
    await axe(page);
  });

  test("finance clears Al Noor's strong match and the hold lifts", async ({ page }) => {
    test.skip(isPhone(page), "desktop flow");
    await as(page, { ef_demo_subject: "demo_finance" });
    await page.goto("/compliance/screening");
    await page.getByText("Al Noor Polymers Trading LLC").first().click();
    const drawer = page.getByRole("dialog");
    await expect(drawer.getByText("On hold for screening")).toBeVisible();
    await drawer.getByRole("button", { name: "Clear match" }).first().click();
    await page.getByRole("textbox", { name: /^Why/ }).fill("Different company: listed entity is registered in Syria, ours in Dubai.");
    await page.getByRole("button", { name: "Clear match" }).last().click();
    await expect(drawer.getByText("On hold for screening")).toHaveCount(0);
    await expect(drawer.getByText(/Cleared by Meera Iyer/)).toBeVisible();
  });

  test("operations sees matches but no decide buttons", async ({ page }) => {
    await as(page, { ef_demo_subject: "demo_ops" });
    await page.goto("/compliance/screening");
    await expect(page.getByText("Only an owner or a finance person can decide matches.").first()).toBeVisible();
    await page.getByText("Baltica Petrotrade OÜ").first().click();
    await expect(page.getByRole("dialog").getByRole("button", { name: "Confirm match" })).toHaveCount(0);
  });

  test("screen a party by hand: Lakeshore comes back clear", async ({ page }) => {
    test.skip(isPhone(page), "desktop flow");
    await page.goto("/compliance/screening");
    await expect(page.getByRole("heading", { level: 1, name: "Screening log" })).toBeVisible();
    await page.keyboard.press("s");
    const dialog = page.getByRole("dialog", { name: "Screen a party" });
    await dialog.getByRole("combobox", { name: /Party/ }).fill("Lakeshore");
    await page.getByRole("option", { name: /Lakeshore Coatings/ }).click();
    await dialog.getByRole("button", { name: "Screen now" }).click();
    await expect(page.getByText("Lakeshore Coatings Inc. is clear on every list")).toBeVisible();
  });

  test("phone: cards, full-screen drawer, sticky decide buttons", async ({ page }) => {
    test.skip(!isPhone(page), "phone layout");
    await page.goto("/compliance/screening");
    await page.getByText("Baltica Petrotrade OÜ").first().click();
    const confirm = page.getByRole("dialog").getByRole("button", { name: "Confirm match" });
    await expect(confirm).toBeVisible();
    const box = await confirm.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(40);
    await page.keyboard.press("Escape");
    await noHorizontalScroll(page);
  });
});

/* ------------------------------------------------------------------ CLM-01 / CLM-02 */

test.describe("CLM-01 claims register", () => {
  test("11 live claims, exposure per currency, needs-approval filter, board in machine order", async ({ page }) => {
    await page.goto("/claims");
    await expect(page.getByRole("heading", { level: 1, name: "Claims" })).toBeVisible();
    await expect(page.locator("h1").locator("..")).toContainText("11");
    const against = page.getByRole("button", { name: /open against us/ });
    await expect(against).toContainText("AED");
    await expect(against).toContainText("USD");
    await page.getByRole("button", { name: "Needs approval" }).click();
    await expect(page.getByText("CLM-2026-0028").first()).toBeVisible();
    await expect(page.getByText("CLM-2026-0033")).toHaveCount(0);
    if (!isPhone(page)) {
      await page.getByRole("button", { name: "Needs approval" }).click();
      await page.getByRole("tab", { name: "Board" }).click();
      // Wait for the board's lanes before reading their order (the table's groups have no labels).
      await expect(page.getByRole("group", { name: /Settled/ }).first()).toBeVisible();
      const columns = await page.getByRole("group").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") ?? ""));
      expect(columns.join(" | ")).toMatch(/Draft[\s\S]*Lodged[\s\S]*Survey[\s\S]*Negotiating[\s\S]*Agreed[\s\S]*Settled/);
    }
    await noHorizontalScroll(page);
    await axe(page);
  });

  test("new claim with N, then it opens as a draft", async ({ page }) => {
    test.skip(isPhone(page), "desktop flow");
    await page.goto("/claims");
    await expect(page.getByRole("heading", { level: 1, name: "Claims" })).toBeVisible();
    await page.keyboard.press("n");
    const drawer = page.getByRole("dialog", { name: "New claim" });
    await drawer.getByRole("textbox", { name: /^Title/ }).fill("Two drums dented on arrival");
    await drawer.getByRole("combobox", { name: /Claim with/ }).fill("Savanna");
    await page.getByRole("option", { name: /Savanna Agro Supplies/ }).click();
    await drawer.getByRole("textbox", { name: /^Claimed/ }).fill("1250");
    await drawer.getByRole("button", { name: "Create claim" }).click();
    await expect(page).toHaveURL(/\/claims\/[0-9a-f-]+$/, { timeout: 15_000 });
    await expect(page.getByRole("heading", { level: 1, name: "Two drums dented on arrival" })).toBeVisible();
    await expect(page.getByText("Draft").first()).toBeVisible();
  });

  test("phone: cards and no sideways scroll", async ({ page }) => {
    test.skip(!isPhone(page), "phone layout");
    await page.goto("/claims");
    await expect(page.getByRole("link", { name: "CLM-2026-0028" }).first()).toBeVisible();
    await noHorizontalScroll(page);
  });
});

test.describe("CLM-02 claim record", () => {
  test("a draft can't be lodged without evidence; a photo unlocks Lodge (L)", async ({ page }) => {
    await page.goto(`/claims/${CLAIM.c33}`);
    const lodge = page.getByRole("button", { name: "Lodge claim" }).first();
    await expect(lodge).toBeDisabled();
    await expect(lodge).toHaveAttribute("title", "Add at least one piece of evidence (photos, survey, delivery receipt).");
    await page.getByRole("tab", { name: /Evidence/ }).click();
    await page.locator('input[type="file"]').setInputFiles({ name: "pallet-7-granules.jpg", mimeType: "image/jpeg", buffer: Buffer.from([0xff, 0xd8, 0xff, 0xdb]) });
    await expect(page.getByText("pallet-7-granules.jpg").first()).toBeVisible();
    await expect(lodge).toBeEnabled();
    if (isPhone(page)) await lodge.click();
    else {
      await page.locator("body").click({ position: { x: 5, y: 300 } });
      await page.keyboard.press("l");
    }
    await expect(page.getByText("Claim moved to Lodged")).toBeVisible();
  });

  test("agree 1,800 and settle with the insurer: net 500.00 USD", async ({ page }) => {
    // Narrower record headers move the secondary actions into "More"; this flow clicks them in the header.
    test.skip((page.viewportSize()?.width ?? 1440) < 1280, "desktop flow");
    await page.goto(`/claims/${CLAIM.c29}`);
    await page.getByRole("button", { name: "Record agreement" }).first().click();
    const agree = page.getByRole("dialog", { name: "Record the agreement" });
    const agreed = agree.getByRole("textbox", { name: /Agreed/ });
    await agreed.click();
    await agreed.press("ControlOrMeta+a");
    await agreed.pressSequentially("1800");
    await agree.getByRole("button", { name: "Record agreement" }).click();
    await expect(page.getByText("Claim moved to Agreed")).toBeVisible();
    await page.getByRole("button", { name: "Record settlement" }).first().click();
    const settle = page.getByRole("dialog", { name: "Record the settlement" });
    await settle.getByRole("button", { name: "Record settlement" }).click();
    await expect(page.getByText("Claim moved to Settled")).toBeVisible();
    await expect(page.getByText("Net loss not recovered").locator("..").locator("..")).toContainText("500.00");
  });

  test("a payout waits for a second person: Meera can't approve her own, Asha can", async ({ page }) => {
    test.skip(isPhone(page), "desktop flow");
    await as(page, { ef_demo_subject: "demo_finance" });
    await page.goto(`/claims/${CLAIM.c28}?tab=settlement`);
    await expect(page.getByText("Someone other than the person who proposed the payout approves it.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Approve payout" })).toHaveCount(0);
    await as(page, { ef_demo_subject: "demo_owner" });
    await page.goto(`/claims/${CLAIM.c28}?tab=settlement`);
    await page.getByRole("button", { name: "Approve payout" }).click();
    await expect(page.getByText("Payout approved. The claim is settled.")).toBeVisible();
  });

  test("a recovery above the loss is refused before sending", async ({ page }) => {
    test.skip(isPhone(page), "desktop flow");
    await page.goto(`/claims/${CLAIM.c15}?tab=recoveries`);
    await page.getByRole("button", { name: "Record recovery" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Record a recovery" });
    await dialog.getByRole("textbox", { name: /Who paid/ }).fill("Harbourline Marine Insurance plc");
    await dialog.getByRole("textbox", { name: /^Amount/ }).fill("9000");
    await dialog.getByRole("button", { name: "Record recovery" }).click();
    await expect(dialog.getByText("That would recover more than the loss.")).toBeVisible();
  });
});

/* ------------------------------------------------------------------ INS-01 */

test.describe("INS-01 insurance policies", () => {
  test("declare EXP-2026-0421 under the open cover: 46,178.00 insured, 34.63 premium", async ({ page }) => {
    test.skip(isPhone(page), "desktop flow");
    await page.goto("/settings/insurance?tab=declarations");
    await page.getByText("DEC-2026-0304").first().click();
    const drawer = page.getByRole("dialog");
    await expect(drawer).toContainText("46,178.00");
    await expect(drawer).toContainText("34.63");
    await drawer.getByRole("button", { name: "Declare to insurer" }).click();
    await expect(drawer.getByText("Declared", { exact: true }).first()).toBeVisible();
    await axe(page);
  });

  test("an invoice above the per-shipment limit shows the limit error before saving", async ({ page }) => {
    test.skip(isPhone(page), "desktop flow");
    await page.goto("/settings/insurance");
    await page.getByRole("button", { name: "Declare a shipment" }).first().click();
    const drawer = page.getByRole("dialog", { name: "Declare a shipment" });
    await drawer.getByRole("combobox", { name: /Shipment/ }).fill("0405");
    await page.getByRole("option", { name: /EXP-2026-0405/ }).click();
    await drawer.getByRole("textbox", { name: /^Invoice value/ }).fill("900000");
    const freight = drawer.getByRole("textbox", { name: /^Freight/ });
    if (await freight.isVisible()) await freight.fill("4000");
    await expect(drawer.getByText("The insured value is above the policy's per-shipment limit.")).toBeVisible();
  });

  test("archiving the open cover lists its open declarations", async ({ page }) => {
    test.skip(isPhone(page), "desktop flow");
    await page.goto("/settings/insurance");
    await page.getByRole("button", { name: "Actions for HMI/MOC/26/00417" }).click();
    await page.getByRole("menuitem", { name: "Archive policy" }).click();
    await page.getByRole("button", { name: /^Archive/ }).last().click();
    await expect(page.getByRole("dialog")).toContainText(/declaration/i);
  });

  test("phone: cards stack without sideways scroll", async ({ page }) => {
    test.skip(!isPhone(page), "phone layout");
    await page.goto("/settings/insurance");
    await expect(page.getByText("HMI/MOC/26/00417")).toBeVisible();
    await noHorizontalScroll(page);
  });
});

/* ------------------------------------------------------------------ POR-01 and SHP-21 */

test.describe("POR-01 shared link view", () => {
  test("a shipment link shows status and final documents, never values", async ({ page }) => {
    await page.goto(`/s/${TOKENS.shipment}`);
    await expect(page.getByRole("heading", { level: 1, name: "EXP-2026-0412" })).toBeVisible();
    await expect(page.getByText("Shipment progress")).toBeVisible();
    await expect(page.getByText("Commercial invoice")).toHaveCount(0);
    await expect(page.getByText("Invoice value")).toHaveCount(0);
    expect(await page.locator('meta[name="robots"]').getAttribute("content")).toContain("noindex");
    await noHorizontalScroll(page);
    await axe(page);
  });

  test("a priced link shows the invoice and its value", async ({ page }) => {
    await page.goto(`/s/${TOKENS.commercial}`);
    await expect(page.getByText("Invoice value")).toBeVisible();
  });

  test("expired, turned-off and unknown links are calm pages with no data", async ({ page }) => {
    await page.goto(`/s/${TOKENS.expired}`);
    await expect(page.getByRole("heading", { level: 1, name: "This link has expired" })).toBeVisible();
    await page.goto(`/s/${TOKENS.revoked}`);
    await expect(page.getByRole("heading", { level: 1, name: "This link was turned off" })).toBeVisible();
    await page.goto("/s/not-a-real-token");
    await expect(page.getByRole("heading", { level: 1, name: "Link not found" })).toBeVisible();
  });
});

test.describe("SHP-21 share links", () => {
  test("share the CoA of EXP-2026-0418 as a document set; the link is shown once; turn it off", async ({ page }) => {
    test.skip(isPhone(page), "desktop flow");
    await page.goto(`/share-links?new=1&shipment_id=${SHIP_0418}&shipment_ref=EXP-2026-0418`);
    const dialog = page.getByRole("dialog", { name: "Share link" });
    await dialog.getByRole("tab", { name: "Chosen documents" }).click();
    await dialog.getByRole("checkbox", { name: /Certificate of analysis/ }).check();
    await dialog.getByRole("textbox", { name: /Who it's for/ }).fill("Gulf customs desk");
    await dialog.getByRole("button", { name: "Create link" }).click();
    const done = page.getByRole("dialog", { name: "Link ready" });
    await expect(done.getByText("Copy the link now. For security it isn't shown again.")).toBeVisible();
    await expect(done.getByRole("textbox", { name: "Share link" })).toHaveValue(/\/s\/[A-Za-z0-9]{32}$/);
    const row = done.locator("li", { hasText: "Gulf customs desk" });
    await row.getByRole("button", { name: "Turn off link" }).click();
    await expect(row.getByText("Turned off")).toBeVisible();
  });
});

/* ------------------------------------------------------------------ POR-02…06 */

test.describe("POR-02 partner portal", () => {
  test("Blue Harbour (forwarder) sees four shipments, not EXP-2026-0412", async ({ page }) => {
    await as(page, { ef_portal_viewer: "forwarder" });
    await page.goto("/portal");
    await expect(page.getByRole("heading", { name: "4 shipments" })).toBeVisible();
    await expect(page.getByText("EXP-2026-0412")).toHaveCount(0);
    await noHorizontalScroll(page);
    await axe(page);
  });

  test("forwarder updates a milestone; out-of-order times are refused", async ({ page }) => {
    test.skip(isPhone(page), "desktop flow");
    await as(page, { ef_portal_viewer: "forwarder" });
    await page.goto(`/portal/shipments/${SHIP_0418}`);
    await page.getByRole("button", { name: "Update milestone" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("combobox", { name: /Milestone/ }).click();
    await page.getByRole("option", { name: /^Departed/ }).click();
    const when = dialog.getByRole("textbox", { name: /When it happened/ });
    await when.fill("yesterday");
    await when.press("Tab");
    await dialog.getByRole("textbox", { name: "Time" }).fill("00:05");
    await dialog.getByRole("button", { name: "Record milestone" }).click();
    await expect(dialog.getByText("That time doesn't fit the order of the journey. Check the date and time zone.")).toBeVisible();
    await dialog.getByRole("combobox", { name: /Milestone/ }).click();
    await page.getByRole("option", { name: /^Loaded on board/ }).click();
    await when.fill("today");
    await when.press("Tab");
    // A minute ago in the zone the dialog starts in (the browser's own zone: CI runs in UTC), after every
    // milestone already recorded (the fixtures follow the clock) and not in the future.
    const minuteAgo = await page.evaluate(() => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(Date.now() - 60_000));
    await dialog.getByRole("textbox", { name: "Time" }).fill(minuteAgo);
    await dialog.getByRole("button", { name: "Record milestone" }).click();
    await expect(page.getByText("Milestone recorded")).toBeVisible();
  });

  test("the customs broker uploads the export declaration; BL drafts aren't offered", async ({ page }) => {
    test.skip(isPhone(page), "desktop flow");
    await as(page, { ef_portal_viewer: "cha" });
    await page.goto("/portal");
    await expect(page.getByRole("heading", { name: "6 shipments" })).toBeVisible();
    await page.goto(`/portal/shipments/${SHIP_0418}`);
    const request = page.locator("li", { hasText: "Export declaration" }).first();
    await expect(request.getByText("Waiting for you")).toBeVisible();
    await request.getByRole("button", { name: "Upload" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("combobox", { name: /What it is/ }).click();
    await expect(page.getByRole("option", { name: "BL draft" })).toHaveCount(0);
    await page.getByRole("option", { name: "Export declaration" }).click();
    await dialog.locator('input[type="file"]').setInputFiles({ name: "SB 4471-0418.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") });
    await dialog.getByRole("button", { name: "Send for review" }).click();
    await expect(request.getByText("Being reviewed")).toBeVisible();
  });
});

test.describe("POR-05 buyer portal", () => {
  test("Rheinwerk sees INV-2026-0331 overdue with a 54,300.00 USD balance", async ({ page }) => {
    await as(page, { ef_portal_viewer: "buyer" });
    await page.goto("/portal?tab=invoices");
    const row = isPhone(page) ? page.locator("li", { hasText: "INV-2026-0331" }) : page.locator("tr", { hasText: "INV-2026-0331" });
    await expect(row).toContainText("Overdue");
    await expect(row).toContainText(/54[.,\u202f\u00a0]?300[.,]00/);
    await noHorizontalScroll(page);
  });
});

test.describe("POR-06 supplier portal", () => {
  test("Li Na accepts PO-2026-0171 for a later date, uploads the CoA, reports cargo ready", async ({ page }) => {
    test.skip(isPhone(page), "desktop flow");
    await as(page, { ef_portal_viewer: "supplier" });
    await page.goto(`/portal/purchase-orders/${PO_0171}`);
    await page.getByRole("button", { name: "Accept order" }).click();
    const accept = page.getByRole("dialog");
    const date = accept.getByRole("textbox", { name: /Your delivery date/ });
    await date.fill("+60");
    await date.press("Tab");
    await expect(accept.getByText("Later than the date we need it")).toBeVisible();
    await accept.getByRole("button", { name: "Accept order" }).click();
    await expect(page.getByText(/Order accepted/).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Report cargo ready" })).toBeDisabled();
    await page.getByRole("button", { name: "Upload document" }).click();
    await page.getByRole("dialog").locator('input[type="file"]').setInputFiles({ name: "COA lot 0412.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") });
    await page.getByRole("dialog").getByRole("button", { name: "Send for review" }).click();
    await expect(page.getByRole("button", { name: "Report cargo ready" })).toBeEnabled();
    await page.getByRole("button", { name: "Report cargo ready" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Report cargo ready" }).click();
    await expect(page.getByText("Cargo ready reported")).toBeVisible();
  });
});

/* ------------------------------------------------------------------ outside people */

test.describe("Outside people and upload review", () => {
  test("invite a forwarder contact; review a pending upload", async ({ page }) => {
    test.skip(isPhone(page), "desktop flow");
    await page.goto("/settings/outside-people");
    await page.getByRole("button", { name: "Invite" }).click();
    const drawer = page.getByRole("dialog", { name: "Invite someone outside" });
    await drawer.getByRole("textbox", { name: /Email/ }).fill("ops@nordsee-spedition.example");
    await drawer.getByRole("textbox", { name: /^Name/ }).fill("Lars Petersen");
    await drawer.getByRole("combobox", { name: /Company/ }).fill("Nordsee");
    await page.getByRole("option", { name: /Nordsee Spedition/ }).click();
    await drawer.getByRole("button", { name: "Send invitation" }).click();
    await expect(page.getByText("Invitation queued for ops@nordsee-spedition.example")).toBeVisible();
    await expect(page.getByText("Lars Petersen")).toBeVisible();
    await page.getByRole("tab", { name: /Uploads to review/ }).click();
    await expect(page.getByText("Received, pending review").first()).toBeVisible();
    await axe(page);
  });
});

/* ------------------------------------------------------------------ layout checks from the completion audit */

test.describe("Layout across widths", () => {
  test("dialogs have a padded body and one footer bar", async ({ page }) => {
    await page.goto(`/share-links?new=1&shipment_id=${SHIP_0418}&shipment_ref=EXP-2026-0418`);
    const dialog = page.getByRole("dialog", { name: "Share link" });
    await expect(dialog).toBeVisible();
    const box = (await dialog.boundingBox())!;
    const field = (await dialog.getByRole("textbox", { name: /Who it’s for|Who it's for/ }).boundingBox())!;
    expect(field.x - box.x).toBeGreaterThanOrEqual(16);
    expect(box.x + box.width - (field.x + field.width)).toBeGreaterThanOrEqual(16);
    // The primitive draws the footer bar; the dialog must not add a second one inside it.
    const create = dialog.getByRole("button", { name: "Create link" });
    const bars = await create.evaluate((el) => {
      let n = 0;
      for (let p = el.parentElement; p && p.tagName !== "DIALOG"; p = p.parentElement) if (p.className.includes("border-t")) n++;
      return n;
    });
    expect(bars).toBe(1);
    await noHorizontalScroll(page);
  });

  test("tablet: the screening result and claim status sit in view without scrolling the table", async ({ page }) => {
    test.skip(isPhone(page), "tablet width set here");
    await page.setViewportSize({ width: 768, height: 1024 });
    // Below 900 px both registers are two columns of cards (phone shell): each card carries its result or status.
    await page.goto("/compliance/screening");
    const checks = page.getByRole("list", { name: "Screening log" }).getByRole("listitem");
    await expect(checks.first()).toBeVisible();
    const check = (await checks.first().boundingBox())!;
    expect(check.x + check.width).toBeLessThan(768);
    await page.goto("/claims");
    const cards = page.getByRole("list", { name: "Claims" }).getByRole("listitem");
    await expect(cards.first()).toBeVisible();
    const first = (await cards.first().boundingBox())!;
    expect(first.x + first.width).toBeLessThan(768);
    await expect(cards.first().getByText(/Draft|Negotiating|Survey|Agreed|Lodged|Settled|Withdrawn|Rejected/).first()).toBeVisible();
    await noHorizontalScroll(page);
  });

  test("laptop: the claims deadline stays visible and keyboard accessible at 1280 and 1440", async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 1440) < 1280, "laptop and wider");
    await page.goto("/claims");
    const bar = page.getByRole("columnheader", { name: "Time bar" });
    await expect(bar).toBeVisible();
    for (const width of [1280, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      const b = (await bar.boundingBox())!;
      const table = (await page.getByRole("grid").or(page.getByRole("table")).first().boundingBox())!;
      expect(b.x + b.width).toBeLessThanOrEqual(table.x + table.width + 1);
      const sort = bar.getByRole("button").first();
      await sort.focus();
      await expect(sort).toBeFocused();
    }
  });

  test("outside pages read in one language: a supplier on the English page sees English dates", async ({ page }) => {
    await as(page, { ef_portal_viewer: "supplier" });
    await page.goto("/portal?tab=purchase_orders");
    await expect(page.getByText("PO-2026-0171").first()).toBeVisible();
    await expect(page.getByText(/年|月/)).toHaveCount(0);
    await noHorizontalScroll(page);
  });
});
