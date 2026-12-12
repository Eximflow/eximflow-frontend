/** #488 The bank's view of a shipping bill: the http requests (create without If-Match, replace with it) and the mock's backend order. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/core/errors";
import { setApiMode } from "@/lib/api/core/config";
import { resetAllMoneyMocks } from "@/lib/api/payments/mock";
import { addDays } from "@/lib/api/payments/dates";
import { proceedsApi } from "@/lib/api/proceeds";
import { listExportProceeds, proceedsMock, resetBankConfirmations } from "@/lib/api/proceeds/mock";
import { dayKey } from "@/lib/dates";
import { setCurrentDemo } from "@/lib/auth/demo";

const OPEN_BILL = "00000000-0000-4000-8061-000000000001";
const CLOSED_BILL = "00000000-0000-4000-8061-000000000006";

beforeEach(() => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  resetAllMoneyMocks();
  resetBankConfirmations();
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

const today = () => dayKey(Date.now());
const failure = async (p: Promise<unknown>) => (await p.then(() => null, (e: unknown) => e)) as ApiError;

describe("http adapter", () => {
  function stub(status: number, body: unknown) {
    const calls: { url: string; method: string; ifMatch: string | null; body: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | Request, init?: RequestInit) => {
        const req = typeof input === "string" ? null : input;
        const headers = new Headers(init?.headers ?? req?.headers);
        const raw = init?.body ?? (req ? await req.clone().text() : null);
        calls.push({ url: typeof input === "string" ? input : input.url, method: (init?.method ?? req?.method ?? "GET").toUpperCase(), ifMatch: headers.get("If-Match"), body: raw ? JSON.parse(String(raw)) : null });
        return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ETag: 'W/"1"' } });
      }),
    );
    return calls;
  }
  const read = { declaration_id: OPEN_BILL, bank_status: "open", confirmed_on: "2026-12-10", note: "Checked", version: 1, updated_at: "2026-12-11T06:40:00Z", updated_by: null };

  it("ac1_http_put_create: the first answer is a PUT with no If-Match", async () => {
    setApiMode("http");
    const calls = stub(201, read);
    const made = await proceedsApi.putBankConfirmation(OPEN_BILL, { bank_status: "open", confirmed_on: "2026-12-10", note: "Checked" });
    expect(made.version).toBe(1);
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("PUT");
    expect(calls[0].url).toMatch(new RegExp(`/export-proceeds/${OPEN_BILL}/bank-confirmation$`));
    expect(calls[0].ifMatch).toBeNull();
    expect(calls[0].body).toEqual({ bank_status: "open", confirmed_on: "2026-12-10", note: "Checked" });
  });

  it("a new answer carries If-Match W/\"<version>\"; a read is a GET; the list sends differs", async () => {
    setApiMode("http");
    const calls = stub(200, { ...read, version: 3 });
    await proceedsApi.putBankConfirmation(OPEN_BILL, { bank_status: "closed", confirmed_on: "2026-12-11" }, 2);
    await proceedsApi.bankConfirmation(OPEN_BILL);
    expect(calls[0].ifMatch).toBe('W/"2"');
    expect(calls[1].method).toBe("GET");
    stub(200, { items: [], next_cursor: null });
    const more = stub(200, { items: [], next_cursor: null });
    await proceedsApi.exportProceeds({ differs: true });
    expect(new URL(more[0].url, "http://x").searchParams.get("differs")).toBe("true");
  });
});

describe("mock adapter (same request shapes, the backend's check order)", () => {
  it("creates without If-Match, replaces with it, and the same body again changes nothing", async () => {
    const made = await proceedsMock.putBankConfirmation(OPEN_BILL, { bank_status: "closed", confirmed_on: today(), note: "Bank statement" });
    expect(made).toMatchObject({ declaration_id: OPEN_BILL, bank_status: "closed", version: 1, note: "Bank statement" });
    expect(await failure(proceedsMock.putBankConfirmation(OPEN_BILL, { bank_status: "open", confirmed_on: today() }))).toMatchObject({ status: 428 });
    expect(await failure(proceedsMock.putBankConfirmation(OPEN_BILL, { bank_status: "open", confirmed_on: today() }, 7))).toMatchObject({ status: 412 });
    const same = await proceedsMock.putBankConfirmation(OPEN_BILL, { bank_status: "closed", confirmed_on: today(), note: "Bank statement" }, 1);
    expect(same.version).toBe(1);
    const next = await proceedsMock.putBankConfirmation(OPEN_BILL, { bank_status: "open", confirmed_on: today() }, 1);
    expect(next).toMatchObject({ version: 2, bank_status: "open", note: null });
    expect(await proceedsMock.bankConfirmation(OPEN_BILL)).toEqual(next);
  });

  it("checks the bill (404) before the date (422) before If-Match, and a missing answer is its own 404", async () => {
    const future = { bank_status: "open" as const, confirmed_on: addDays(today(), 1) };
    const gone = await failure(proceedsMock.putBankConfirmation("00000000-0000-4000-8061-000000000099", future));
    expect([gone.status, gone.code]).toEqual([404, "shipping_bill_not_found"]);
    const late = await failure(proceedsMock.putBankConfirmation(OPEN_BILL, future));
    expect([late.status, late.code]).toEqual([422, "bank_confirmation_date"]);
    await proceedsMock.putBankConfirmation(OPEN_BILL, { bank_status: "open", confirmed_on: today() });
    // With a recorded answer, a future date is still refused before the missing If-Match.
    expect((await failure(proceedsMock.putBankConfirmation(OPEN_BILL, future))).status).toBe(422);
    const none = await failure(proceedsMock.bankConfirmation(CLOSED_BILL));
    expect([none.status, none.code]).toEqual([404, "bank_confirmation_not_found"]);
  });

  it("the closed bill's detail carries its answer whatever it is; differs=false keeps only the rows that agree", async () => {
    await proceedsMock.putBankConfirmation(CLOSED_BILL, { bank_status: "closed", confirmed_on: today() });
    const d = await proceedsMock.exportProceedsDetail(CLOSED_BILL);
    expect(d).toMatchObject({ bank_confirmation: { bank_status: "closed" }, differs_from_records: false });
    expect((await proceedsMock.exportProceedsDetail("00000000-0000-4000-8061-000000000002")).bank_confirmation).toBeNull();
    await proceedsMock.putBankConfirmation(OPEN_BILL, { bank_status: "closed", confirmed_on: today() });
    const agree = listExportProceeds({ differs: false }).items.map((r) => r.declaration_id);
    expect(agree).not.toContain(OPEN_BILL);
    expect(agree).toHaveLength(4);
    expect(listExportProceeds({ differs: true }).items.map((r) => r.declaration_id)).toEqual([OPEN_BILL]);
  });

  it("a note over 500 characters is a 422 at body.note, after the 403 and before the 404; the date sentence is the backend's", async () => {
    const long = "x".repeat(501);
    const tooLong = await failure(proceedsMock.putBankConfirmation("00000000-0000-4000-8061-000000000099", { bank_status: "open", confirmed_on: today(), note: long }));
    expect([tooLong.status, tooLong.problem.errors?.[0]?.loc]).toEqual([422, ["body", "note"]]);
    expect((await proceedsMock.putBankConfirmation(OPEN_BILL, { bank_status: "open", confirmed_on: today(), note: "x".repeat(500) })).version).toBe(1);
    const late = await failure(proceedsMock.putBankConfirmation(CLOSED_BILL, { bank_status: "open", confirmed_on: addDays(today(), 1) }));
    expect(late.message).toBe("The date you checked with the bank can't be after today.");
    setCurrentDemo("demo_admin");
    expect((await failure(proceedsMock.putBankConfirmation(OPEN_BILL, { bank_status: "open", confirmed_on: today(), note: long }))).status).toBe(403);
  });

  it("a read-only role cannot record (403)", async () => {
    setCurrentDemo("demo_admin");
    expect((await failure(proceedsMock.putBankConfirmation(OPEN_BILL, { bank_status: "open", confirmed_on: today() }))).status).toBe(403);
  });

  it("rows carry the answer and differs_from_records; differs filters; a closed bill the bank shows open is listed", async () => {
    expect(listExportProceeds().items.every((r) => !r.differs_from_records && !r.bank_confirmation)).toBe(true);
    await proceedsMock.putBankConfirmation(OPEN_BILL, { bank_status: "closed", confirmed_on: today() });
    const first = listExportProceeds().items.find((r) => r.declaration_id === OPEN_BILL)!;
    expect(first).toMatchObject({ differs_from_records: true, bank_confirmation: { bank_status: "closed" } });
    expect(listExportProceeds({ differs: true }).items.map((r) => r.declaration_id)).toEqual([OPEN_BILL]);
    // Agreeing with our records is not a difference.
    await proceedsMock.putBankConfirmation(OPEN_BILL, { bank_status: "open", confirmed_on: today() }, 1);
    expect(listExportProceeds({ differs: true }).items).toHaveLength(0);

    expect(listExportProceeds().items.some((r) => r.declaration_id === CLOSED_BILL)).toBe(false);
    await proceedsMock.putBankConfirmation(CLOSED_BILL, { bank_status: "open", confirmed_on: today() });
    const page = listExportProceeds({ differs: true });
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({ declaration_id: CLOSED_BILL, open: false, differs_from_records: true, next_action: "none", days_left: null });
    expect(page.totals.reduce((n, t) => n + t.count, 0)).toBe(1);
  });
});
