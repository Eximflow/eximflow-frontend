import { test, type Download, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { aiOff, api, E2E_API_URL, expect, expectToast, signIn } from "./support";

/**
 * Documents write path on the real backend (acceptance steps 7-8): generate the commercial invoice, packing list,
 * bill of exchange and bank covering letter from a shipment; finalise and revise the invoice; upload a received BL
 * draft, type its fields and approve it; read the consistency view of EXP-0409; check the shipment's history.
 *
 * Arranged and asserted through the API, performed through the UI. AI is off for the received-document test
 * (document reading off: the fields are typed by a person). Mock-mode twin: tests/e2e/documents.spec.ts.
 *
 * Shipment EXP-0406 is the demo's letter-of-credit shipment (backend seed: the whole core document set drafts from
 * it), so the covering letter has an LC to present under. EXP-0409 carries the seeded BL-draft mismatches.
 */
test.setTimeout(180_000);

const owner = api("meridian", "owner");
const SHIPMENT_REF = "EXP-0406";
const MISMATCH_REF = "EXP-0409";
const STARTED_AT = new Date();

const GENERATED = [
  { type: "CI", name: "Commercial invoice" },
  { type: "PL", name: "Packing list" },
  { type: "DRAFT", name: "Bill of exchange" },
  { type: "LC_COVER", name: "Bank covering letter" },
] as const;
type GeneratedType = (typeof GENERATED)[number]["type"];

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

async function shipmentByRef(ref: string) {
  const found = await owner.get("/shipments", { query: { q: ref } });
  const row = ("items" in found ? found.items : []).find((s) => s.ref === ref);
  if (!row) throw new Error(`The demo seed has no shipment ${ref}`);
  return row;
}

/** Generated documents of one type on the shipment, newest first. */
async function generatedOf(shipmentId: string, type: GeneratedType) {
  const page = await owner.get("/generated-documents", { query: { shipment_id: shipmentId, type, limit: 50 } });
  return [...page.items].sort((a, b) => b.document_version - a.document_version);
}

/** The latest version that has not been superseded. */
async function latestOf(shipmentId: string, type: GeneratedType) {
  return (await generatedOf(shipmentId, type)).find((g) => g.status !== "superseded");
}

/** The stored file of a document, fetched through its signed download link: a real, non-empty PDF. */
async function expectPdf(documentId: string) {
  const link = await owner.get("/documents/{document_id}/download", { path: { document_id: documentId } });
  const res = await fetch(new URL(link.url, E2E_API_URL));
  expect(res.status, `download of ${documentId}`).toBe(200);
  expect(res.headers.get("content-type") ?? "").toContain("application/pdf");
  const bytes = Buffer.from(await res.arrayBuffer());
  expect(bytes.length).toBeGreaterThan(0);
  expect(bytes.subarray(0, 5).toString("latin1")).toBe("%PDF-");
  return bytes;
}

/** Clicks Download in the viewer and returns the file the browser saved (the app opens the signed link in a new tab). */
async function downloadFromViewer(page: Page, documentId: string): Promise<Buffer> {
  await open(page, `/documents/${documentId}`);
  const saved = new Promise<Download>((resolve) => {
    page.on("download", resolve);
    page.context().on("page", (popup) => popup.on("download", resolve));
  });
  await page.getByRole("button", { name: "Download", exact: true }).first().click();
  const file = test.info().outputPath(`document-${documentId}.pdf`);
  await (await saved).saveAs(file);
  return readFileSync(file);
}

async function open(page: Page, url: string) {
  await page.goto(url, { timeout: 120_000 });
}

test.beforeEach(async ({ page }) => {
  await signIn(page, { workspace: "meridian", person: "owner" });
});

test("AC1 · the invoice, packing list, bill of exchange and covering letter generate from a shipment and download as PDFs", async ({ page }) => {
  const shipment = await shipmentByRef(SHIPMENT_REF);
  for (const { type, name } of GENERATED) {
    await test.step(`${name} (${type})`, async () => {
      const before = await generatedOf(shipment.id, type);
      const current = before.find((g) => g.status !== "superseded");
      const previousBytes = current && await expectPdf(current.document_id);
      const nextVersion = (before[0]?.document_version ?? 0) + 1;

      await open(page, `/documents?generate=1&type=${type}&record=${shipment.id}`);
      const dialog = page.getByRole("dialog", { name: "Generate document" });
      await expect(dialog).toBeVisible({ timeout: 60_000 });
      await expect(dialog.getByText("Prints in")).toBeVisible({ timeout: 30_000 });
      await dialog.getByRole("button", { name: /^Draft / }).click();
      await expect(page).toHaveURL(new RegExp(`/documents/${UUID}/edit$`), { timeout: 90_000 });

      const made = await latestOf(shipment.id, type);
      expect(made, `${type} generated`).toBeDefined();
      if (current && current.document_id === made!.document_id) {
        // An unchanged draft is idempotent. A new document must advance exactly one version.
        expect(made!.document_version).toBe(current.document_version);
        expect((await expectPdf(made!.document_id)).equals(previousBytes!)).toBe(true);
        expect((await generatedOf(shipment.id, type)).map((g) => g.document_id)).toEqual(before.map((g) => g.document_id));
      } else {
        expect(made!.document_version).toBe(nextVersion);
      }
      expect(made!.shipment_id).toBe(shipment.id);
      expect(page.url()).toContain(`/documents/${made!.document_id}/edit`);
      expect(made!.mime_type).toBe("application/pdf");
      const stored = await expectPdf(made!.document_id);

      const bytes = await downloadFromViewer(page, made!.document_id);
      expect(bytes.equals(stored), "download matches the stored version").toBe(true);
      expect(bytes.length, `${name} downloaded from the viewer`).toBeGreaterThan(0);
      expect(bytes.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    });
  }
});

test("AC2 · finalising the invoice locks it; revising with a reason makes version 2 and shows the diff of a changed field", async ({ page }) => {
  const shipment = await shipmentByRef(SHIPMENT_REF);
  // Arrange its own draft invoice, so the test doesn't depend on AC1.
  const draft = await owner.post("/documents/generate", { body: { type: "CI", shipment_id: shipment.id, ai_assist: false } });
  const id = draft.document_id;
  const v1 = draft.document_version;
  const title = `Commercial Invoice ${draft.doc_number}`;

  // Finalise through the editor.
  await open(page, `/documents/${id}/edit`);
  await expect(page.getByRole("heading", { level: 1, name: `Edit · ${title}`, exact: true })).toBeVisible({ timeout: 60_000 });
  const finalise = page.getByRole("button", { name: "Finalise", exact: true });
  await expect(finalise).toBeEnabled({ timeout: 30_000 });
  await finalise.click();
  const confirm = page.getByRole("dialog", { name: /^Finalise Commercial Invoice/ });
  await confirm.getByRole("button", { name: /^Finalise / }).click();
  await expect(page).toHaveURL(new RegExp(`/documents/${id}$`), { timeout: 30_000 });
  await expect(page.getByText(/Finalised .* Read-only/)).toBeVisible();

  // Locked: the backend and the editor both refuse changes.
  const locked = await owner.get("/documents/{document_id}", { path: { document_id: id } });
  expect(locked.locked_at).toBeTruthy();
  expect(locked.status).toBe("issued");
  const data = await owner.raw("GET", `/documents/${id}/data`);
  const etag = data.headers.get("etag") ?? undefined;
  const refused = await owner.raw("PUT", `/documents/${id}/data`, { body: { overrides: {} }, ifMatch: etag });
  expect(refused.status).toBe(409);
  expect(JSON.stringify(refused.body)).toContain("document_locked");
  await open(page, `/documents/${id}/edit`);
  await expect(page.getByRole("heading", { level: 1, name: `Edit · ${title}`, exact: true })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/Finalised .* Read-only/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Finalise", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save changes" })).toHaveCount(0);

  // Revise from the viewer: a reason is required.
  await open(page, `/documents/${id}`);
  await page.getByRole("button", { name: "Revise" }).click();
  const revise = page.getByRole("dialog", { name: /^Revise Commercial Invoice/ });
  await revise.getByRole("button", { name: `Make version ${v1 + 1}` }).click();
  await expect(revise.getByText("Say why, in a few words.")).toBeVisible();
  const reason = "The buyer's PO number changed";
  await revise.getByLabel("Why it's being revised").fill(reason);
  await revise.getByRole("button", { name: `Make version ${v1 + 1}` }).click();
  await expect(page).toHaveURL(/\/edit$/, { timeout: 60_000 });
  await expect(page.getByRole("heading", { level: 1, name: `Edit · ${title}`, exact: true })).toBeVisible();
  await expect(page.getByText(`v${v1 + 1}`).first()).toBeVisible();

  // The new version is current, the old one stays locked.
  const revised = (await generatedOf(shipment.id, "CI")).find((g) => g.document_version === v1 + 1)!;
  expect(revised.document_id).not.toBe(id);
  expect(page.url()).toContain(`/documents/${revised.document_id}/edit`);
  const versions = await owner.get("/documents/{document_id}/versions", { path: { document_id: revised.document_id } });
  expect(versions.find((v) => v.version === v1 + 1)?.revision_reason).toBe(reason);
  expect((await owner.get("/documents/{document_id}", { path: { document_id: id } })).locked_at).toBeTruthy();

  // Change a field on version 2 (the seed's shipment has no buyer PO, so the incoterm place) and save it: the diff must show that field, old to new.
  const PO_PATH = "master.incoterm_place";
  const po = "Antwerp, E2E dock 7";
  await page.getByLabel("Incoterm place", { exact: true }).fill(po);
  await page.getByLabel("Why (logged with the change)").fill("Berth changed by the terminal");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect
    .poll(async () => (await owner.get("/documents/{document_id}/data", { path: { document_id: revised.document_id } })).overrides.map((o) => o.path))
    .toContain(PO_PATH);

  const diff = await owner.get("/documents/{document_id}/diff", { path: { document_id: revised.document_id } });
  expect(diff.against_id).toBe(id);
  const change = diff.changes.find((c) => c.path === PO_PATH);
  expect(change, `diff lists ${PO_PATH}; changes: ${JSON.stringify(diff.changes)}`).toBeDefined();
  expect(change!.new).toBe(po);
  expect(change!.old ?? null).not.toBe(po);

  await page.getByRole("tab", { name: "Compare" }).click();
  const region = page.getByRole("region", { name: `v${v1} → v${v1 + 1}` });
  await expect(region).toBeVisible({ timeout: 30_000 });
  await expect(region).toContainText(po);
  if (change!.label) await expect(region).toContainText(change!.label);
  await expect(region).not.toContainText("No differences.");
});

test.describe("AC3 · a received BL draft", () => {
  let restoreAi: () => Promise<void>;
  test.beforeAll(async () => {
    restoreAi = await aiOff("meridian");
  });
  test.afterAll(async () => {
    await restoreAi();
  });

  test("uploading it stores it on the shipment; typing its fields and approving it marks it approved", async ({ page }) => {
    const shipment = await shipmentByRef(SHIPMENT_REF);
    // A repeated byte-identical upload is intentionally deduplicated. Give each run a distinct PDF
    // comment after the xref table, preserving every object offset and the original visible content.
    const source = readFileSync(path.join(__dirname, "fixtures", "bl-draft.pdf"));
    const at = source.lastIndexOf("startxref");
    expect(at).toBeGreaterThan(0);
    const fixture = Buffer.concat([source.subarray(0, at), Buffer.from(`% QA ${Date.now()}\n`), source.subarray(at)]);
    const before = await owner.get("/documents", { query: { shipment_id: shipment.id, document_type_code: "BL_DRAFT" } });

    await open(page, `/documents?upload=1&shipment=${shipment.id}`);
    const dialog = page.getByRole("dialog", { name: "Upload document" });
    await expect(dialog).toBeVisible({ timeout: 60_000 });
    await dialog.locator('input[type="file"]').setInputFiles({ name: "BL-draft-EXP-0406.pdf", mimeType: "application/pdf", buffer: fixture });
    await expect(dialog.getByText("Guessed from the file name. Change it if it's wrong.")).toBeVisible();
    await dialog.getByLabel("Document number").fill(`BL-E2E-${Date.now()}`);
    await dialog.getByRole("button", { name: "Upload document" }).click();
    await expectToast(page, /^Uploaded Bill of Lading — draft/);
    await expect(dialog).toBeHidden();

    // Stored on the shipment, as a received document waiting for review.
    const after = await owner.get("/documents", { query: { shipment_id: shipment.id, document_type_code: "BL_DRAFT" } });
    const added = after.items.filter((d) => !before.items.some((b) => b.id === d.id));
    expect(added, "the upload adds one BL draft to the shipment").toHaveLength(1);
    const doc = added[0]!;
    expect(doc.source).toBe("received");
    expect(doc.shipment_id).toBe(shipment.id);
    expect(doc.status).toBe("in_review");
    await expectPdf(doc.id);

    // Document reading is off: the fields are typed by a person, then the document is approved.
    await open(page, `/documents/${doc.id}/review`);
    await expect(page.getByText("Document reading is off for this workspace. Type the fields yourself.").first()).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("Read by AI")).toHaveCount(0);
    const typed: { key: string; label: string; value: string }[] = [];
    for (let i = 0; i < 2; i++) {
      const missing = (await owner.get("/documents/{document_id}/fields", { path: { document_id: doc.id } })).missing[0];
      expect(missing, "the BL draft has an expected field still to type").toBeDefined();
      await page.getByRole("button", { name: "Add", exact: true }).first().click();
      const input = page.getByRole("textbox", { name: /^Value of / });
      await expect(input).toBeVisible();
      const value = `E2E value ${i + 1}`;
      typed.push({ key: missing!.key, label: missing!.label, value });
      await input.fill(value);
      await input.press("Enter");
      await expectToast(page, new RegExp(`^Added ${missing!.label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
      await expect(input).toHaveCount(0);
    }
    const stored = (await owner.get("/documents/{document_id}/fields", { path: { document_id: doc.id } })).groups.flatMap((g) => g.fields);
    for (const { key, value } of typed) {
      const f = stored.find((x) => x.key === key);
      expect(f, `field ${key} stored; stored fields: ${JSON.stringify(stored.map((x) => [x.key, x.value, x.status]))}`).toBeDefined();
      expect(f!.value).toBe(value);
      expect(f!.status).toBe("corrected");
    }

    await page.getByRole("button", { name: "Approve" }).filter({ visible: true }).first().click();
    await expectToast(page, /^Approved Bill of Lading — draft/);
    const approved = await owner.get("/documents/{document_id}", { path: { document_id: doc.id } });
    expect(approved.status).toBe("approved");
    await checkActivity(page, shipment.id);
  });
});

test("AC4 · the consistency view lists the mismatches the seed creates for EXP-0409", async ({ page }) => {
  const shipment = await shipmentByRef(MISMATCH_REF);
  const view = await owner.get("/shipments/{shipment_id}/consistency", { path: { shipment_id: shipment.id } });
  const mismatches = view.rows.filter((r) => r.status === "mismatch");
  expect(mismatches.map((r) => r.field_key), "the seeded BL draft disagrees with the records").toEqual(expect.arrayContaining(["goods.hs_code", "consignee.text"]));
  expect(view.summary.mismatched_fields).toBeGreaterThanOrEqual(2);

  await open(page, `/shipments/${shipment.id}/consistency`);
  await expect(page.getByRole("heading", { level: 1, name: `Compare documents · ${MISMATCH_REF}` })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("differ").first()).toBeVisible();
  const matrix = page.getByRole("table", { name: "Fields across the shipment's documents" });
  const rowOf = (label: string) => matrix.locator('th[scope="row"]').filter({ has: page.getByText(label, { exact: true }) });
  for (const row of mismatches.filter((r) => ["goods.hs_code", "consignee.text"].includes(r.field_key))) {
    const header = rowOf(row.label);
    await expect(header).toBeVisible();
    await expect(header).toContainText("Differs");
  }
  const hs = mismatches.find((r) => r.field_key === "goods.hs_code")!;
  await rowOf(hs.label).getByRole("button").click();
  await expect(page.getByRole("region", { name: `${hs.label} across the documents` })).toBeVisible();
});

test("AC4b · the consistency view opens from a shipment reference route", async ({ page }) => {
  await open(page, `/shipments/${MISMATCH_REF}/consistency`);
  await expect(page.getByRole("heading", { level: 1, name: `Compare documents · ${MISMATCH_REF}` })).toBeVisible({ timeout: 60_000 });
});

async function checkActivity(page: Page, shipmentId: string) {
  const timeline = await owner.get("/shipments/{shipment_id}/timeline", { path: { shipment_id: shipmentId } });
  const recent = timeline.items.filter((i) => new Date(i.at) >= STARTED_AT);
  const summary = JSON.stringify(recent.map((i) => `${i.type}: ${i.label}`));
  const documentLines = recent.filter((i) => /document/i.test(`${i.type} ${i.label}`));
  expect(documentLines.length, `shipment timeline entries since the run started: ${summary}`).toBeGreaterThan(0);

  await open(page, `/shipments/${SHIPMENT_REF}/history`);
  await expect(page.getByRole("heading", { name: "History" }).first()).toBeVisible({ timeout: 60_000 });
  await page.getByRole("tab", { name: "Activity" }).click();
  await expect(page.getByText(documentLines[0]!.label).first()).toBeVisible();
  await expect(page.getByText("Document uploaded", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Document approved", { exact: true }).first()).toBeVisible();
}

test("AC5 · the document actions appear in the shipment's history", async ({ page }) => {
  const shipment = await shipmentByRef(SHIPMENT_REF);
  await checkActivity(page, shipment.id);
});
