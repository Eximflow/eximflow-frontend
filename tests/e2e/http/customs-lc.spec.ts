import { test, type Locator, type Page } from "@playwright/test";
import { aiOff, api, E2eApiError, expect, expectToast, headerAction, signIn, uniq, type E2eApi } from "./support";

/**
 * Customs, letters of credit and bank bills on the real backend (acceptance steps 8-9): an export declaration with
 * its two pack events, an LC entered from MT700 text and linked to an order and a shipment, one amendment accepted and
 * one rejected, the scrutiny checklist, the documents presented to the bank, a discrepancy recorded and resolved,
 * and the bill's acceptance with its maturity date. AI is off (MT700 and MT707 are read by rules, not by AI).
 *
 * One fresh buyer, sales order and shipment per run, built with `api()`; the actions under test go through the UI and
 * each step is checked through the API. The tests run in order and share that shipment, LC and bill on purpose (serial
 * mode): each step leaves the state the next one needs, as in the acceptance flow.
 *
 * The declaration type and its event kinds are read from the workspace's pack (`GET /customs-declaration-types`, Meridian
 * is India: the shipping bill with LEO and EGM), never typed in as labels. Dates are typed relative to the workspace day
 * ("-3", "+30") and compared with what the API stored, never with the UTC day of this process.
 */
test.describe.configure({ mode: "serial", timeout: 120_000 });

const ops = () => api("meridian", "ops");
const owner = () => api("meridian", "owner");
const finance = () => api("meridian", "finance");

interface Res<T> {
  body: T;
}
/** Any call that must succeed. */
async function call<T>(who: E2eApi, method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", path: string, init: { query?: Record<string, unknown>; body?: unknown } = {}): Promise<Res<T>> {
  const res = await who.raw<T>(method, path, init);
  if (!res.ok) throw new E2eApiError(method, path, res.status, res.body);
  return { body: res.body };
}

interface EventKind {
  code: string;
  name: string;
  effect: string;
  ref_label: string | null;
  ref_required: boolean;
}
interface DeclarationType {
  code: string;
  name: string;
  number_label: string;
  office_label: string;
  value_basis_label: string;
  base_currency: string;
  events: EventKind[];
}
interface Declaration {
  id: string;
  type_code: string;
  number: string | null;
  customs_office: string | null;
  status: string;
  currency: string | null;
  value: string | null;
  exchange_rate: string | null;
  declaration_date: string | null;
  cleared_on: string | null;
  exited_on: string | null;
  exit_ref: string | null;
  shipment_id: string;
  events: { kind: string; kind_name: string; effect: string; ref: string | null; occurred_on: string }[];
}
interface LetterOfCredit {
  id: string;
  lc_number: string | null;
  status: string;
  version: number;
  currency: string;
  amount: string;
  expiry_date: string;
  latest_shipment_date: string | null;
  amendment_count: number;
  links: { subject_type: string; subject_id: string }[];
}
interface Amendment {
  id: string;
  amendment_no: number;
  status: string;
  decision_note: string | null;
  changes: Record<string, { from: unknown; to: unknown }>;
}
interface Scrutiny {
  complete: boolean;
  items: { clause_key: string; decision: string | null }[];
}
interface Bill {
  id: string;
  ref: string;
  status: string;
  route: string;
  lc_id: string | null;
  amount: string;
  currency: string;
  tenor_days: number;
  submitted_on: string | null;
  acceptance_date: string | null;
  maturity_date: string | null;
  acceptance_ref: string | null;
  open_discrepancies: number;
  shipments: { shipment_id: string; ref: string }[];
  discrepancies: { id: string; description: string; status: string; resolution_note: string | null; resolved_on: string | null }[];
}
interface Utilisation {
  balance: string;
  drawn_amount: string;
  utilised_pct: string;
  drawings: { id: string; ref: string; status: string; amount: string; counts_as_drawn: boolean; maturity_date: string | null }[];
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (iso: string, n: number) => isoDay(new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000));
/** A SWIFT date (YYMMDD) `days` from now: the LC's own dates only need to be comfortably ahead, so UTC is fine. */
const swiftDay = (days: number) => isoDay(new Date(Date.now() + days * 86_400_000)).slice(2).replace(/-/g, "");
const isoOfSwift = (yymmdd: string) => `20${yymmdd.slice(0, 2)}-${yymmdd.slice(2, 4)}-${yymmdd.slice(4, 6)}`;

/** NumberInput shows grouped digits until focused: select what's there, then type. */
async function typeNumber(input: Locator, value: string) {
  await input.click();
  await input.press("ControlOrMeta+a");
  await input.pressSequentially(value);
  await input.press("Tab");
}

/** A date field typed the way a person does ("-3" is three days back), then Tab to commit it. */
async function typeDate(field: Locator, text: string) {
  await field.fill(text);
  await field.press("Tab");
}

// ---------------------------------------------------------------- what the tests share

const buyerName = uniq("Buyer");
const lcNumber = `E2E${Date.now().toString(36).toUpperCase()}`;
const FOB = "12500.00";
const LC_AMOUNT = "15000.00";
const BILL_AMOUNT = FOB;
const TENOR_DAYS = 30;

const expiry = swiftDay(120);
const latestShipment = swiftDay(60);
const newExpiry = swiftDay(150);

let restoreAi: () => Promise<void>;
let customerId = "";
let order = { id: "", ref: "" };
let shipment = { id: "", ref: "" };
let declarationType: DeclarationType;
let leo: EventKind;
let egm: EventKind;
let sbNumber = "";
let declarationId = "";
let lc: LetterOfCredit;
let bank = "";
let bill: Bill;

/** The MT700 of the credit: synthetic, shaped like the demo seed's (backend app/seed/demo_flows.py::letter_of_credit). */
const mt700 = () =>
  [
    `:20:${lcNumber}`,
    `:31C:${swiftDay(-3)}`,
    `:31D:${expiry}SEOUL`,
    ":50:HANGANG TEXTILE CO LTD\nSEOUL",
    `:32B:USD${LC_AMOUNT.replace(".", ",")}`,
    ":39A:5/5",
    ":43P:ALLOWED",
    ":43T:ALLOWED",
    ":44E:NHAVA SHEVA",
    ":44F:SAVANNAH",
    `:44C:${latestShipment}`,
    ":45A:ENGINEERING FLANGES AS PER PROFORMA INVOICE",
    ":46A:+SIGNED COMMERCIAL INVOICE IN 3 ORIGINALS",
    "+PACKING LIST IN 3 COPIES",
    "+FULL SET CLEAN ON BOARD OCEAN BILLS OF LADING MADE OUT TO ORDER",
    "+CERTIFICATE OF ORIGIN ISSUED BY CHAMBER OF COMMERCE",
    ":47A:+ALL DOCUMENTS MUST SHOW THE CREDIT NUMBER.",
  ].join("\n");

/** Amendment 1 moves the expiry; amendment 2 asks for more money and a later shipment date. */
const mt707 = (no: number) =>
  no === 1
    ? [`:20:${lcNumber}`, ":26E:1", `:30:${swiftDay(-1)}`, `:31E:${newExpiry}`].join("\n")
    : [`:20:${lcNumber}`, ":26E:2", `:30:${swiftDay(-1)}`, ":32B:USD2500,00", `:44C:${swiftDay(75)}`].join("\n");

const getLc = async () => (await call<LetterOfCredit>(ops(), "GET", `/letters-of-credit/${lc.id}`)).body;
const getBill = async () => (await call<Bill>(ops(), "GET", `/bank-submissions/${bill.id}`)).body;
const getDeclaration = async () => (await call<Declaration>(ops(), "GET", `/customs-declarations/${declarationId}`)).body;

/** A buyer, a confirmed USD sales order for flanges and an export shipment on it (as the money spec builds them). */
async function buildShipment() {
  const o = owner();
  customerId = (await call<{ id: string }>(o, "POST", "/parties", { body: { legal_name: buyerName, roles: ["customer"], country: "US", default_currency: "USD", payment_terms_days: 30 } })).body.id;
  const product = (await call<{ items: { id: string; name: string }[] }>(o, "GET", "/products", { query: { q: "ENG-FLG-150" } })).body.items[0];
  expect(product, "the demo seed has the flange product ENG-FLG-150").toBeTruthy();
  const created = (
    await call<{ id: string; ref: string }>(o, "POST", "/orders/sales-orders", {
      body: {
        customer_id: customerId,
        currency: "USD",
        incoterm: "FOB",
        incoterm_place: "Nhava Sheva",
        payment_method: "open_account",
        customer_po_number: uniq("PO"),
        lines: [{ product_id: product.id, description: product.name, quantity: "1000", unit: "NAR", packing: "wooden pallets", unit_price: "12.5000" }],
      },
    })
  ).body;
  await call(o, "POST", `/orders/sales-orders/${created.id}/issue-proforma`);
  await call(o, "POST", `/orders/sales-orders/${created.id}/transitions`, { body: { to: "confirmed" } });
  order = { id: created.id, ref: created.ref };
  const etd = new Date(Date.now() + 20 * 86_400_000).toISOString();
  const eta = new Date(Date.now() + 40 * 86_400_000).toISOString();
  const made = (await call<{ id: string; ref: string; trade_direction: string }>(o, "POST", `/orders/sales-orders/${created.id}/shipments`, { body: { pol: "INNSA", pod: "USSAV", origin_country: "IN", etd, eta } })).body;
  expect(made.trade_direction).toBe("export");
  shipment = { id: made.id, ref: made.ref };
}

test.beforeAll(async () => {
  test.setTimeout(240_000);
  restoreAi = await aiOff("meridian");
  await buildShipment();

  // The pack's export declaration and its event kinds, as the workspace's country offers them.
  const types = (await call<DeclarationType[]>(ops(), "GET", "/customs-declaration-types", { query: { direction: "export" } })).body;
  expect(types.length, "the workspace's pack offers an export declaration").toBeGreaterThan(0);
  declarationType = types[0];
  const kind = (effect: string) => {
    const found = declarationType.events.find((e) => e.effect === effect);
    if (!found) throw new Error(`${declarationType.name} has no event with effect "${effect}": ${JSON.stringify(declarationType.events)}`);
    return found;
  };
  leo = kind("cleared");
  egm = kind("exited");
  // The form below fills India's shipping bill (type and IGST are its required fields): say so plainly if the pack changed.
  expect(declarationType.code, "this spec fills the India shipping bill form").toBe("SHIPPING_BILL");

  // Our bank: any party with the bank role.
  const banks = (await call<{ items: { display_name?: string; legal_name: string }[] }>(owner(), "GET", "/parties", { query: { role: "bank", limit: 10 } })).body.items;
  expect(banks.length, "the demo seed has a party with the bank role").toBeGreaterThan(0);
  bank = banks[0].display_name || banks[0].legal_name;
});

test.afterAll(async () => {
  await restoreAi?.();
});

// ---------------------------------------------------------------- AC1: customs

test("AC1 · ops records the export declaration on the shipment and adds its two pack events; the declaration and the API agree", async ({ page }) => {
  sbNumber = String(7_000_000 + (Date.now() % 1_000_000));
  await signIn(page, { workspace: "meridian", person: "ops" });
  // Through the register's picker: the `?new=1&shipment=` shortcut closes itself back to /customs after saving, which would
  // undo the move to the new record (found by this test, gate run 48859390120; app code is out of this ticket's scope).
  await page.goto("/customs");
  await expect(page.getByRole("heading", { name: "Customs declarations" })).toBeVisible();
  await page.getByRole("button", { name: "Record declaration", exact: true }).first().click();
  const pick = page.getByRole("dialog", { name: "Record declaration" });
  await expect(pick).toBeVisible();
  await pick.getByRole("combobox", { name: /Shipment/ }).fill(shipment.ref);
  await page.getByRole("option", { name: new RegExp(escapeRe(shipment.ref)) }).first().click();
  await pick.getByRole("button", { name: "Continue" }).click();

  const form = page.getByRole("form", { name: declarationType.name });
  await expect(form).toBeVisible();
  // Three days back, in ISO form: always in the past in any zone the workspace uses.
  await typeDate(form.getByRole("textbox", { name: /^Date/ }), isoDay(new Date(Date.now() - 3 * 86_400_000)));
  await form.getByRole("textbox", { name: new RegExp(`^${escapeRe(declarationType.number_label)}`) }).fill(sbNumber);
  await form.getByRole("textbox", { name: new RegExp(`^${escapeRe(declarationType.office_label)}`) }).fill("INNSA1");
  await typeNumber(form.getByRole("textbox", { name: new RegExp(`^${escapeRe(declarationType.value_basis_label)}`) }), FOB);
  await form.getByRole("textbox", { name: /^Exchange rate/ }).fill("84.10");
  await form.getByRole("combobox", { name: /^Shipping bill type/ }).selectOption("free");
  await form.getByRole("combobox", { name: /^IGST/ }).selectOption("bond");
  // With a number and a date the form files it ("Save declaration"); without them it would only save a draft.
  await expect(form.getByRole("button", { name: "Save declaration" })).toBeVisible();
  await form.getByRole("button", { name: "Save declaration" }).click();
  await expect(page).toHaveURL(/\/customs\/[0-9a-f-]{36}/);
  declarationId = /\/customs\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? "";

  let saved = await getDeclaration();
  expect(saved.type_code).toBe(declarationType.code);
  expect(saved.shipment_id).toBe(shipment.id);
  expect(saved.number).toBe(sbNumber);
  expect(saved.customs_office).toBe("INNSA1");
  expect(saved.status).toBe("filed");
  expect(saved.currency).toBe("USD");
  expect(Number(saved.value)).toBe(Number(FOB));
  expect(Number(saved.exchange_rate)).toBe(84.1);
  expect(saved.events).toHaveLength(0);

  // The first event: clearance (India: LEO). The dialog lists only the kinds that still apply.
  await expect(page.getByText(declarationType.name).first()).toBeVisible();
  await headerAction(page, `Record ${leo.name}`);
  const first = page.getByRole("dialog", { name: "Record what customs did" });
  await expect(first).toBeVisible();
  await first.getByRole("combobox", { name: "Event" }).click();
  await page.getByRole("option", { name: new RegExp(escapeRe(leo.name)) }).click();
  await first.getByRole("button", { name: `Record ${leo.name}`, exact: true }).click();
  await expectToast(page, `${leo.name} recorded`);
  await expect(first).toBeHidden();
  saved = await getDeclaration();
  expect(saved.status).toBe("cleared");
  expect(saved.cleared_on).toBeTruthy();
  expect(saved.events.map((e) => e.kind)).toEqual([leo.code]);

  // The second: the goods leaving (India: EGM), which needs its reference.
  const egmRef = `EGM${sbNumber}`;
  await headerAction(page, `Record ${egm.name}`);
  const second = page.getByRole("dialog", { name: "Record what customs did" });
  await expect(second).toBeVisible();
  await second.getByRole("combobox", { name: "Event" }).click();
  await page.getByRole("option", { name: new RegExp(escapeRe(egm.name)) }).click();
  await second.getByRole("textbox", { name: new RegExp(`^${escapeRe(egm.ref_label ?? "Reference")}`) }).fill(egmRef);
  await second.getByRole("button", { name: `Record ${egm.name}`, exact: true }).click();
  await expectToast(page, `${egm.name} recorded`);
  await expect(second).toBeHidden();

  saved = await getDeclaration();
  expect(saved.status).toBe("completed");
  expect(saved.events.map((e) => e.kind)).toEqual([leo.code, egm.code]);
  expect(saved.events.map((e) => e.effect)).toEqual(["cleared", "exited"]);
  expect(saved.exited_on).toBeTruthy();
  expect(saved.exit_ref).toBe(egmRef);
  // The register lists it for the shipment too.
  const listed = (await call<{ items: Declaration[] }>(ops(), "GET", "/customs-declarations", { query: { shipment_id: shipment.id } })).body.items;
  expect(listed.map((d) => d.id)).toEqual([declarationId]);

  // The declaration shows both events.
  await page.reload();
  await page.getByRole("tab", { name: /^Events/ }).click();
  await expect(page.getByText(leo.name).first()).toBeVisible();
  await expect(page.getByText(egm.name).first()).toBeVisible();
  await expect(page.getByText(egmRef).first()).toBeVisible();
});

// ---------------------------------------------------------------- AC2: LC from MT700

test("AC2 · an LC entered from MT700 text shows the parsed fields and is linked to the order", async ({ page }) => {
  await signIn(page, { workspace: "meridian", person: "ops" });
  await page.goto("/letters-of-credit?new=1");
  const dialog = page.getByRole("dialog", { name: "New letter of credit" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("MT700 text").fill(mt700());
  // The live preview reads the text before anything is saved.
  await expect(dialog.getByText("4 documents required")).toBeVisible();
  await expect(dialog.getByText(lcNumber).first()).toBeVisible();

  await dialog.getByRole("combobox", { name: /^Sales order/ }).fill(order.ref);
  await page.getByRole("option", { name: new RegExp(escapeRe(order.ref)) }).first().click();
  await dialog.getByRole("combobox", { name: /^Shipment/ }).fill(shipment.ref);
  await page.getByRole("option", { name: new RegExp(escapeRe(shipment.ref)) }).first().click();
  await dialog.getByRole("button", { name: "Add letter of credit", exact: true }).click();
  await expectToast(page, `Letter of credit ${lcNumber} added`);
  await expect(page).toHaveURL(/\/letters-of-credit\/[0-9a-f-]{36}/);
  const id = /\/letters-of-credit\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? "";

  // What the backend parsed from the text.
  const found = (await call<LetterOfCredit>(ops(), "GET", `/letters-of-credit/${id}`)).body;
  lc = found;
  expect(found.lc_number).toBe(lcNumber);
  expect(found.currency).toBe("USD");
  expect(Number(found.amount)).toBe(Number(LC_AMOUNT));
  expect(found.expiry_date).toBe(isoOfSwift(expiry));
  expect(found.latest_shipment_date).toBe(isoOfSwift(latestShipment));
  expect(found.status).toBe("received");
  expect(found.links.map((l) => `${l.subject_type}:${l.subject_id}`).sort()).toEqual([`sales_order:${order.id}`, `shipment:${shipment.id}`].sort());

  // The record shows the same: number, amount, the two dates, and the order it is linked to.
  await expect(page.getByText(lcNumber).first()).toBeVisible();
  await expect(page.getByText(/15,000\.00/).first()).toBeVisible();
  await expect(page.locator(`time[datetime="${isoOfSwift(expiry)}"]`).first()).toBeVisible();
  await expect(page.locator(`time[datetime="${isoOfSwift(latestShipment)}"]`).first()).toBeVisible();
  await expect(page.locator(`a[href="/sales/orders/${order.id}"]`).first()).toBeAttached();
});

// ---------------------------------------------------------------- AC3: amendments

test("AC3 · one amendment is accepted and one rejected; the LC reflects only the accepted change", async ({ page }) => {
  await signIn(page, { workspace: "meridian", person: "ops" });
  await page.goto(`/letters-of-credit/${lc.id}?tab=amendments`);
  await expect(page.getByText("No amendments recorded.")).toBeVisible();

  for (const no of [1, 2]) {
    await dismissAll(page);
    await page.getByRole("button", { name: "Record amendment", exact: true }).first().click();
    const dialog = page.getByRole("dialog", { name: "Record amendment" });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("Paste the MT707").fill(mt707(no));
    await dialog.getByRole("button", { name: "Record amendment", exact: true }).click();
    await expectToast(page, `Amendment ${no} recorded`);
    await expect(dialog).toBeHidden();
  }
  const recorded = (await call<Amendment[]>(ops(), "GET", `/letters-of-credit/${lc.id}/amendments`)).body;
  expect(recorded.map((a) => [a.amendment_no, a.status])).toEqual(expect.arrayContaining([[1, "pending"], [2, "pending"]]));
  expect(Object.keys(recorded.find((a) => a.amendment_no === 1)!.changes)).toEqual(["expiry_date"]);
  expect(Object.keys(recorded.find((a) => a.amendment_no === 2)!.changes).sort()).toEqual(["amount", "latest_shipment_date"]);

  const card = (no: number) => page.locator("li").filter({ has: page.getByRole("heading", { name: `Amendment ${no}`, exact: true }) });
  await card(1).getByRole("button", { name: "Accept amendment" }).click();
  await expectToast(page, "Amendment 1 accepted; the terms are updated");

  await dismissAll(page);
  await card(2).getByRole("button", { name: "Reject amendment" }).click();
  const reject = page.getByRole("dialog", { name: "Reject amendment 2?" });
  await expect(reject).toBeVisible();
  await reject.getByRole("textbox", { name: /^Note/ }).fill("The buyer's bank wants a higher amount, which we did not ask for.");
  await reject.getByRole("button", { name: "Reject amendment", exact: true }).click();
  await expectToast(page, "Amendment 2 rejected");
  await expect(reject).toBeHidden();

  const decided = (await call<Amendment[]>(ops(), "GET", `/letters-of-credit/${lc.id}/amendments`)).body;
  expect(decided.find((a) => a.amendment_no === 1)?.status).toBe("accepted");
  const rejected = decided.find((a) => a.amendment_no === 2);
  expect(rejected?.status).toBe("rejected");
  expect(rejected?.decision_note).toContain("higher amount");

  // Only the accepted change reached the terms.
  const after = await getLc();
  expect(after.expiry_date).toBe(isoOfSwift(newExpiry));
  expect(Number(after.amount)).toBe(Number(LC_AMOUNT));
  expect(after.latest_shipment_date).toBe(isoOfSwift(latestShipment));
  lc = after;

  await page.goto(`/letters-of-credit/${lc.id}?tab=terms`);
  await expect(page.locator(`time[datetime="${isoOfSwift(newExpiry)}"]`).first()).toBeVisible();
  await expect(page.locator(`time[datetime="${isoOfSwift(latestShipment)}"]`).first()).toBeVisible();
  await expect(page.getByText(/15,000\.00/).first()).toBeVisible();
  await expect(page.getByText(/17,500\.00/)).toHaveCount(0);
});

async function dismissAll(page: Page) {
  const dismiss = page.locator("[aria-live=polite]").getByRole("button", { name: "Dismiss" });
  for (let i = await dismiss.count(); i > 0; i--) await dismiss.first().click().catch(() => {});
}

// ---------------------------------------------------------------- AC4: scrutiny, presentation, discrepancy

test("AC4 · the scrutiny checklist is saved, the documents are presented to the bank, and a discrepancy is recorded and resolved with a note", async ({ page }) => {
  await signIn(page, { workspace: "meridian", person: "ops" });
  await page.goto(`/letters-of-credit/${lc.id}`);
  await headerAction(page, "Start review");
  await expectToast(page, "Moved to Under review");

  // Scrutiny: decide every clause (OK, by keyboard: J/K move, 1 decides), then save.
  await page.goto(`/letters-of-credit/${lc.id}?tab=scrutiny`);
  await expect(page.getByText(/of \d+ clauses decided/)).toBeVisible();
  const clauses = page.locator("[data-scrutiny] ol > li");
  const count = await clauses.count();
  expect(count).toBeGreaterThan(5);
  for (let i = 0; i < count; i++) {
    await clauses.nth(i).focus();
    await page.keyboard.press("1");
  }
  await expect(page.getByText(`${count} of ${count} clauses decided`).first()).toBeVisible();
  await page.getByRole("button", { name: "Save decisions" }).click();
  await expectToast(page, "Decisions saved");
  const scrutiny = (await call<Scrutiny>(ops(), "GET", `/letters-of-credit/${lc.id}/scrutiny`)).body;
  expect(scrutiny.complete).toBe(true);
  expect(scrutiny.items).toHaveLength(count);
  expect(scrutiny.items.every((i) => i.decision === "ok")).toBe(true);

  // With every clause decided the LC can be accepted.
  await page.goto(`/letters-of-credit/${lc.id}`);
  await headerAction(page, "Accept the LC");
  await expectToast(page, "Moved to Accepted");
  expect((await getLc()).status).toBe("accepted");

  // Present the documents: a draft bill under the LC, covering the shipment.
  await page.goto(`/bank-submissions?new=1&lc=${lc.id}&shipment=${shipment.id}`);
  const dialog = page.getByRole("dialog", { name: "New bank submission" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(/left to draw/)).toBeVisible();
  // The shipment comes from the LC's links; pick it by hand if the list did not offer it.
  const chip = dialog.getByRole("button", { name: `Remove ${shipment.ref}` });
  if (!(await chip.waitFor({ state: "attached", timeout: 5_000 }).then(() => true, () => false))) {
    await dialog.getByRole("combobox", { name: /^Shipments/ }).fill(shipment.ref);
    await page.getByRole("option", { name: new RegExp(escapeRe(shipment.ref)) }).first().click();
    await expect(chip).toBeAttached();
  }
  await dialog.getByRole("combobox", { name: /^Our bank/ }).fill(bank);
  await page.getByRole("option", { name: new RegExp(escapeRe(bank)) }).first().click();
  await typeNumber(dialog.getByRole("textbox", { name: /^Amount/ }).first(), BILL_AMOUNT);
  await typeNumber(dialog.getByRole("textbox", { name: "Days", exact: true }), String(TENOR_DAYS));
  await dialog.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page).toHaveURL(/\/bank-submissions\/[0-9a-f-]{36}/);
  const billId = /\/bank-submissions\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? "";
  bill = (await call<Bill>(ops(), "GET", `/bank-submissions/${billId}`)).body;
  expect(bill.status).toBe("draft");
  expect(bill.route).toBe("lc");
  expect(bill.lc_id).toBe(lc.id);
  expect(Number(bill.amount)).toBe(Number(BILL_AMOUNT));
  expect(bill.tenor_days).toBe(TENOR_DAYS);
  expect(bill.shipments.map((s) => s.shipment_id)).toEqual([shipment.id]);

  // Lodge it with the bank: it now counts as drawn on the LC.
  await headerAction(page, "Lodge with the bank");
  const lodge = page.getByRole("dialog", { name: "Lodge with the bank" });
  await expect(lodge).toBeVisible();
  await lodge.getByRole("textbox", { name: /^Bank's reference/ }).fill(`FBN${sbNumber}`);
  await lodge.getByRole("button", { name: "Lodge with the bank", exact: true }).click();
  await expectToast(page, "Moved to Submitted to bank");
  await expect(lodge).toBeHidden();
  bill = await getBill();
  expect(bill.status).toBe("submitted");
  expect(bill.submitted_on).toBeTruthy();
  const drawn = (await call<Utilisation>(ops(), "GET", `/letters-of-credit/${lc.id}/utilisation`)).body;
  expect(Number(drawn.drawn_amount)).toBe(Number(BILL_AMOUNT));
  expect(drawn.drawings.map((d) => [d.id, d.status, d.counts_as_drawn])).toEqual([[bill.id, "submitted", true]]);

  // The bank finds a discrepancy; it is recorded, then resolved with a note.
  const finding = "Packing list quantity differs from the commercial invoice.";
  await page.getByRole("tab", { name: /^Discrepancies/ }).click();
  await page.getByRole("button", { name: "Record discrepancy", exact: true }).first().click();
  const add = page.getByRole("dialog", { name: "Record discrepancy" });
  await expect(add).toBeVisible();
  await add.getByLabel("What the bank found").fill(finding);
  await add.getByRole("button", { name: "Record discrepancy", exact: true }).click();
  await expectToast(page, "Discrepancy recorded");
  await expect(add).toBeHidden();
  bill = await getBill();
  expect(bill.open_discrepancies).toBe(1);
  expect(bill.discrepancies.map((d) => [d.description, d.status])).toEqual([[finding, "open"]]);
  await expect(page.getByText("1 discrepancy open").first()).toBeVisible();

  const note = "The buyer's bank accepted a corrected packing list.";
  await dismissAll(page);
  await page.getByRole("button", { name: "Record resolution" }).first().click();
  const resolve = page.getByRole("dialog", { name: "Record resolution" });
  await expect(resolve).toBeVisible();
  await resolve.getByRole("combobox", { name: /^Resolution/ }).click();
  await page.getByRole("option", { name: "Corrected" }).click();
  await resolve.getByRole("textbox", { name: /^Note/ }).fill(note);
  await resolve.getByRole("button", { name: "Save resolution", exact: true }).click();
  await expectToast(page, "Discrepancy marked Corrected");
  await expect(resolve).toBeHidden();
  bill = await getBill();
  expect(bill.open_discrepancies).toBe(0);
  expect(bill.discrepancies).toHaveLength(1);
  expect(bill.discrepancies[0]).toMatchObject({ status: "corrected", resolution_note: note });
  expect(bill.discrepancies[0].resolved_on).toBeTruthy();
  await expect(page.getByText(note)).toBeVisible();
});

// ---------------------------------------------------------------- AC5: acceptance and maturity, by finance

test("AC5 · finance records the acceptance with its maturity date; the LC utilisation shows the bill accepted", async ({ page }) => {
  await signIn(page, { workspace: "meridian", person: "finance" });
  await page.goto(`/bank-submissions/${bill.id}`);
  await headerAction(page, "Record acceptance");
  const dialog = page.getByRole("dialog", { name: "Acceptance and maturity" });
  await expect(dialog).toBeVisible();
  await typeDate(dialog.getByRole("textbox", { name: /^Matures on/ }), `+${TENOR_DAYS}`);
  await dialog.getByRole("textbox", { name: /^Acceptance reference/ }).fill(`ACC${sbNumber}`);
  await dialog.getByRole("button", { name: "Record acceptance", exact: true }).click();
  await expectToast(page, "Acceptance recorded");
  await expect(dialog).toBeHidden();

  bill = await getBill();
  expect(bill.status).toBe("accepted");
  expect(bill.acceptance_ref).toBe(`ACC${sbNumber}`);
  expect(bill.acceptance_date).toBeTruthy();
  // The maturity is what was typed: the tenor after the acceptance date the screen defaulted to.
  expect(bill.maturity_date).toBe(addDays(bill.acceptance_date!, TENOR_DAYS));
  expect(bill.open_discrepancies).toBe(0);

  // The LC's utilisation: the bill still counts as drawn, now as an accepted usance bill with its maturity.
  const util = (await call<Utilisation>(finance(), "GET", `/letters-of-credit/${lc.id}/utilisation`)).body;
  expect(Number(util.drawn_amount)).toBe(Number(BILL_AMOUNT));
  expect(Number(util.balance)).toBe(Number(LC_AMOUNT) * 1.05 - Number(BILL_AMOUNT));
  expect(Number(util.utilised_pct)).toBeCloseTo((Number(BILL_AMOUNT) / Number(LC_AMOUNT)) * 100, 1);
  expect(util.drawings).toHaveLength(1);
  expect(util.drawings[0]).toMatchObject({ id: bill.id, status: "accepted", counts_as_drawn: true, maturity_date: bill.maturity_date });

  await page.goto(`/letters-of-credit/${lc.id}?tab=utilisation`);
  const drawings = page.getByRole("table", { name: "Drawings" });
  await expect(drawings).toBeVisible();
  const row = drawings.getByRole("row").filter({ hasText: bill.ref });
  await expect(row.getByText("Accepted")).toBeVisible();
  await expect(row.locator(`time[datetime="${bill.maturity_date}"]`)).toBeVisible();
  await expect(page.getByText("83.33% utilised").first()).toBeVisible();

  // The bank bill's own page shows the maturity too.
  await page.goto(`/bank-submissions/${bill.id}`);
  await expect(page.getByText("Accepted").first()).toBeVisible();
});
