import AxeBuilder from "@axe-core/playwright";
import { expect as baseExpect, test, type Page } from "@playwright/test";

const expect = baseExpect.configure({ timeout: 15_000 });

// Dev server under load from parallel builds: give each flow room.
test.describe.configure({ timeout: 90_000 });

/**
 * Customs (CUS-01…07), letters of credit (LC-01…06) and bank submissions (BNK-01…05) in mock mode: the acceptance
 * flows from docs/frontend/modules/J-customs.md and K-lc-bank.md, the main actions by keyboard, roles, phone
 * cards and overflow, and axe on each register.
 */

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;

const ID = {
  sb0409: "e5d3ddf3-d9b8-4e00-8904-10c982a7a446",
  sb0418: "ead62469-e4b6-40ba-8e06-573f7da55dd0",
  boe0031: "6581bd63-871e-4e3e-bc7d-85619809998c",
  eei0007: "d23281ab-3222-438e-8794-e20904c89b24",
  job0412: "sh000000-0000-4000-8000-000000000007",
  lcAlNoor: "35a94d04-8afe-4053-8bd0-ed5af77f89d1",
  lcBusan: "b3094fe7-d37b-4c94-978b-b439ea35a1fe",
  lcVeldhuis: "705bec6e-da7e-4d87-9ead-70d024692ee1",
  bill0011: "9bb1b2d6-2e69-4687-a973-6ee44876d0a5",
};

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

/* ------------------------------------------------------------------ customs */

test.describe("customs declarations (CUS-01)", () => {
  test("filters round-trip in the URL; mixed packs show their own type names", async ({ page }) => {
    await page.goto("/customs");
    await expect(page.getByRole("heading", { name: "Customs declarations" })).toBeVisible();
    await expect(page.getByText("Electronic Export Information (AESDirect)").first()).toBeVisible();
    await expect(page.getByText("Export declaration (MRN / EAD)").first()).toBeVisible();
    await page.getByRole("button", { name: "Awaiting clearance", exact: true }).click();
    await expect(page).toHaveURL(/qf=awaiting_clearance/);
    await page.reload();
    await expect(page.getByRole("button", { name: "Awaiting clearance", exact: true })).toHaveAttribute("aria-pressed", "true");
    await noHorizontalScroll(page);
    await axe(page);
  });

  test("a viewer sees the register but not Record declaration", async ({ page, context }) => {
    await context.addCookies([{ name: "ef_demo_subject", value: "demo_viewer", url: test.info().project.use.baseURL ?? "http://localhost:3210" }]);
    await page.goto("/customs");
    await expect(page.getByRole("heading", { name: "Customs declarations" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Record declaration" })).toHaveCount(0);
  });

  test("record a shipping bill: pack rules on the field, then saved as a draft (keyboard)", async ({ page }) => {
    test.skip(isPhone(page), "desktop keyboard flow");
    await page.goto("/customs");
    await expect(page.getByRole("heading", { name: "Customs declarations" })).toBeVisible();
    await page.keyboard.press("c");
    const pick = page.getByRole("dialog", { name: "Record declaration" });
    await expect(pick).toBeVisible();
    await pick.getByRole("combobox", { name: /Shipment/ }).fill("EXP-0427");
    await page.getByRole("option", { name: /EXP-0427/ }).click();
    await pick.getByRole("button", { name: "Continue" }).click();
    const form = page.getByRole("form", { name: "Shipping bill" });
    await expect(form).toBeVisible();
    await form.getByRole("combobox", { name: /^Shipping bill type/ }).selectOption("free");
    await form.getByRole("combobox", { name: /^IGST/ }).selectOption("lut");
    await form.getByRole("button", { name: "Save as draft" }).click();
    await expect(form.getByText("Enter FOB value")).toBeVisible();
    await form.getByRole("textbox", { name: "FOB value" }).fill("12400.00");
    await form.getByRole("button", { name: "Save as draft" }).click();
    // AUD on an Indian shipping bill needs the rate first; the pack's cross-field rules run once shapes are right.
    await expect(form.getByText("Give the exchange rate used on the declaration.")).toBeVisible();
    await form.getByRole("textbox", { name: /^Exchange rate/ }).fill("55.10");
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(form.getByText("Exports under LUT need the LUT's ARN.")).toBeVisible();
    await form.getByLabel("LUT ARN").fill("AD270326004812K");
    await form.getByRole("button", { name: "Save as draft" }).click();
    await expect(page).toHaveURL(/\/customs\/[0-9a-f-]{36}/);
    await expect(page.getByText("Draft").filter({ visible: true }).first()).toBeVisible();
  });

  test("LEO then EGM on EXP-0409's shipping bill (CUS-05)", async ({ page }) => {
    await page.goto(`/customs/${ID.sb0409}`);
    await expect(page.getByRole("heading", { name: "Shipping bill" })).toBeVisible();
    await page.getByRole("button", { name: /Record Let export order/ }).first().click();
    const dlg = page.getByRole("dialog", { name: "Record what customs did" });
    await expect(dlg).toBeVisible();
    const kind = dlg.getByRole("combobox", { name: "Event" });
    await expect(kind).toBeVisible();
    await expect(dlg.getByText(/Export general manifest/)).toHaveCount(0);
    await dlg.getByRole("button", { name: /^Record Let export order/ }).click();
    await expect(dlg).toBeHidden();
    await expect(page.getByText("Cleared").first()).toBeVisible();
    await page.getByRole("button", { name: /Record Export general manifest/ }).first().click();
    const egm = page.getByRole("dialog", { name: "Record what customs did" });
    await egm.getByRole("textbox", { name: /EGM number/ }).fill("4471203");
    await egm.getByRole("button", { name: /^Record Export general manifest/ }).click();
    await expect(page.getByText("Goods exited").first()).toBeVisible();
  });

  test("the US EEI and the Indian bill of entry render from their packs (CUS-06, CUS-07)", async ({ page }) => {
    await page.goto(`/customs/${ID.eei0007}`);
    await expect(page.getByRole("heading", { name: "Electronic Export Information (AESDirect)" })).toBeVisible();
    await expect(page.getByText(/Required by India/)).toHaveCount(0);
    await page.goto(`/customs/${ID.boe0031}`);
    await expect(page.getByRole("heading", { name: "Bill of entry" })).toBeVisible();
    await expect(page.getByText("Assessable value").first()).toBeVisible();
    await noHorizontalScroll(page);
  });

  test("broker checklist: FOB differs and is returned with a correction (CUS-02, CUS-03)", async ({ page }) => {
    await page.goto(`/customs/jobs/${ID.job0412}`);
    await expect(page.getByRole("heading", { level: 1, name: "Customs broker" })).toBeVisible();
    await page.getByRole("button", { name: "Review checklist v1" }).click();
    const dlg = page.getByRole("dialog", { name: "Review the broker's checklist" });
    await expect(dlg.getByText("45200.00").first()).toBeVisible();
    await expect(dlg.getByText("Blocking", { exact: true }).first()).toBeVisible();
    await dlg.getByRole("button", { name: "Decide Invoice value" }).click();
    await dlg.getByRole("button", { name: "Ask the broker to correct" }).click();
    await dlg.getByRole("group", { name: "Ask the broker to correct" }).getByRole("button", { name: "Save decision" }).click();
    await dlg.getByRole("button", { name: "Return with 1 correction" }).click();
    await expect(dlg).toBeHidden();
    await page.getByRole("tab", { name: /Checklist/ }).click();
    await expect(page.getByText("Returned").first()).toBeVisible();
  });
});

/* ------------------------------------------------------------------ letters of credit */

test.describe("letters of credit (LC-01…LC-06)", () => {
  test("register shows balance and countdowns; Al Noor's utilisation is exact", async ({ page }) => {
    await page.goto("/letters-of-credit");
    await expect(page.getByRole("heading", { name: "Letters of credit" })).toBeVisible();
    await expect(page.getByText("GPB/ILC/26/04417").first()).toBeVisible();
    await noHorizontalScroll(page);
    await axe(page);
    await page.goto(`/letters-of-credit/${ID.lcAlNoor}/utilisation`);
    await expect(page).toHaveURL(/tab=utilisation/);
    await expect(page.getByText("1,99,158.75").or(page.getByText("199,158.75")).first()).toBeVisible();
    await expect(page.getByText("72,708.75").first()).toBeVisible();
  });

  test("paste an MT700: live preview flags the buyer-controlled clause; save opens the record; a duplicate is refused", async ({ page }) => {
    const mt700 = [
      ":20:KEB-E2E-77120",
      ":31C:261201",
      ":31D:270315SEOUL",
      ":50:HANGANG TEXTILE CO LTD\nSEOUL",
      ":32B:USD64000,00",
      ":43P:NOT ALLOWED",
      ":43T:ALLOWED",
      ":44C:270220",
      ":46A:+SIGNED COMMERCIAL INVOICE IN 3 ORIGINALS",
      "+FULL SET OF CLEAN ON BOARD BILLS OF LADING",
      "+PACKING LIST",
      "+INSPECTION CERTIFICATE ISSUED AND SIGNED BY APPLICANT",
      ":47A:+ALL DOCUMENTS MUST SHOW THIS CREDIT NUMBER",
    ].join("\n");
    await page.goto("/letters-of-credit?new=1");
    const dlg = page.getByRole("dialog", { name: "New letter of credit" });
    await expect(dlg).toBeVisible();
    await dlg.getByLabel("MT700 text").fill(mt700);
    await expect(dlg.getByText("4 documents required")).toBeVisible();
    await expect(dlg.getByText("1 clause is controlled by the buyer")).toBeVisible();
    await dlg.getByRole("button", { name: "Add letter of credit" }).click();
    await expect(page).toHaveURL(/\/letters-of-credit\/[0-9a-f-]{36}/);
    await expect(page.getByText("Received").first()).toBeVisible();
    await page.goto("/letters-of-credit?new=1");
    const again = page.getByRole("dialog", { name: "New letter of credit" });
    await again.getByLabel("MT700 text").fill(mt700.replace("KEB-E2E-77120", "GPB/ILC/26/04417"));
    await again.getByRole("button", { name: "Add letter of credit" }).click();
    await expect(again.getByText(/already exists/)).toBeVisible();
  });

  test("scrutiny: accepting a risk needs a comment; keyboard decides (LC-03c)", async ({ page }) => {
    test.skip(isPhone(page), "keyboard flow");
    await page.goto(`/letters-of-credit/${ID.lcBusan}/scrutiny`);
    await expect(page.getByText(/of \d+ clauses decided/)).toBeVisible({ timeout: 20_000 });
    await page.getByRole("tab", { name: /^Undecided/ }).click();
    const first = page.locator("[data-scrutiny] ol > li").first();
    await first.focus();
    await page.keyboard.press("3");
    await page.getByRole("button", { name: "Save decisions" }).click();
    await expect(page.getByText("Say why the risk is acceptable.")).toBeVisible();
    await first.getByLabel("Why").fill("Our inspection agent is accepted by the buyer.");
    await page.keyboard.press("Meta+s");
    await expect(page.getByText("Decisions saved").first()).toBeVisible();
  });

  test("an amendment shows its changes and is accepted (LC-03d, LC-05)", async ({ page }) => {
    await page.goto(`/letters-of-credit/${ID.lcVeldhuis}/amendments`);
    await expect(page.getByRole("heading", { name: "Amendment 1" })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("rowheader", { name: "Latest shipment date" }).first()).toBeVisible();
    await page.getByRole("button", { name: "Accept amendment" }).first().click();
    await expect(page.getByText(/accepted; the terms are updated/)).toBeVisible();
  });

  test("cancelling Al Noor's LC lists the bills drawn under it", async ({ page }) => {
    test.skip(isPhone(page), "more menu on desktop");
    await page.goto(`/letters-of-credit/${ID.lcAlNoor}`);
    await expect(page.getByRole("heading", { name: /AL NOOR/ })).toBeVisible();
    await page.getByRole("button", { name: "More actions" }).first().click();
    await page.getByRole("menuitem", { name: /Cancel letter of credit/ }).click();
    const dlg = page.getByRole("dialog", { name: /^Cancel GPB/ });
    await dlg.getByRole("textbox", { name: "Reason" }).fill("Buyer replaced the LC");
    await dlg.getByRole("button", { name: /^Cancel GPB/ }).click();
    await expect(page.getByRole("dialog").getByText("BS-26-0011")).toBeVisible();
  });
});

/* ------------------------------------------------------------------ bank submissions */

test.describe("bank submissions (BNK-01…BNK-05)", () => {
  test("register buckets and overdue; phone cards without sideways scroll", async ({ page }) => {
    await page.goto("/bank-submissions");
    await expect(page.getByRole("heading", { name: "Bank submissions" })).toBeVisible();
    await page.getByRole("button", { name: "Overdue", exact: true }).click();
    await expect(page).toHaveURL(/qf=overdue/);
    await noHorizontalScroll(page);
    await axe(page);
  });

  test("BS-26-0011 can't be paid while a discrepancy is open; waived, then paid short by 75.00 (BNK-03)", async ({ page }) => {
    await page.goto(`/bank-submissions/${ID.bill0011}`);
    await expect(page.getByText("1 discrepancy open").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Record payment" })).toBeDisabled();
    await page.getByRole("tab", { name: /Discrepancies/ }).click();
    await page.getByRole("button", { name: "Record resolution" }).first().click();
    const dlg = page.getByRole("dialog", { name: "Record resolution" });
    await dlg.getByRole("combobox", { name: "Resolution" }).selectOption({ label: "Waived" }).catch(async () => {
      await dlg.getByRole("combobox", { name: "Resolution" }).click();
      await page.getByRole("option", { name: "Waived" }).click();
    });
    await dlg.getByRole("button", { name: "Save resolution" }).click();
    await expect(dlg).toBeHidden();
    await page.getByRole("button", { name: "Record payment" }).click();
    const pay = page.getByRole("dialog", { name: "Record payment" });
    const amount = pay.getByRole("textbox", { name: /Amount received/ });
    await amount.click();
    await amount.press("ControlOrMeta+a");
    await amount.pressSequentially("126375.00");
    await amount.press("Tab");
    await expect(pay.getByText(/short/)).toBeVisible();
    await pay.getByRole("button", { name: "Record payment" }).click();
    await expect(page.getByText(/Paid .*75\.00.* short/).first()).toBeVisible();
  });

  test("new presentation under an LC from its Presentations tab (BNK-02)", async ({ page }) => {
    await page.goto(`/letters-of-credit/${ID.lcAlNoor}?tab=presentations`);
    await page.getByRole("link", { name: "New bank submission" }).first().click();
    const dlg = page.getByRole("dialog", { name: "New bank submission" });
    await expect(dlg).toBeVisible();
    await expect(dlg.getByText(/left to draw/)).toBeVisible();
    await dlg.getByRole("button", { name: "Save draft" }).click();
    await expect(dlg.getByText("Choose the bank you lodge with.")).toBeVisible();
  });

  test("bank facilities: a drawdown above what is available is refused (BNK-05)", async ({ page }) => {
    await page.goto("/settings/bank-facilities");
    await expect(page.getByRole("heading", { name: "Bank facilities" })).toBeVisible();
    await page.getByRole("button", { name: "Record drawdown" }).first().click();
    const dlg = page.getByRole("dialog", { name: "Record drawdown" });
    await dlg.getByRole("textbox", { name: /Amount/ }).fill("9000000");
    await expect(dlg.getByText("More than what's available on this facility.")).toBeVisible();
    await noHorizontalScroll(page);
  });
});

/* ------------------------------------------------------------------ audit: states, roles, AI off, remaining dialogs */

async function asRole(page: Page, subject: string, extra: Record<string, string> = {}) {
  const url = test.info().project.use.baseURL ?? "http://localhost:3210";
  await page.context().addCookies([{ name: "ef_demo_subject", value: subject, url }, ...Object.entries(extra).map(([name, value]) => ({ name, value, url }))]);
}

test.describe("states, roles and AI off (J, K)", () => {
  test("unknown records show a not-found state, not a crash", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    for (const path of ["/customs/00000000-0000-4000-8000-00000000dead", "/letters-of-credit/00000000-0000-4000-8000-00000000dead", "/bank-submissions/00000000-0000-4000-8000-00000000dead"]) {
      await page.goto(path);
      await expect(page.getByText(/not found|doesn't exist|couldn't find|no longer exists/i).first()).toBeVisible();
    }
    expect(errors).toEqual([]);
  });

  test("links from the shipment page land on the record and the broker job", async ({ page }) => {
    await page.goto(`/customs?id=${ID.sb0418}`);
    await expect(page).toHaveURL(new RegExp(`/customs/${ID.sb0418}$`));
    await page.goto(`/customs?shipment=${ID.job0412}`);
    await expect(page).toHaveURL(new RegExp(`/customs/jobs/${ID.job0412}$`));
    await expect(page.getByRole("heading", { level: 1, name: "Customs broker" })).toBeVisible();
  });

  test("a search with no match says so on each register", async ({ page }) => {
    await page.goto("/customs?q=zzzz-no-such-declaration");
    await expect(page.getByText(/No .*match|Nothing matches|No results/i).first()).toBeVisible();
    await page.goto("/letters-of-credit?q=zzzz-no-such-lc");
    await expect(page.getByText(/No .*match|Nothing matches|No results/i).first()).toBeVisible();
  });

  test("a viewer reads LCs, bills and facilities without write actions", async ({ page }) => {
    await asRole(page, "demo_viewer");
    await page.goto("/letters-of-credit");
    await expect(page.getByRole("heading", { name: "Letters of credit" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add letter of credit" })).toHaveCount(0);
    await page.goto(`/letters-of-credit/${ID.lcAlNoor}`);
    await expect(page.getByRole("heading", { name: /AL NOOR/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /New bank submission/ }).or(page.getByRole("link", { name: /New bank submission/ }))).toHaveCount(0);
    await page.goto("/bank-submissions");
    await expect(page.getByRole("heading", { name: "Bank submissions" })).toBeVisible();
    await expect(page.getByRole("button", { name: "New bank submission" })).toHaveCount(0);
    await page.goto(`/customs/jobs/${ID.job0412}`);
    await expect(page.getByRole("heading", { level: 1, name: "Customs broker" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Save broker job" })).toHaveCount(0);
  });

  test("AI off: the checklist is typed in, no Draft with AI, no PDF reading (manual twins)", async ({ page }) => {
    await asRole(page, "demo_owner", { ef_mock_ai: "off" });
    await page.goto(`/customs/jobs/${ID.job0412}`);
    await page.getByRole("button", { name: "Review checklist v1" }).click();
    const dlg = page.getByRole("dialog", { name: "Review the broker's checklist" });
    await expect(dlg).toBeVisible();
    await expect(dlg.getByText(/Read by AI/)).toHaveCount(0);
    await dlg.getByRole("button", { name: /^Not read/ }).click();
    await expect(dlg.getByRole("textbox", { name: /What the checklist says for/ }).first()).toBeVisible();
    await dlg.getByRole("button", { name: "Cancel" }).click();
    await page.goto(`/customs/${ID.sb0409}`);
    await page.getByRole("button", { name: /Edit declaration/ }).first().click();
    await expect(page.getByRole("form", { name: "Shipping bill" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Draft with AI/ })).toHaveCount(0);
    await page.goto("/letters-of-credit?new=1");
    const lc = page.getByRole("dialog", { name: "New letter of credit" });
    await expect(lc.getByLabel("MT700 text")).toBeVisible();
    await expect(lc.getByText(/Read the LC from a PDF/)).toHaveCount(0);
  });
});

test.describe("remaining dialogs (CUS-02, LC-04, LC-06, BNK-04)", () => {
  test("broker job: change the job reference and save; the unsaved bar clears (CUS-02)", async ({ page }) => {
    await page.goto(`/customs/jobs/${ID.job0412}`);
    const ref = page.getByRole("textbox", { name: "Broker's job reference" });
    await ref.fill("SHAH/MUN/1201-A");
    await expect(page.getByText(/unsaved/i).first()).toBeVisible();
    await page.getByRole("button", { name: "Save broker job" }).click();
    await expect(page.getByRole("button", { name: "Save broker job" })).toHaveCount(0);
    await expect(page.getByText("SHAH/MUN/1201-A").first()).toBeVisible();
    await noHorizontalScroll(page);
  });

  test("request amendment lists the clauses in plain words and hands off to the composer (LC-04)", async ({ page }) => {
    await page.goto(`/letters-of-credit/${ID.lcBusan}/scrutiny`);
    await expect(page.getByText(/of \d+ clauses decided/)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("not_allowed")).toHaveCount(0);
    await page.getByRole("button", { name: /Ask to amend 3 clauses/ }).first().click();
    const dlg = page.getByRole("dialog", { name: "Ask the buyer to amend" });
    await expect(dlg).toBeVisible();
    await expect(dlg.getByText("Not allowed").first()).toBeVisible();
    await expect(dlg.getByText("not_allowed")).toHaveCount(0);
    const composer = dlg.getByRole("link", { name: "Open in composer" });
    await expect(composer).toHaveAttribute("href", /compose=1.*subject_type=letter_of_credit/);
  });

  test("link a shipment to an LC; it appears under Utilisation (LC-06)", async ({ page }) => {
    await page.goto(`/letters-of-credit/${ID.lcBusan}/utilisation`);
    await expect(page.getByRole("heading", { name: "Linked orders and shipments" })).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: "Link order or shipment" }).last().click();
    const dlg = page.getByRole("dialog", { name: "Link order or shipment" });
    await dlg.getByRole("combobox", { name: /Shipment/ }).fill("EXP-04");
    const option = page.getByRole("option").first();
    const label = (await option.innerText()).match(/EXP-\d{4}/)?.[0] ?? "";
    await option.click();
    await dlg.getByRole("button", { name: "Link" }).click();
    await expect(dlg).toBeHidden();
    await expect(page.getByRole("link", { name: label }).first()).toBeVisible();
  });

  test("record acceptance on a D/A bill with the bank (BNK-04)", async ({ page }) => {
    await page.goto("/bank-submissions?q=BS-26-0012");
    await page.getByRole("link", { name: "BS-26-0012" }).first().click();
    await expect(page).toHaveURL(/\/bank-submissions\/[0-9a-f-]{36}/);
    await page.getByRole("button", { name: "Record acceptance" }).first().click();
    const dlg = page.getByRole("dialog", { name: /Acceptance and maturity|Record acceptance/ });
    await expect(dlg).toBeVisible();
    await expect(dlg.getByText(/From the tenor/)).toBeVisible();
    await dlg.getByRole("button", { name: /Record acceptance|Save/ }).last().click();
    await expect(page.getByText("Acceptance recorded").first()).toBeVisible();
    await expect(page.getByText("Accepted").first()).toBeVisible();
  });

  test("scheme flags read as words, and the broker's charges total is formatted (CUS-01, CUS-02)", async ({ page }) => {
    test.skip(isPhone(page), "the Schemes column is a desktop column");
    await page.setViewportSize({ width: 1920, height: 1000 });
    await page.goto("/customs");
    await expect(page.getByText("Customs declarations").first()).toBeVisible();
    await expect(page.getByText(/IGST_PAID|igst_paid/)).toHaveCount(0);
    await page.goto(`/customs/jobs/sh000000-0000-4000-8000-000000000001`);
    await expect(page.getByText("14,200.00").first()).toBeVisible();
    await expect(page.getByText("1,451.00").first()).toBeVisible();
  });

  test("dark mode: registers and records keep readable contrast", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    for (const path of ["/customs", "/letters-of-credit", "/bank-submissions", `/letters-of-credit/${ID.lcAlNoor}/utilisation`]) {
      await page.goto(path);
      await expect(page.locator("main h1").first()).toBeVisible();
      await page.waitForLoadState("networkidle");
      await noHorizontalScroll(page);
      await axe(page);
    }
  });
});
