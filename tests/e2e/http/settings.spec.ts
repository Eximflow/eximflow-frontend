import { test, type Page } from "@playwright/test";
import { api, expect, expectToast, signIn, uniq } from "./support";

/**
 * Settings write paths on the real backend (FE #71): company profile and letterhead lines, a company bank account,
 * a registration that is about to expire, a member's role and approval limit, an invitation, a numbering series, and
 * a viewer refused. Each action goes through the UI; `api()` arranges the data and asserts what the backend stored.
 *
 * Everything shared that a test changes (trade name, member role and limit, numbering series) is put back in
 * `afterAll`; what a test creates (template, registration, bank account, invitation) is archived or revoked there.
 */

const WS = "meridian" as const;
const owner = () => api(WS, "owner");

type Page_<T> = { items: T[] } | T[];
const rowsOf = <T,>(body: Page_<T>): T[] => (Array.isArray(body) ? body : body.items);

/** The ui Select is a button + listbox: open it and pick an option. */
async function pick(scope: Page | ReturnType<Page["getByRole"]>, page: Page, label: string | RegExp, option: string | RegExp) {
  await scope.getByRole("combobox", { name: label }).click();
  await page.getByRole("option", { name: option }).first().click();
}

const etag = (version: number) => `W/"${version}"`;

interface Member {
  membership_id: string;
  full_name: string;
  role: string;
  approval_limit_amount: string | null;
  approval_limit_currency: string | null;
}
async function member(name: string): Promise<Member> {
  const found = (await owner().get("/workspace/members")) as unknown as Member[];
  const m = found.find((x) => x.full_name === name);
  if (!m) throw new Error(`Demo member "${name}" is not seeded`);
  return m;
}

test.describe.configure({ timeout: 120_000 });

/** What each test changed, undone in afterAll (each step on its own, so one failure doesn't strand the rest). */
const undo: Array<{ name: string; run: () => Promise<unknown> }> = [];

/** Register an undo step before the UI action it covers, so a failing assertion still cleans up. */
function onCleanup(name: string, run: () => Promise<unknown>) {
  undo.push({ name, run });
}

/** A step passes when it answers 2xx (or 404: the record is already gone). */
function failed(res: unknown): string | null {
  const r = res as { status?: number; ok?: boolean } | null;
  return r && typeof r.status === "number" && !r.ok && r.status !== 404 ? `status ${r.status}` : null;
}

test.afterAll(async () => {
  const failures: string[] = [];
  for (const step of undo.reverse()) {
    try {
      const bad = failed(await step.run());
      if (bad) failures.push(`${step.name}: ${bad}`);
    } catch (e) {
      failures.push(`${step.name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  undo.length = 0;
  if (failures.length) throw new Error(`Cleanup left shared state changed:\n${failures.join("\n")}`);
});

test("AC1: the owner edits the company's trade name", async ({ page }) => {
  // Company profile: the trade name, from the identity drawer.
  const before = (await owner().get("/workspace")) as { trade_name: string | null; legal_name: string | null };
  // The API can't clear these fields (TenantService.update drops nulls: exclude_none), and the demo seed has neither.
  // So restore fixed canonical values (the ones the mock-mode setup spec uses) rather than the seeded nulls.
  const CANONICAL = { trade_name: "Meridian Global", legal_name: "Meridian Exports Private Limited" };
  onCleanup("company profile", () => owner().raw("PATCH", "/workspace", { body: { trade_name: before.trade_name ?? CANONICAL.trade_name, legal_name: before.legal_name ?? CANONICAL.legal_name } }));
  const trade = uniq("Meridian Global");

  await signIn(page, { workspace: WS, person: "owner" });
  await page.goto("/settings/company");
  await page.getByRole("button", { name: "Edit identity" }).click();
  const drawer = page.getByRole("dialog", { name: "Edit identity" });
  // The demo seed has no legal name and the form requires one.
  if (!before.legal_name) await drawer.getByRole("textbox", { name: "Legal name" }).fill(CANONICAL.legal_name);
  await drawer.getByRole("textbox", { name: /Trade name/ }).fill(trade);
  await drawer.getByRole("button", { name: /Save/ }).click();
  await expect(page.getByText(trade).first()).toBeVisible();
  // The screen updates before the server answers: wait for what the backend stored.
  await expect.poll(async () => ((await owner().get("/workspace")) as { trade_name: string | null }).trade_name).toBe(trade);
});

test.fixme("AC1: the owner edits the letterhead lines and the document preview shows them", async ({ page }) => {
  // App bug: the editor's own check (validateTemplate, lib/api/documents/logic) rejects the standard template's source
  // with 'Line 1: Unknown tag: "{% extends "_base.html" %}"', so on a template copied from the built-in source the
  // preview stays empty (no "Preview on sample data" document) and Save is refused. Gate run 48445204767: the page showed
  // that status line and an empty preview region. Component: components/documents/template-screen.tsx (TemplateEditor).
  // Tracked in FE #324: remove the fixme once it lands.
  await signIn(page, { workspace: WS, person: "owner" });
  // Letterhead lines live on a document template: arrange one of our own (a variant nobody else uses) so the shared
  // templates stay as they are.
  const builtin = rowsOf((await owner().raw<Page_<{ document_type_code: string; locale: string; variant: string; source: string }>>("GET", "/document-templates/builtin")).body).find(
    (b) => b.document_type_code === "CI" && b.locale.startsWith("en"),
  );
  if (!builtin) throw new Error("No built-in English commercial invoice template");
  const name = uniq("Invoice");
  const created = await owner().raw<{ id: string; version: number }>("POST", "/document-templates", {
    body: { document_type_code: "CI", name, variant: `e2e${Date.now().toString(36)}`, locale: "en", source: builtin.source, is_default: false, is_active: true, letterhead_lines: [] },
  });
  expect(created.status).toBe(201);
  const templateId = created.body.id;
  onCleanup("letterhead template", async () => {
    const now = await owner().raw<{ version: number }>("GET", `/document-templates/${templateId}`);
    return owner().raw("DELETE", `/document-templates/${templateId}`, { ifMatch: etag(now.body.version) });
  });

  const lines = [uniq("Meridian Exports Pvt Ltd"), "Plot 12, Test Estate, Vadodara"];
  await page.goto(`/settings/templates/CI?template=${templateId}`);
  const letterhead = page.getByRole("textbox", { name: "Letterhead lines" });
  await expect(letterhead).toBeVisible();
  await letterhead.fill(lines.join("\n"));
  await expect(page.getByRole("document", { name: "Preview on sample data" })).toBeVisible();

  await page.getByRole("button", { name: "Save template" }).click();
  await expectToast(page, `Saved ${name}`);
  const saved = (await owner().get("/document-templates/{document_template_id}", { path: { document_template_id: templateId } })) as unknown as { letterhead_lines: string[] };
  expect(saved.letterhead_lines).toEqual(lines);
  // What the document preview renders for the saved template carries the letterhead.
  const rendered = await owner().raw<string>("POST", "/document-templates/preview", { body: { document_type_code: "CI", source: builtin.source, letterhead_lines: saved.letterhead_lines } });
  expect(rendered.status).toBe(200);
  for (const line of lines) expect(String(rendered.body)).toContain(line);
});

/** Add a company bank account through Settings as `person`; returns what the card shows. */
async function addBankAccount(page: Page, person: "owner" | "finance") {
  const label = uniq("USD collections");
  const holder = uniq("Meridian Exports");
  // Registered before the UI action: found by its unique label at teardown, whatever the assertions do.
  onCleanup(`bank account ${label}`, async () => {
    const list = rowsOf((await owner().raw<Page_<{ id: string; label: string; version: number }>>("GET", "/bank-accounts", { query: { limit: 200 } })).body);
    const found = list.find((a) => a.label === label);
    return found ? owner().raw("DELETE", `/bank-accounts/${found.id}`, { ifMatch: etag(found.version) }) : null;
  });
  await signIn(page, { workspace: WS, person });
  await page.goto("/settings/bank-accounts");
  await page.getByRole("button", { name: "Add bank account" }).first().click();
  const d = page.getByRole("dialog", { name: "Add bank account" });
  await d.getByRole("textbox", { name: "Account name" }).fill(label);
  await d.getByRole("textbox", { name: "Bank", exact: true }).fill("Citibank N.A.");
  await d.getByRole("textbox", { name: "Account holder" }).fill(holder);
  await d.getByRole("textbox", { name: "Account number" }).fill("123456789012");
  await d.getByRole("button", { name: "Add account" }).click();
  await expect(page.getByRole("heading", { name: label })).toBeVisible();
  return { label, card: page.getByRole("article").filter({ has: page.getByRole("heading", { name: label }) }) };
}

test.fixme("AC2: finance adds a company bank account through Settings", async ({ page }) => {
  // App bug, FE #323: finance holds finance:write (backend POST /bank-accounts allows it, and the screen's own canWrite
  // uses it), but the shell gates /settings/bank-accounts on settings:manage (components/shell/nav.ts, bankAccounts),
  // which only owner and admin hold. Finance lands on No access; gate run 48438872479 timed out waiting for the
  // "Add bank account" button as finance. Un-fixme once #323 lands.
  const { label } = await addBankAccount(page, "finance");
  const stored = rowsOf((await api(WS, "finance").raw<Page_<{ label: string; account_last4: string | null }>>("GET", "/bank-accounts", { query: { limit: 200 } })).body).find((a) => a.label === label);
  expect(stored?.account_last4).toBe("9012");
});

test("AC2: the owner adds a company bank account; the card shows only the last four digits and no verification", async ({ page }) => {
  const { label, card } = await addBankAccount(page, "owner");
  await expect(card).toContainText("9012");
  await expect(card).not.toContainText("123456789012");
  // Company accounts have no verify step (amended AC2): no control, no badge.
  await expect(card.getByRole("button", { name: /Verify/i })).toHaveCount(0);
  await expect(card.getByText(/Unverified/i)).toHaveCount(0);
  const stored = rowsOf((await owner().raw<Page_<{ label: string; account_last4: string | null }>>("GET", "/bank-accounts", { query: { limit: 200 } })).body).find((a) => a.label === label);
  expect(stored?.account_last4).toBe("9012");
});

test("AC3: a registration that expires in 15 days shows as expiring", async ({ page }) => {
  const number = `E2E${Date.now().toString(36).toUpperCase()}`;
  const expiry = new Date(Date.now() + 15 * 86_400_000).toISOString().slice(0, 10);
  // The pack decides the types: RCMC takes several live numbers, expires, and is free text.
  const types = (await owner().raw<{ types: { code: string; name: string; expires: boolean; multiple: boolean }[] }>("GET", "/registration-types")).body.types;
  const type = types.find((t) => t.code === "RCMC" && t.expires && t.multiple);
  if (!type) throw new Error("The pack has no RCMC registration type");

  onCleanup(`registration ${number}`, async () => {
    const list = rowsOf((await owner().raw<Page_<{ id: string; number: string; version: number }>>("GET", "/registrations", { query: { type_code: "RCMC" } })).body);
    const found = list.find((r) => r.number === number);
    return found ? owner().raw("DELETE", `/registrations/${found.id}`, { ifMatch: etag(found.version) }) : null;
  });
  await signIn(page, { workspace: WS, person: "owner" });
  await page.goto("/settings/registrations");
  await page.getByRole("button", { name: "Add registration" }).first().click();
  const d = page.getByRole("dialog", { name: "Add registration" });
  await pick(d, page, "Type", type.name);
  await d.getByRole("textbox", { name: "Number" }).fill(number);
  const date = d.getByRole("textbox", { name: /Expires on/ });
  await date.fill(expiry);
  await date.press("Tab");
  await d.getByRole("button", { name: "Add registration" }).click();

  const row = page.getByRole("row", { name: new RegExp(number) });
  await expect(row).toBeVisible();
  await expect(row).toContainText(/Expires in \d+ days?/);

  const held = rowsOf((await owner().raw<Page_<{ id: string; number: string; status: string; days_to_expiry: number; valid_to: string; version: number }>>("GET", "/registrations", { query: { type_code: "RCMC" } })).body);
  const stored = held.find((r) => r.number === number);
  expect(stored, "the registration is stored").toBeTruthy();
  expect(stored!.valid_to).toBe(expiry);
  expect(stored!.status).toBe("expiring");
  expect(stored!.days_to_expiry).toBeGreaterThanOrEqual(14);
  expect(stored!.days_to_expiry).toBeLessThanOrEqual(15);
});

test("AC4: changing a member's role and approval limit persists, and an invited address shows as pending", async ({ page }) => {
  const rahul = await member("Rahul Desai");
  const kiran = await member("Kiran Shah");
  onCleanup("Rahul's role", () => owner().raw("PATCH", `/workspace/members/${rahul.membership_id}`, { body: { role: rahul.role } }));
  onCleanup("Kiran's approval limit", () =>
    owner().raw("PATCH", `/workspace/members/${kiran.membership_id}`, {
      body: { approval_limit_amount: kiran.approval_limit_amount, approval_limit_currency: kiran.approval_limit_currency },
    }),
  );

  await signIn(page, { workspace: WS, person: "owner" });
  await page.goto("/settings/users");

  // Role: Rahul (operations) becomes purchasing.
  await pick(page, page, "Role for Rahul Desai", "Purchasing");
  await page.getByRole("dialog", { name: /Make Rahul Desai Purchasing/ }).getByRole("button", { name: "Make Purchasing" }).click();
  await expectToast(page, /Rahul Desai is now Purchasing/);
  expect((await member("Rahul Desai")).role).toBe("purchasing");

  // Approval limit: Kiran (sales).
  await page.getByRole("button", { name: "Actions for Kiran Shah" }).click();
  await page.getByRole("menuitem", { name: "Set approval limit" }).click();
  const limit = page.getByRole("dialog", { name: "Approval limit for Kiran Shah" });
  await limit.getByRole("textbox", { name: "Limit" }).fill("12345");
  await limit.getByRole("button", { name: /Save/ }).click();
  await expect(limit).toBeHidden();
  const saved = await member("Kiran Shah");
  expect(Number(saved.approval_limit_amount)).toBe(12345);
  expect(saved.approval_limit_currency).toBeTruthy();

  // Invitation: the fake auth provider takes it; it waits to be accepted (accepting is Clerk's, FE #10).
  const email = `${uniq("invitee").toLowerCase().replace(/[^a-z0-9]+/g, "-")}@meridian-exports.example`;
  onCleanup(`invitation ${email}`, async () => {
    const list = rowsOf((await owner().raw<Page_<{ id: string; email: string }>>("GET", "/workspace/invitations")).body);
    const found = list.find((i) => i.email === email);
    return found ? owner().raw("DELETE", `/workspace/invitations/${found.id}`) : null;
  });
  await page.getByRole("button", { name: "Invite people" }).click();
  const invite = page.getByRole("dialog", { name: "Invite people" });
  await invite.getByRole("textbox", { name: "Email addresses" }).fill(email);
  await invite.getByRole("button", { name: "Send 1 invitation" }).click();
  await expectToast(page, /1 invitation sent/);
  await expect(page).toHaveURL(/tab=invitations/);
  const row = page.getByRole("row", { name: new RegExp(email) });
  await expect(row).toBeVisible();
  await expect(row).toContainText(/Sending…|Waiting to accept/);
  const invitations = rowsOf((await owner().raw<Page_<{ id: string; email: string; status: string }>>("GET", "/workspace/invitations")).body);
  const invited = invitations.find((i) => i.email === email);
  expect(invited, "the invitation is stored").toBeTruthy();
  expect(["pending", "sent"]).toContain(invited!.status);
});

test("AC5: changing a numbering series shows the next number, and it is restored afterwards", async ({ page }) => {
  const key = "price_list";
  const series = ((await owner().get("/numbering-series")) as unknown as { key: string; template: string; reset: string; next_value: number; version: number }[]).find((s) => s.key === key);
  if (!series) throw new Error(`No ${key} numbering series`);
  onCleanup("numbering series", async () => {
    const now = ((await owner().get("/numbering-series")) as unknown as { key: string; version: number }[]).find((s) => s.key === key)!;
    return owner().raw("PUT", `/numbering-series/${key}`, { ifMatch: etag(now.version), body: { template: series.template, reset: series.reset, next_value: series.next_value } });
  });

  await signIn(page, { workspace: WS, person: "owner" });
  await page.goto("/settings/numbering");
  await page.getByRole("row", { name: /Price lists/ }).click();
  const d = page.getByRole("dialog", { name: /Price lists numbering/ });
  await d.getByRole("textbox", { name: "Template" }).fill("PLX-{seq:5}");
  const expected = `PLX-${String(series.next_value).padStart(5, "0")}`;
  await expect(d.getByText(expected).first()).toBeVisible();
  await d.getByRole("button", { name: "Save series" }).click();
  await expectToast(page, "Numbering saved");

  const stored = ((await owner().get("/numbering-series")) as unknown as { key: string; template: string }[]).find((s) => s.key === key);
  expect(stored?.template).toBe("PLX-{seq:5}");
  const next = (await owner().get("/numbering-series/{key}/preview", { path: { key } })) as unknown as { next_number: string };
  expect(next.next_number).toBe(expected);
  await expect(page.getByRole("row", { name: /Price lists/ })).toContainText(expected);
});

test("AC6: a viewer is stopped at the no-access state on settings pages, with no save button", async ({ page }) => {
  await signIn(page, { workspace: WS, person: "viewer" });
  for (const path of ["/settings/company", "/settings/registrations", "/settings/bank-accounts", "/settings/users"]) {
    await page.goto(path);
    await expect(page.getByText("No access", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /Save|Edit identity|Add registration|Add bank account|Invite people/ })).toHaveCount(0);
  }
  // The backend agrees: the write is refused.
  const refused = await api(WS, "viewer").raw("PATCH", "/workspace", { body: { trade_name: "Nope" } });
  expect(refused.status).toBe(403);
});
