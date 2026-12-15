import "@/components/ui/__tests__/helpers";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { NewBillDialog } from "@/components/bank/new-bill-dialog";
import { setApiMode } from "@/lib/api/core/config";
import { approveLcApplication, lcMock, lettersOfCreditApi, resetTradeFinanceDb } from "@/lib/api/lc";
import { LC_IDS } from "@/lib/api/lc/fixtures";
import { IMPORT_LC_IDS } from "@/lib/api/lc/mock-db";
import { resetPurchasingMock } from "@/lib/api/purchasing";
import { poId } from "@/lib/api/purchasing/fixtures";
import { salesOrdersHttp } from "@/lib/api/sales-orders";
import { setCurrentDemo } from "@/lib/auth/demo";
import { LcRecord } from "../lc-record";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => "/letters-of-credit", useSearchParams: () => new URLSearchParams() }));

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

beforeEach(() => {
  resetTradeFinanceDb();
  resetPurchasingMock();
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  push.mockClear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setApiMode(null);
  setCurrentDemo(null);
});

async function draftLc() {
  return lettersOfCreditApi.applyFromPurchaseOrder(poId(5), { expiry_date: day(90) });
}

describe("ac3_application_and_issue (the record page)", () => {
  it("Submit application shows Sent for approval with the approval link and the LC stays a draft", async () => {
    const lc = await draftLc();
    renderWithProviders(<LcRecord id={lc.id} />);
    fireEvent.click(await screen.findByRole("button", { name: "Submit application" }));
    expect((await screen.findAllByText("Sent for approval")).length).toBeGreaterThan(0);
    expect((await screen.findAllByRole("link", { name: "Open approval" }))[0].getAttribute("href")).toMatch(/^\/approvals\?id=/);
    expect((await lettersOfCreditApi.get(lc.id)).status).toBe("application_draft");
    expect(screen.queryByRole("button", { name: "Record issued" })).toBeNull();
  });

  it("Record issued is offered once applied, needs number and date, and PATCHes then transitions", async () => {
    const lc = await draftLc();
    await lettersOfCreditApi.submitApplication(lc.id, lc.version);
    approveLcApplication(lc.id);
    const order: string[] = [];
    const realUpdate = lcMock.update.bind(lcMock);
    const realTransition = lcMock.transition.bind(lcMock);
    vi.spyOn(lcMock, "update").mockImplementation(async (...a) => (order.push("patch"), realUpdate(...a)));
    vi.spyOn(lcMock, "transition").mockImplementation(async (...a) => (order.push("transition"), realTransition(...a)));
    renderWithProviders(<LcRecord id={lc.id} />);
    fireEvent.click(await screen.findByRole("button", { name: "Record issued" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Record issued" }));
    expect((await within(dialog).findAllByText("Required")).length).toBeGreaterThan(0);
    expect(order).toEqual([]);
    fireEvent.change(within(dialog).getByLabelText(/LC number/), { target: { value: "HTB/ILC/26/01000" } });
    const date = within(dialog).getByLabelText(/Issue date/);
    fireEvent.change(date, { target: { value: "today" } });
    fireEvent.blur(date);
    fireEvent.click(within(dialog).getByRole("button", { name: "Record issued" }));
    await waitFor(() => expect(order).toEqual(["patch", "transition"]));
    await waitFor(async () => expect((await lettersOfCreditApi.get(lc.id)).status).toBe("issued"));
  });

  it("an issued import LC offers no export actions; amendment_requested and utilized show only the move back to issued", async () => {
    const issued = await lettersOfCreditApi.get(IMPORT_LC_IDS.ningbo);
    const moved = (await lettersOfCreditApi.transition(issued.id, { to: "amendment_requested" }, issued.version)) as typeof issued;
    renderWithProviders(<LcRecord id={issued.id} />);
    await screen.findByRole("button", { name: "Mark issued" });
    expect(screen.queryByText("New bank submission")).toBeNull();
    expect(screen.queryByRole("button", { name: "Record amendment" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Record amendment" })).toBeNull();
    expect(screen.queryByRole("tab", { name: /Amendments/ })).toBeNull();
    expect(moved.status).toBe("amendment_requested");
  });

  it("without finance:write the applicant actions are hidden", async () => {
    const lc = await draftLc();
    setCurrentDemo("demo_sales");
    renderWithProviders(<LcRecord id={lc.id} />);
    await screen.findAllByText("Application draft");
    expect(screen.queryByRole("button", { name: "Submit application" })).toBeNull();
  });
});

describe("beneficiary LC record (regression)", () => {
  it("keeps the export tabs and the New bank submission action", async () => {
    renderWithProviders(<LcRecord id={LC_IDS.alNoor} />);
    await screen.findAllByText("GPB/ILC/26/04417");
    for (const name of [/Terms/, /Required documents/, /Scrutiny/, /Amendments/, /Utilisation/, /Presentations/, /History/]) expect(screen.getByRole("tab", { name })).toBeTruthy();
    expect(screen.getByRole("link", { name: "New bank submission" })).toBeTruthy();
  });
});

describe("export-only LC lookups send role beneficiary", () => {
  it("the bill picker asks for beneficiary LCs only, so an import LC is never offered", async () => {
    const list = vi.spyOn(lcMock, "list");
    renderWithProviders(<NewBillDialog open onClose={vi.fn()} onCreated={vi.fn()} />);
    await waitFor(() => expect(list).toHaveBeenCalled());
    expect(list.mock.calls.every(([q]) => q?.role === "beneficiary")).toBe(true);
    const offered = (await lettersOfCreditApi.list({ role: "beneficiary" })).items;
    expect(offered.some((l) => l.id === IMPORT_LC_IDS.ningbo)).toBe(false);
  });

  it("sales order payments ask the LC list for beneficiary LCs", async () => {
    setApiMode("http");
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (u: string) => {
        urls.push(String(u));
        const body = String(u).includes("letters-of-credit") ? { items: [], next_cursor: null } : String(u).includes("invoices") ? { items: [], next_cursor: null } : { id: "so-1", customer_id: "c-1" };
        return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
      }),
    );
    await salesOrdersHttp.payments("so-1");
    const lc = urls.find((u) => u.includes("letters-of-credit"))!;
    expect(new URL(lc, "http://x").searchParams.get("role")).toBe("beneficiary");
  });
});


describe("LC header utilisation", () => {
  it.each([LC_IDS.alNoor, IMPORT_LC_IDS.ningbo])("uses drawn over face value before a separate utilisation response for %s", async (id) => {
    const lc = await lettersOfCreditApi.get(id);
    vi.spyOn(lcMock, "get").mockResolvedValue({ ...lc, amount: "15000.00", balance: "3250.00", tolerance_plus_pct: "5", utilised_amount: "12500.00" });
    const usage = vi.spyOn(lcMock, "utilisation").mockImplementation(() => new Promise(() => {}));
    renderWithProviders(<LcRecord id={id} />);
    expect((await screen.findAllByText("83.33%")).length).toBeGreaterThan(0);
    expect(usage).toHaveBeenCalledTimes(lc.role === "applicant" ? 0 : 1);
  });

  it("does not invent a zero percentage when the LC does not state its drawing", async () => {
    const lc = await lettersOfCreditApi.get(IMPORT_LC_IDS.ningbo);
    vi.spyOn(lcMock, "get").mockResolvedValue({ ...lc, utilised_amount: null });
    renderWithProviders(<LcRecord id={lc.id} />);
    await screen.findAllByText(lc.lc_number!);
    expect(screen.getByText("Utilised", { selector: "dt" }).nextElementSibling).toHaveTextContent("Not stated");
  });
});
