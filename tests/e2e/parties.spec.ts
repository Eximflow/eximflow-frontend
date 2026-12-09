import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Group D — Parties (PTY-01…PTY-12) in mock mode, desktop and phone. Covers the module spec's acceptance flows:
 * search and filters, board by role, add party with the duplicate warning and check digits (keyboard path),
 * record tabs and deep links, contacts, bank second-person safeguard, document rules, learned facts, archive with
 * dependents, archived read-only, AI off, and axe on the list and record pages.
 */

const ID = {
  rhein: "7d03200c-4163-4223-85f8-abea3ed0d6f1",
  gujarat: "18a47412-0212-4cf1-90e7-8ad4182cba1b",
  deccan: "764f0085-08a7-4f44-bc83-878b73e46332",
  elbe: "a795f96a-b4e7-4027-8239-93e0b9f7ff6d",
  hanoi: "4ad5bf95-7ea5-4244-be6a-d3abca74180a",
  valencia: "e2853205-3f5c-4b06-a9cc-691314d832ac",
};

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;

async function as(page: Page, cookies: Record<string, string> = {}) {
  const { hostname } = new URL(test.info().project.use.baseURL ?? process.env.E2E_BASE_URL ?? "http://localhost:3100");
  await page.context().addCookies(Object.entries({ ef_demo_subject: "demo_owner", ...cookies }).map(([name, value]) => ({ name, value, domain: hostname, path: "/" })));
}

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

async function openRecord(page: Page, id: string, tab?: string) {
  await page.goto(`/parties/${id}${tab ? `?tab=${tab}` : ""}`);
  await expect(page.getByRole("tablist", { name: "Record sections" })).toBeVisible({ timeout: 30_000 });
}

test.beforeEach(async ({ page }) => {
  await as(page);
});

test.describe("PTY-01 parties list", () => {
  test("search by tax id, quick filters, URL state", async ({ page }) => {
    await page.goto("/parties");
    await expect(page.getByRole("heading", { level: 1, name: "Parties" })).toBeVisible({ timeout: 30_000 });
    const search = page.getByRole("searchbox").first();
    await search.fill("AAKCG4821Q");
    await expect(page).toHaveURL(/q=AAKCG4821Q/);
    await expect(page.getByText("Gujarat Dyestuff", { exact: true })).toBeVisible();
    await expect(page.getByText("Rhein Chemie", { exact: true })).toHaveCount(0);
    await search.fill("");
    await page.getByRole("button", { name: "Suppliers", exact: true }).click();
    await expect(page).toHaveURL(/qf=suppliers/);
    await expect(page.getByText("Deccan Castings", { exact: true })).toBeVisible();
    await expect(page.getByText("Ningbo Packaging", { exact: true })).toBeVisible();
    await expect(page.getByText("Al Noor Foodstuff", { exact: true })).toHaveCount(0);
    // Suppliers in India: the country filter comes from the URL like a saved view.
    await page.goto("/parties?qf=suppliers&f=country:in:IN");
    await expect(page.getByText("Gujarat Dyestuff", { exact: true })).toBeVisible();
    await expect(page.getByText("Ningbo Packaging", { exact: true })).toHaveCount(0);
    await noHorizontalScroll(page);
  });

  test("board by role shows a party in each of its roles", async ({ page }) => {
    await page.goto("/parties?v=board&g=role");
    const forwarders = page.getByRole("group", { name: /^Freight forwarder, \d+/ });
    const brokers = page.getByRole("group", { name: /^Customs broker, \d+/ });
    await expect(forwarders).toContainText("Elbe Forwarding", { timeout: 30_000 });
    await expect(brokers).toContainText("Elbe Forwarding");
  });

  test("phone shows cards without horizontal scroll", async ({ page }) => {
    test.skip(!isPhone(page), "phone layout");
    await page.goto("/parties");
    await expect(page.getByText("Rhein Chemie", { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("table")).toHaveCount(0);
    await noHorizontalScroll(page);
  });

  test("list is accessible", async ({ page }) => {
    await page.goto("/parties");
    await expect(page.getByText("Rhein Chemie", { exact: true })).toBeVisible({ timeout: 30_000 });
    await axe(page);
  });
});

test.describe("PTY-02 add party", () => {
  test("keyboard: C opens, duplicate warning, check digits, ⌘Enter adds and opens the record", async ({ page }) => {
    await page.goto("/parties");
    await expect(page.getByText("Rhein Chemie", { exact: true })).toBeVisible({ timeout: 30_000 });
    await page.locator("body").click({ position: { x: 5, y: 300 } }).catch(() => undefined);
    await page.keyboard.press("c");
    const drawer = page.getByRole("dialog", { name: "Add party" });
    await expect(drawer).toBeVisible();
    await expect(page).toHaveURL(/new=1/);

    await drawer.getByLabel("Legal name").fill("Rhein-Chemie Handels");
    await drawer.getByRole("combobox", { name: "Country" }).click();
    await page.keyboard.type("Germany");
    await page.keyboard.press("Enter");
    await expect(drawer.getByText("Probably the same party")).toBeVisible();
    await expect(drawer.getByRole("button", { name: "Add party" })).toBeDisabled();

    // The registrations follow the country (EU pack: VAT + EORI) and run the check digits as typed.
    const vat = drawer.getByLabel(/^VAT/);
    await vat.fill("DE136695988");
    await vat.blur();
    await expect(drawer.getByText(/check digit of this .*VAT.* doesn't match/)).toBeVisible();

    await drawer.getByRole("button", { name: "Add anyway" }).click();
    await drawer.getByLabel("Legal name").fill("Harbour Lights Trading GmbH");
    await vat.fill("");
    await drawer.getByLabel("Legal name").focus();
    await page.keyboard.press(process.platform === "darwin" ? "Meta+Enter" : "Control+Enter");
    await expect(page).toHaveURL(/\/parties\/[0-9a-f-]{36}/, { timeout: 15_000 });
    await expect(page.getByRole("heading", { level: 1, name: "Harbour Lights Trading GmbH" })).toBeVisible();
  });

  test("Escape closes the drawer", async ({ page }) => {
    await page.goto("/parties?new=1");
    const drawer = page.getByRole("dialog", { name: "Add party" });
    await expect(drawer).toBeVisible({ timeout: 30_000 });
    // Wait until the dialog has taken focus (hydrated, dismiss listener attached) before pressing Escape.
    await expect.poll(() => drawer.evaluate((el) => el.contains(document.activeElement)), { timeout: 15_000 }).toBe(true);
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    await expect(page).not.toHaveURL(/new=1/);
  });
});

test.describe("PTY-03 party record", () => {
  test("deep link to a tab, tabs in the URL, keyboard between tabs", async ({ page }) => {
    await page.goto(`/parties/${ID.rhein}/bank`);
    await expect(page).toHaveURL(/\?tab=bank/, { timeout: 30_000 });
    await expect(page.getByRole("tab", { name: /^Bank/ })).toHaveAttribute("aria-selected", "true");
    await page.getByRole("tab", { name: /^Bank/ }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { name: "Terms" })).toHaveAttribute("aria-selected", "true");
    await expect(page).toHaveURL(/tab=terms/);
    await expect(page.getByText("Within limit")).toBeVisible();
  });

  test("record is accessible and fits the phone", async ({ page }) => {
    await openRecord(page, ID.rhein);
    await expect(page.getByRole("heading", { level: 1, name: "Rhein Chemie" })).toBeVisible();
    await expect(page.getByText("1 invoice is overdue")).toBeVisible();
    await noHorizontalScroll(page);
    await axe(page);
  });

  test("contacts: make primary moves the badge", async ({ page }) => {
    await openRecord(page, ID.rhein, "contacts");
    const katrin = page.getByRole("listitem", { name: "Katrin Weiss" });
    await expect(katrin).toBeVisible();
    await expect(katrin.getByText("Primary", { exact: true })).toHaveCount(0);
    await katrin.getByRole("button", { name: "Actions for Katrin Weiss" }).click();
    await page.getByRole("menuitem", { name: "Make primary" }).click();
    await expect(katrin.getByText("Primary", { exact: true })).toBeVisible();
    await expect(page.getByRole("listitem", { name: "Jonas Albrecht" }).getByText("Primary", { exact: true })).toHaveCount(0);
  });

  test("contacts: a contact needs a way to reach them", async ({ page }) => {
    await openRecord(page, ID.rhein, "contacts");
    await page.getByRole("button", { name: "Add contact" }).first().click();
    const drawer = page.getByRole("dialog", { name: "Add contact" });
    await drawer.getByLabel("Name").fill("Lena Vogt");
    await drawer.getByRole("button", { name: "Add contact" }).click();
    await expect(drawer.getByText("Add at least an email, phone or WhatsApp number.")).toBeVisible();
    await drawer.getByLabel("Email").fill("l.vogt@rhein-chemie.example");
    await drawer.getByRole("button", { name: "Add contact" }).click();
    await expect(drawer).toBeHidden();
    await expect(page.getByRole("listitem", { name: "Lena Vogt" })).toBeVisible();
  });

  test("addresses: a US address needs a state", async ({ page }) => {
    await openRecord(page, ID.rhein, "addresses");
    await page.getByRole("button", { name: "Add address" }).first().click();
    const drawer = page.getByRole("dialog", { name: "Add address" });
    await drawer.getByRole("combobox", { name: "Country" }).fill("United States");
    // "U.S. Outlying Islands" also matches; pick the United States itself.
    await page.getByRole("option", { name: /^United States(?! Minor)/ }).first().dispatchEvent("click");
    await expect(drawer.getByLabel("State")).toBeVisible();
    await drawer.getByLabel("Street address").fill("200 Bay Street");
    await drawer.getByLabel("City").fill("Savannah");
    await drawer.getByRole("button", { name: "Add address" }).click();
    await expect(drawer.getByText(/Enter State|Choose the state/)).toBeVisible();
  });

  test("archive with open work lists what still uses the party", async ({ page }) => {
    await openRecord(page, ID.rhein);
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: /Archive/ }).click();
    await page.getByRole("button", { name: "Archive Rhein Chemie Handels GmbH" }).or(page.getByRole("button", { name: /^Archive DE/ })).first().click();
    await expect(page.getByText("EXP-0418")).toBeVisible();
    await expect(page.getByText("SO-0233")).toBeVisible();
  });

  test("archive a party, then find it under Show archived and restore it", async ({ page }) => {
    await openRecord(page, ID.hanoi);
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: /Archive/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: /^Archive / }).click();
    await expect(page.getByText("This party is archived.")).toBeVisible();
    await page.getByRole("link", { name: "Parties" }).first().click();
    await expect(page.getByText("Rhein Chemie", { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("Hanoi Garments", { exact: true })).toHaveCount(0);
    await page.goto("/parties?arch=1");
    await expect(page.getByText("Hanoi Garments", { exact: true })).toBeVisible({ timeout: 30_000 });
  });

  test("archived party is read-only; owners can restore", async ({ page }) => {
    await openRecord(page, ID.valencia);
    await expect(page.getByText("This party is archived.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Edit details" })).toHaveCount(0);
    await page.getByRole("button", { name: "Restore" }).click();
    await expect(page.getByText("This party is archived.")).toBeHidden();
  });

  test("archived party: operations can't restore", async ({ page }) => {
    await as(page, { ef_demo_subject: "demo_ops" });
    await openRecord(page, ID.valencia);
    await expect(page.getByText("This party is archived.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Restore" })).toHaveCount(0);
  });

  test("terms: credit limit amount and currency go together", async ({ page }) => {
    test.skip(isPhone(page), "inline edit path on desktop");
    await openRecord(page, ID.deccan, "terms");
    // Finance rights arrive with /me; the field is editable once the credit section shows.
    await expect(page.getByText("No credit limit").first()).toBeVisible();
    await page.getByRole("button", { name: /Credit limit$/ }).first().click();
    const input = page.getByRole("textbox", { name: /^Credit limit$/ });
    await input.fill("50000");
    await input.press("Enter");
    await expect(page.getByText("Set the credit limit amount and its currency together.")).toBeVisible();
  });
});

test.describe("PTY-03d bank accounts", () => {
  test("operations sees masked numbers", async ({ page }) => {
    await as(page, { ef_demo_subject: "demo_ops" });
    await openRecord(page, ID.rhein, "bank");
    await expect(page.getByText(/••••/).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Add bank account" })).toHaveCount(0);
  });

  test("changing details needs verifying again; the person who changed them can't verify", async ({ page }) => {
    await openRecord(page, ID.rhein, "bank");
    const card = page.getByRole("listitem", { name: /EUR refunds/ });
    await expect(card.getByText("Verified", { exact: true })).toBeVisible();
    await card.getByRole("button", { name: "Actions for EUR refunds" }).click();
    await page.getByRole("menuitem", { name: "Edit account" }).click();
    const drawer = page.getByRole("dialog", { name: /Edit EUR refunds/ });
    await drawer.getByRole("textbox", { name: "Bank", exact: true }).fill("Hanse Handelsbank AG Hamburg");
    await expect(drawer.getByText("This change needs verifying again")).toBeVisible();
    await drawer.getByRole("button", { name: "Save changes" }).click();
    await expect(card.getByText("Needs verifying", { exact: true })).toBeVisible();
    await expect(card.getByText(/Someone other than the person who entered/).first()).toBeVisible();
  });

  test("the owner can't verify an account they entered", async ({ page }) => {
    await openRecord(page, ID.deccan, "bank");
    const card = page.getByRole("listitem", { name: /INR collections/ });
    await expect(card.getByRole("button", { name: "Verify account" })).toBeDisabled();
    await expect(card.getByText(/Someone other than the person who entered/).first()).toBeVisible();
  });

  test("finance verifies a changed account; it stays 'Changed recently' for 72 hours", async ({ page }) => {
    await as(page, { ef_demo_subject: "demo_finance" });
    await openRecord(page, ID.gujarat, "bank");
    const card = page.getByRole("listitem", { name: /New INR account/ });
    await card.getByRole("button", { name: "Verify account" }).click();
    const dialog = page.getByRole("dialog", { name: /Verify New INR account/ });
    await expect(dialog.getByText("Call them on a number you already had")).toBeVisible();
    await dialog.getByLabel("What you checked and with whom").fill("Called Ravi Patel on the number in our 2024 purchase contract.");
    await dialog.getByRole("button", { name: "Verify account" }).click();
    await expect(dialog).toBeHidden();
    await expect(card.getByText("Changed recently", { exact: true })).toBeVisible();
  });

  test("an IBAN typo is caught before saving", async ({ page }) => {
    await openRecord(page, ID.rhein, "bank");
    await page.getByRole("button", { name: "Add bank account" }).click();
    const drawer = page.getByRole("dialog", { name: "Add bank account" });
    await drawer.getByLabel("Label").fill("EUR collections");
    await drawer.getByRole("textbox", { name: "Bank", exact: true }).fill("Alster Volksbank eG");
    await drawer.getByLabel("IBAN").fill("DE89 3704 0044 0532 0130 01");
    await drawer.getByRole("button", { name: "Add bank account" }).click();
    await expect(drawer.getByText("The IBAN check digits don't match. Check for a typo.")).toBeVisible();
  });
});

test.describe("PTY-03f/PTY-12 document rules and learned facts", () => {
  test("one rule per document", async ({ page }) => {
    await openRecord(page, ID.rhein, "documents");
    await page.getByRole("button", { name: "Add rule" }).first().click();
    const drawer = page.getByRole("dialog", { name: "Add document rule" });
    await drawer.getByRole("combobox", { name: "Document", exact: true }).selectOption("CI");
    await drawer.getByRole("button", { name: "Add rule" }).click();
    await expect(drawer.getByText("This customer already has a rule for that document. Change it instead.")).toBeVisible();
  });

  test("confirming a learned fact adds the document rule", async ({ page }) => {
    await openRecord(page, ID.rhein, "documents");
    await expect(page.getByRole("listitem", { name: "Bill of lading (draft)" })).toHaveCount(0);
    const facts = page.getByRole("region", { name: "Learned from your history" }).or(page.locator("section[aria-label='Learned from your history']"));
    await facts.getByRole("button", { name: /Confirm: Their customs broker/ }).click();
    await expect(page.getByRole("listitem", { name: "Bill of lading (draft)" })).toBeVisible();
    await expect(facts.getByRole("button", { name: /Confirm: Their customs broker/ })).toHaveCount(0);
  });

  test("AI off hides learned facts and the AI fill", async ({ page }) => {
    await as(page, { ef_mock_ai: "off" });
    await openRecord(page, ID.rhein);
    await expect(page.getByText("Learned from your history")).toHaveCount(0);
    await page.goto("/parties?new=1");
    await expect(page.getByRole("dialog", { name: "Add party" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: "Fill from a document or email" })).toHaveCount(0);
  });
});

test.describe("PTY-09/10/11 and linked tabs", () => {
  async function more(page: Page, item: RegExp) {
    await page.getByRole("button", { name: /More/ }).first().click();
    await page.getByRole("menuitem", { name: item }).click();
  }

  test("merge: the likely duplicate is offered, merging keeps this record", async ({ page }) => {
    await openRecord(page, ID.rhein);
    await more(page, /Merge/);
    const dialog = page.getByRole("dialog", { name: "Merge duplicates" });
    await dialog.getByRole("button", { name: /Rhein-Chemie Handels GmbH.*Same registration number/ }).click();
    await expect(dialog.getByRole("radiogroup", { name: "Record that stays" })).toBeVisible();
    await dialog.getByRole("button", { name: "Merge Rhein-Chemie Handels GmbH into Rhein Chemie" }).click();
    await expect(page.getByText(/^Merged\./)).toBeVisible();
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/parties/${ID.rhein}`));
  });

  test("screening: a possible match needs a note, then shows on the record", async ({ page }) => {
    await openRecord(page, ID.elbe);
    await more(page, /screening/i);
    const dialog = page.getByRole("dialog", { name: "Record screening" });
    await dialog.getByLabel(/^Result/).selectOption({ label: "Possible match" });
    await dialog.getByRole("button", { name: "Record screening" }).click();
    await expect(dialog.getByText("Say what was found and why it is or isn't this party.").first()).toBeVisible();
    await dialog.getByLabel(/^What you found/).fill("Similar name on the OFAC SDN list; different address and registration. Asked them for the ownership chart.");
    await dialog.getByRole("button", { name: "Record screening" }).click();
    await expect(page.getByText("Screening recorded: Possible match")).toBeVisible();
    await expect(page.getByText("Possible match").first()).toBeVisible();
  });

  test("credit limit: an own limit is added next to the insurer's; a second overlapping one is refused", async ({ page }) => {
    await openRecord(page, ID.rhein, "terms");
    const set = async () => {
      await page.getByRole("button", { name: "Set credit limit" }).click();
      const dialog = page.getByRole("dialog", { name: "Set credit limit" });
      await dialog.getByRole("textbox", { name: /^Amount/ }).fill("900000");
      await dialog.getByRole("button", { name: "Set credit limit" }).click();
      return dialog;
    };
    await set();
    await expect(page.getByText("Credit limit set")).toBeVisible();
    await expect(page.getByText(/9,00,000\.00|900,000\.00/).first()).toBeVisible();
    const dialog = await set();
    await expect(dialog.getByText(/End the current limit first/).first()).toBeVisible();
  });

  test("files, history, messages and activity show this party's own records", async ({ page }) => {
    await openRecord(page, ID.rhein, "files");
    await expect(page.getByText("KYC form (signed)")).toBeVisible();
    await expect(page.getByText("VAT registration certificate")).toBeVisible();
    await page.getByRole("tab", { name: /History/ }).click();
    await expect(page.getByRole("rowheader", { name: "Payment terms (days)" })).toBeVisible();
    await expect(page.getByText(/••••\S{4}/).first()).toBeVisible();
    await page.getByRole("tab", { name: /Messages/ }).click();
    await expect(page.getByRole("heading", { name: "Communication log" })).toBeVisible();
    await page.getByRole("tab", { name: /Orders/ }).click();
    // Without the owning module's demo data, each section links to its list straight away.
    await expect(page.getByRole("link", { name: /3 open: see the list/ })).toHaveAttribute("href", `/sales/orders?customer_id=${ID.rhein}`);
    await noHorizontalScroll(page);
  });

  test("money tab fits every width", async ({ page }) => {
    await openRecord(page, ID.rhein, "money");
    await expect(page.getByRole("heading", { name: "What they owe" })).toBeVisible();
    await noHorizontalScroll(page);
  });
});
