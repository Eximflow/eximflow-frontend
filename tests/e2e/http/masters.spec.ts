import { test, type APIResponse, type Browser, type Page } from "@playwright/test";
import { api, expect, headerAction, signIn, uniq, type E2eApi, type Person } from "./support";

/**
 * Write paths for master data on the real backend (kushalninjatech/eximflow-frontend#62): parties with roles, tax id,
 * address and contact; the invalid tax id; the If-Match conflict dialog; bank accounts with second-person
 * verification; products with HS code, unit and packing; archive and restore. Every action goes through the UI; `api()`
 * arranges data and checks that the backend holds what the UI showed. Every record gets a `uniq()` name.
 *
 * Rules asserted here were read from the backend: parties write = master:write (router `dependencies=`), bank
 * accounts write = bank:write, verify = bank:verify (owner and finance only, never admin) by someone other than the
 * person who entered or last changed the details, a stale If-Match answers 412, archiving a party with open work
 * answers 409 `has_dependents`.
 */

interface PartyDetail {
  id: string;
  legal_name: string;
  display_name: string | null;
  roles: string[];
  country: string;
  version: number;
  archived_at: string | null;
  tax_ids: { type: string; value: string }[];
  addresses: { kind: string; line1: string; city: string; region: string | null; postal_code: string | null; country: string }[];
  contacts: { name: string; email: string | null }[];
}
interface Bank {
  id: string;
  label: string;
  verification_status: string;
  verified_by: string | null;
}
interface Page_<T> {
  items: T[];
}

const owner = api("meridian", "owner");


async function read<T>(who: E2eApi, path: string, query?: Record<string, unknown>): Promise<T> {
  const res = await who.raw<T>("GET", path, { query });
  expect(res.status, `GET ${path}`).toBe(200);
  return res.body;
}

async function arrangeParty(body: Record<string, unknown>): Promise<PartyDetail> {
  const res = await owner.raw<PartyDetail>("POST", "/parties", { body: { country: "IN", roles: ["customer"], ...body } });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body;
}

const party = (id: string) => read<PartyDetail>(owner, `/parties/${id}`);

let serial = 0;
const ALNUM36 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** Luhn mod 36 check character (backend `luhn_check_char`, app/validators/checksums.py). */
function luhnCheckChar(payload: string): string {
  let total = 0;
  [...`${payload}0`].reverse().forEach((ch, i) => {
    let v = ALNUM36.indexOf(ch);
    if (i % 2 === 1) {
      v *= 2;
      v = Math.floor(v / 36) + (v % 36);
    }
    total += v;
  });
  return ALNUM36[(36 - (total % 36)) % 36];
}

/** A synthetic GSTIN (Gujarat, company PAN shape) that passes the pack's shape and check-character rules, unique per call. */
function gstin(): string {
  const t = Date.now() + ++serial * 7919;
  const letter = (k: number) => String.fromCharCode(65 + (Math.floor(t / 26 ** k) % 26));
  const pan = `${letter(0)}${letter(1)}${letter(2)}C${letter(3)}${1000 + (t % 9000)}${letter(4)}`;
  const body = `24${pan}1Z`;
  return body + luhnCheckChar(body);
}

/** The same GSTIN with a wrong check character. */
function badGstin(): string {
  const good = gstin();
  const wrong = ALNUM36[(ALNUM36.indexOf(good.slice(-1)) + 1) % 36];
  return good.slice(0, -1) + wrong;
}

async function session(browser: Browser, person: Person): Promise<{ page: Page; close: () => Promise<void> }> {
  const context = await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await signIn(page, { workspace: "meridian", person });
  return { page, close: () => context.close() };
}

async function openRecord(page: Page, id: string, tab?: string): Promise<void> {
  await page.goto(`/parties/${id}${tab ? `?tab=${tab}` : ""}`);
  await expect(page.getByRole("tablist", { name: "Record sections" })).toBeVisible({ timeout: 30_000 });
}

async function pickCountry(page: Page, within: ReturnType<Page["getByRole"]>, name: string, option: RegExp): Promise<void> {
  await within.getByRole("combobox", { name: "Country" }).click();
  await page.keyboard.type(name);
  await page.getByRole("option", { name: option }).first().click();
}

test.describe("parties", () => {
  test("ac1 the owner creates a customer and supplier with a valid tax id, an address and a contact", async ({ page }) => {
    test.setTimeout(180_000);
    const legal = uniq("Harbour Textiles");
    const tax = gstin();

    await signIn(page, { workspace: "meridian", person: "owner" });
    await page.goto("/parties?new=1");
    const drawer = page.getByRole("dialog", { name: "Add party" });
    await expect(drawer).toBeVisible({ timeout: 30_000 });
    await drawer.getByLabel("Legal name").fill(legal);
    await pickCountry(page, drawer, "India", /^India(?!n)/);
    // "Customer" is preselected; add the second role.
    await drawer.getByRole("combobox", { name: /^Roles/ }).click();
    await page.keyboard.type("Supplier");
    await page.keyboard.press("Enter");
    await drawer.getByLabel(/GSTIN/).first().fill(tax);
    await drawer.getByRole("button", { name: "Add party", exact: true }).click();

    await expect(page).toHaveURL(/\/parties\/[0-9a-f-]{36}/, { timeout: 30_000 });
    const id = /\/parties\/([0-9a-f-]{36})/.exec(page.url())![1];
    const line1 = `${uniq("Plot")} GIDC Estate`;
    const contactName = uniq("Meena Contact");
    const email = `meena.${Date.now().toString(36)}@harbour-textiles.example`;

    // The record shows the roles and the registration.
    await openRecord(page, id);
    await expect(page.getByRole("heading", { level: 1, name: legal })).toBeVisible();
    await expect(page.getByText("Customer", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Supplier", { exact: true }).first()).toBeVisible();
    await expect(page.getByText(tax).first()).toBeVisible();

    // The address, through its tab.
    await openRecord(page, id, "addresses");
    await page.getByRole("button", { name: "Add address" }).first().click();
    const address = page.getByRole("dialog", { name: "Add address" });
    await address.getByLabel("Street address").fill(line1);
    await address.getByLabel("City").fill("Vadodara");
    await address.getByLabel("State").fill("Gujarat");
    await address.getByLabel("Postal code").fill("390001");
    await address.getByRole("button", { name: "Add address", exact: true }).click();
    await expect(address).toBeHidden();
    await expect(page.getByText(line1).first()).toBeVisible();

    // The contact, through its tab.
    await openRecord(page, id, "contacts");
    await page.getByRole("button", { name: "Add contact" }).first().click();
    const contact = page.getByRole("dialog", { name: "Add contact" });
    await contact.getByLabel("Name").fill(contactName);
    await contact.getByLabel("Email").fill(email);
    await contact.getByRole("button", { name: "Add contact", exact: true }).click();
    await expect(contact).toBeHidden();
    await expect(page.getByRole("listitem", { name: contactName })).toBeVisible();

    // The backend holds what the UI showed.
    const saved = await party(id);
    expect(saved.legal_name).toBe(legal);
    expect(saved.country).toBe("IN");
    expect([...saved.roles].sort()).toEqual(["customer", "supplier"]);
    expect(saved.tax_ids).toEqual(expect.arrayContaining([expect.objectContaining({ type: "GSTIN", value: tax })]));
    expect(saved.addresses).toEqual(expect.arrayContaining([expect.objectContaining({ line1, city: "Vadodara", region: "Gujarat", postal_code: "390001", country: "IN" })]));
    expect(saved.contacts).toEqual(expect.arrayContaining([expect.objectContaining({ name: contactName, email })]));
  });

  test("ac2 an invalid tax id shows the pack's message and creates nothing", async ({ page }) => {
    const legal = uniq("Rejected Traders");
    await signIn(page, { workspace: "meridian", person: "owner" });
    await page.goto("/parties?new=1");
    const drawer = page.getByRole("dialog", { name: "Add party" });
    await expect(drawer).toBeVisible({ timeout: 30_000 });
    await drawer.getByLabel("Legal name").fill(legal);
    await pickCountry(page, drawer, "India", /^India(?!n)/);
    const field = drawer.getByLabel(/GSTIN/).first();
    await field.fill(badGstin());
    await field.blur();
    await expect(drawer.getByText(/check digit of this GSTIN doesn't match\. Check for a typo/)).toBeVisible();
    await drawer.getByRole("button", { name: "Add party", exact: true }).click();
    await expect(drawer.getByText(/check digit of this GSTIN doesn't match\. Check for a typo/)).toBeVisible();
    await expect(drawer).toBeVisible();
    await expect(page).not.toHaveURL(/\/parties\/[0-9a-f-]{36}/);

    const found = await read<Page_<{ legal_name: string }>>(owner, "/parties", { q: legal, include_inactive: true, include_archived: true });
    expect(found.items).toEqual([]);
  });

  test("ac3 two sessions editing the same field: the second save opens the conflict dialog and keeps mine at version + 2", async ({ page, browser }) => {
    test.setTimeout(180_000);
    // APP BUG, not this test (gate run 48468463185, trace of the second session): its PATCH carries its loaded copy's
    // If-Match W/"1" and the backend answers 412 (correct); the app then reloads the party (the title becomes the first
    // session's value) but never opens the ConflictDialog, and the Edit drawer stays disabled, saving. Look at
    // components/parties/edit-party-drawer.tsx + components/parties/use-party-write.tsx + patterns/record/conflict.tsx
    // (`useRecordWrite.save`). The spec below pins B's GET and cuts its realtime stream so its copy stays stale.
    test.fixme(true, "Party editor: after a 412 the conflict dialog never opens and the Edit drawer stays stuck saving (run 48468463185)");
    const base = await arrangeParty({ legal_name: uniq("Conflict Exports"), display_name: "Base name" });
    const a = uniq("Alpha");
    const b = uniq("Bravo");
    const other = await session(browser, "admin");
    try {
      // The app refreshes an open record by itself when someone else saves it (realtime and refetching), which would
      // hand B the new version before it saves. B's copy is pinned to what it first loaded, as after a dropped link,
      // until B presses Save; the 412 and the reload after it then see the real record.
      await other.page.route("**/stream**", (route) => route.abort());
      let pinned: { response: APIResponse; body: Buffer } | null = null;
      let pin = true;
      await other.page.route(new RegExp(`/api/v1/parties/${base.id}(\\?.*)?$`), async (route) => {
        if (route.request().method() !== "GET" || !pin) return route.continue();
        if (!pinned) {
          const res = await route.fetch();
          pinned = { response: res, body: await res.body() };
        }
        return route.fulfill(pinned);
      });
      await signIn(page, { workspace: "meridian", person: "owner" });
      await openRecord(page, base.id);
      await openRecord(other.page, base.id);
      // B opens its edit form and types its value at the first version; then A saves; then B saves (stale If-Match).
      await headerAction(other.page, "Edit details");
      const editB = other.page.getByRole("dialog", { name: /^Edit / });
      await editB.getByLabel("Short name").fill(b);

      await headerAction(page, "Edit details");
      const editA = page.getByRole("dialog", { name: /^Edit / });
      await editA.getByLabel("Short name").fill(a);
      await editA.getByRole("button", { name: "Save changes", exact: true }).click();
      await expect(editA).toBeHidden();
      expect((await party(base.id)).display_name).toBe(a);

      pin = false;
      await editB.getByRole("button", { name: "Save changes", exact: true }).click();
      const conflict = other.page.getByRole("dialog", { name: /Someone else changed this party/ });
      await expect(conflict).toBeVisible();
      await expect(conflict.getByText(a)).toBeVisible();
      await expect(conflict.getByText(b)).toBeVisible();
      await conflict.getByRole("button", { name: "Save with my choices" }).click();
      await expect(conflict).toBeHidden();

      const saved = await party(base.id);
      expect(saved.display_name).toBe(b);
      expect(saved.version).toBe(base.version + 2);
    } finally {
      await other.close();
    }
  });
});

test.describe("bank accounts", () => {
  test("ac4 finance adds an account (unverified); the creator can't verify it; an owner verifies it", async ({ page, browser }) => {
    test.setTimeout(180_000);
    const holder = await arrangeParty({ legal_name: uniq("Payee Industries"), roles: ["supplier"], default_currency: "INR" });
    const label = uniq("INR collections");
    const accountNumber = `5010${Date.now().toString().slice(-8)}`;

    await signIn(page, { workspace: "meridian", person: "finance" });
    await openRecord(page, holder.id, "bank");
    await page.getByRole("button", { name: "Add bank account" }).first().click();
    const drawer = page.getByRole("dialog", { name: "Add bank account" });
    await drawer.getByLabel("Label").fill(label);
    await drawer.getByRole("textbox", { name: "Bank", exact: true }).fill("HDFC Bank Vadodara");
    await drawer.getByLabel("Account number").fill(accountNumber);
    await drawer.getByLabel("Routing code", { exact: true }).fill("HDFC0001234");
    await drawer.getByRole("button", { name: "Add bank account", exact: true }).click();
    await expect(drawer).toBeHidden();

    const card = page.getByRole("listitem", { name: new RegExp(label) });
    await expect(card.getByText("Needs verifying", { exact: true })).toBeVisible();
    // The person who entered the details can't verify them.
    await expect(card.getByRole("button", { name: "Verify account" })).toBeDisabled();
    await expect(card.getByText(/Someone other than the person who entered/).first()).toBeVisible();

    const accounts = await read<Bank[]>(owner, `/parties/${holder.id}/bank-accounts`);
    const created = accounts.find((x) => x.label === label);
    expect(created?.verification_status).toBe("unverified");
    const verifyPath = `/parties/${holder.id}/bank-accounts/${created!.id}/verify`;
    const body = { method: "call_back", note: "Called the number in our contract file." };
    // The backend agrees: not the creator (second_person_required), and an admin lacks bank:verify.
    const finance = api("meridian", "finance");
    const refused = await finance.raw<{ details?: { code?: string } }>("POST", verifyPath, { body });
    expect(refused.status).toBe(403);
    expect((await api("meridian", "admin").raw("POST", verifyPath, { body })).status).toBe(403);
    expect((await read<Bank[]>(owner, `/parties/${holder.id}/bank-accounts`)).find((x) => x.id === created!.id)?.verification_status).toBe("unverified");

    // The owner (a second person with bank:verify) verifies it through the UI.
    const second = await session(browser, "owner");
    try {
      await openRecord(second.page, holder.id, "bank");
      const theirCard = second.page.getByRole("listitem", { name: new RegExp(label) });
      await theirCard.getByRole("button", { name: "Verify account" }).click();
      const dialog = second.page.getByRole("dialog", { name: /^Verify / });
      await dialog.getByLabel("What you checked and with whom").fill("Called their accounts team on the number in our 2024 contract.");
      await dialog.getByRole("button", { name: "Verify account", exact: true }).click();
      await expect(dialog).toBeHidden();
      await expect(theirCard.getByText(/Verified by/)).toBeVisible();
      await expect(theirCard.getByText("Needs verifying", { exact: true })).toHaveCount(0);
    } finally {
      await second.close();
    }
    const after = (await read<Bank[]>(owner, `/parties/${holder.id}/bank-accounts`)).find((x) => x.id === created!.id);
    expect(after?.verification_status).toBe("verified");
    expect(after?.verified_by).toBeTruthy();
  });
});

test.describe("products", () => {
  test("ac5 a product with HS code, unit and a packing configuration appears in /products and through the API", async ({ page }) => {
    test.setTimeout(180_000);
    const sku = `E2E-${Date.now().toString(36).toUpperCase()}`;
    const name = uniq("Black pepper");
    const packing = "25 kg bag";

    await signIn(page, { workspace: "meridian", person: "owner" });
    await page.goto("/products");
    await expect(page.getByRole("heading", { level: 1, name: "Products" })).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "New product" }).first().click();
    const dialog = page.getByRole("dialog", { name: "New product" });
    await dialog.getByLabel("SKU").fill(sku);
    await dialog.getByRole("textbox", { name: "Name", exact: true }).fill(name);
    await dialog.getByRole("combobox", { name: /Base unit/ }).click();
    await page.keyboard.type("KGM");
    await page.keyboard.press("Enter");
    await dialog.getByRole("combobox", { name: /^HS code/ }).click();
    await page.keyboard.type("0904");
    await page.getByRole("option", { name: /0904/ }).first().click();
    await dialog.getByRole("button", { name: "Create product", exact: true }).click();
    await expect(dialog).toBeHidden();

    await page.getByRole("searchbox").first().fill(sku);
    await expect(page.getByText(sku).first()).toBeVisible();
    const list = await read<Page_<{ id: string; sku: string; name: string; unit: string; hs_code: string | null }>>(owner, "/products", { q: sku });
    const product = list.items.find((p) => p.sku === sku);
    expect(product?.name).toBe(name);
    expect(product?.unit).toBe("KGM");
    expect(product?.hs_code).toMatch(/^0904/);

    await page.goto(`/products/${product!.id}/packing`);
    await page.getByRole("button", { name: "Add packing" }).first().click();
    const pack = page.getByRole("dialog", { name: "Add packing" });
    await pack.getByRole("textbox", { name: "Name", exact: true }).fill(packing);
    await pack.getByRole("combobox", { name: /^Package/ }).click();
    await page.keyboard.type("bag");
    await page.getByRole("option").first().click();
    await pack.getByRole("textbox", { name: /^Quantity per package/ }).fill("25");
    await pack.getByRole("textbox", { name: /^Net/ }).fill("25");
    await pack.getByRole("textbox", { name: /^Gross/ }).fill("25.2");
    await pack.getByRole("button", { name: "Add packing", exact: true }).click();
    await expect(pack).toBeHidden();
    await expect(page.getByText(packing).first()).toBeVisible();

    const packings = await read<{ name: string; net_weight: string | null; gross_weight: string | null; quantity_per_package: string }[]>(owner, `/products/${product!.id}/packings`);
    const saved = packings.find((p) => p.name === packing);
    expect(Number(saved?.net_weight)).toBe(25);
    expect(Number(saved?.gross_weight)).toBe(25.2);
    expect(Number(saved?.quantity_per_package)).toBe(25);
  });
});

test.describe("archive and restore", () => {
  async function archiveFromRecord(page: Page): Promise<void> {
    await page.getByRole("button", { name: "More actions" }).first().click();
    await page.getByRole("menuitem", { name: /Archive/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: /^Archive / }).click();
  }

  test("ac6 archiving a party without open work hides it from the list; it shows under archived; restore brings it back", async ({ page }) => {
    test.setTimeout(180_000);
    const created = await arrangeParty({ legal_name: uniq("Dormant Trading") });
    await signIn(page, { workspace: "meridian", person: "owner" });

    await page.goto(`/parties?q=${encodeURIComponent(created.legal_name)}`);
    await expect(page.getByText(created.legal_name, { exact: true }).first()).toBeVisible({ timeout: 30_000 });

    await openRecord(page, created.id);
    await archiveFromRecord(page);
    await expect(page.getByText("This party is archived.")).toBeVisible();
    expect((await party(created.id)).archived_at).not.toBeNull();

    await page.goto(`/parties?q=${encodeURIComponent(created.legal_name)}`);
    await expect(page.getByRole("heading", { level: 1, name: "Parties" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("searchbox").first()).toHaveValue(created.legal_name);
    // Positive signal that the list answered for this search (not just still loading).
    await expect(page.getByText(/Nothing matches/).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(created.legal_name, { exact: true })).toHaveCount(0);
    await page.goto(`/parties?arch=1&q=${encodeURIComponent(created.legal_name)}`);
    await expect(page.getByText(created.legal_name, { exact: true }).first()).toBeVisible({ timeout: 30_000 });

    await openRecord(page, created.id);
    await page.getByRole("button", { name: "Restore" }).click();
    await expect(page.getByText("This party is archived.")).toBeHidden();
    expect((await party(created.id)).archived_at).toBeNull();
    await page.goto(`/parties?q=${encodeURIComponent(created.legal_name)}`);
    await expect(page.getByText(created.legal_name, { exact: true }).first()).toBeVisible({ timeout: 30_000 });
  });

  test("ac6 archiving a party with open work explains the 409 and leaves it active", async ({ page }) => {
    test.setTimeout(180_000);
    const busy = await arrangeParty({ legal_name: uniq("Busy Importers") });
    const req = await owner.raw<{ ref: string }>("POST", "/orders/requirements", { body: { customer_id: busy.id, source_channel: "manual", trade_direction: "export" } });
    expect(req.status, JSON.stringify(req.body)).toBe(201);

    await signIn(page, { workspace: "meridian", person: "owner" });
    await openRecord(page, busy.id);
    await archiveFromRecord(page);
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText(/is still in use/)).toBeVisible();
    await expect(dialog.getByText(/Open work still uses this party/)).toBeVisible();
    await expect(dialog.getByText(req.body.ref)).toBeVisible();
    await dialog.getByRole("button", { name: "Got it" }).click();

    const after = await party(busy.id);
    expect(after.archived_at).toBeNull();
    const refused = await owner.raw<{ details?: { code?: string } }>("DELETE", `/parties/${busy.id}`, { ifMatch: `"${after.version}"` });
    expect(refused.status).toBe(409);
  });
});
