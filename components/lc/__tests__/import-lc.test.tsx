import "@/components/ui/__tests__/helpers";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { ApiError } from "@/lib/api/core/errors";
import { approveLcApplication, lettersOfCreditApi, resetTradeFinanceDb, type LetterOfCredit } from "@/lib/api/lc";
import { IMPORT_LC_IDS } from "@/lib/api/lc/mock-db";
import { poId } from "@/lib/api/purchasing/fixtures";
import { setCurrentDemo } from "@/lib/auth/demo";
import { ApplyImportLcDialog } from "../apply-import-lc-dialog";
import { LcRegister } from "../lc-register";
import { PresentationsReceived } from "../presentations-received";

const push = vi.fn();
const replace = vi.fn();
let search = "role=import";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace, refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => "/letters-of-credit", useSearchParams: () => new URLSearchParams(search) }));

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
async function code(p: Promise<unknown>): Promise<string | undefined> {
  try {
    await p;
  } catch (e) {
    if (e instanceof ApiError) return e.code;
    throw e;
  }
  return undefined;
}

beforeEach(() => {
  resetTradeFinanceDb();
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  push.mockClear();
  replace.mockClear();
  search = "role=import";
});
afterEach(() => {
  cleanup();
  setApiMode(null);
  setCurrentDemo(null);
});

describe("ac1_import_tab", () => {
  it("lists only applicant LCs on the Import tab and only export LCs on the Export tab", async () => {
    const imp = await lettersOfCreditApi.list({ role: "applicant" });
    expect(imp.items.length).toBeGreaterThan(0);
    expect(imp.items.every((l) => l.role === "applicant")).toBe(true);
    const exp = await lettersOfCreditApi.list({ role: "beneficiary" });
    expect(exp.items.every((l) => l.role === "beneficiary")).toBe(true);
  });

  it("shows the import LC and the switch in the register, and not the export LCs", async () => {
    renderWithProviders(<LcRegister />);
    expect((await screen.findAllByText("HTB/ILC/26/00873")).length).toBeGreaterThan(0);
    expect(screen.queryByText("GPB/ILC/26/04417")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Export LCs (we receive)" }));
    expect(replace).toHaveBeenCalledWith("/letters-of-credit");
  });

  it("the import register has an Amendment requested column on the board", async () => {
    expect(Object.keys((await import("../../../messages/en/lc.json")).default.register.board)).toContain("amendment_requested");
  });

  it("the Export tab still shows the export LCs", async () => {
    search = "";
    renderWithProviders(<LcRegister />);
    expect((await screen.findAllByText("GPB/ILC/26/04417")).length).toBeGreaterThan(0);
    expect(screen.queryByText("HTB/ILC/26/00873")).toBeNull();
  });
});

describe("ac2_apply_from_po", () => {
  it("creates an application_draft LC with the PO data", async () => {
    const lc = await lettersOfCreditApi.applyFromPurchaseOrder(poId(5), { expiry_date: day(90), expiry_place: "IZMIR" });
    expect(lc.role).toBe("applicant");
    expect(lc.status).toBe("application_draft");
    expect(lc.purchase_order_id).toBe(poId(5));
    expect(lc.purchase_order_ref).toBeTruthy();
    expect(lc.beneficiary_party_name).toBeTruthy();
    expect(lc.currency).toBe("EUR");
    expect((await lettersOfCreditApi.list({ role: "applicant" })).items.map((l) => l.id)).toContain(lc.id);
  });

  it("refuses an export purchase order", async () => {
    expect(await code(lettersOfCreditApi.applyFromPurchaseOrder(poId(1), { expiry_date: day(90) }))).toBe("purchase_order_not_import");
  });

  it("the dialog asks for the expiry, then opens the new LC", async () => {
    renderWithProviders(<ApplyImportLcDialog open onClose={vi.fn()} purchaseOrder={{ id: poId(5), ref: "PO-26-0005" }} />);
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Create application" }));
    expect((await within(dialog).findAllByText("Required")).length).toBeGreaterThan(0);
    expect(push).not.toHaveBeenCalled();
    const input = within(dialog).getByLabelText(/Requested expiry date/);
    fireEvent.change(input, { target: { value: "+90" } });
    fireEvent.blur(input);
    fireEvent.click(within(dialog).getByRole("button", { name: "Create application" }));
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    expect(push.mock.calls[0][0]).toMatch(/^\/letters-of-credit\//);
  });
});

describe("ac3_application_and_issue", () => {
  it("submit returns the approval and leaves the LC application_draft; issued needs an applied LC with number and date", async () => {
    const draft = await lettersOfCreditApi.applyFromPurchaseOrder(poId(5), { expiry_date: day(90) });
    expect(draft.transitions).toContain("applied");
    const sent = await lettersOfCreditApi.submitApplication(draft.id, draft.version);
    expect(sent.approval_id).toBeTruthy();
    expect(sent.status).toBe("application_draft");
    const still = await lettersOfCreditApi.get(draft.id);
    expect(still.status).toBe("application_draft");
    expect(await code(lettersOfCreditApi.transition(draft.id, { to: "issued" }, still.version))).toBe("illegal_transition");
    approveLcApplication(draft.id);
    const applied = await lettersOfCreditApi.get(draft.id);
    expect(applied.status).toBe("applied");
    expect(applied.transitions).toEqual(expect.arrayContaining(["issued", "application_draft"]));
    expect(await code(lettersOfCreditApi.transition(draft.id, { to: "issued" }, applied.version))).toBe("issue_details_required");
    const saved = await lettersOfCreditApi.update(draft.id, { lc_number: "HTB/ILC/26/01000", issue_date: day(0) }, applied.version);
    const issued = (await lettersOfCreditApi.transition(draft.id, { to: "issued" }, saved.version)) as LetterOfCredit;
    expect(issued.status).toBe("issued");
    expect(issued.transitions).toEqual(expect.arrayContaining(["amendment_requested", "utilized"]));
    const back = (await lettersOfCreditApi.transition(draft.id, { to: "utilized" }, issued.version)) as LetterOfCredit;
    expect(back.transitions).toContain("issued");
  });

  it("an export LC can't be moved into the application flow", async () => {
    const [exp] = (await lettersOfCreditApi.list({ role: "beneficiary" })).items;
    expect(await code(lettersOfCreditApi.transition(exp.id, { to: "applied" }, exp.version))).toBe("illegal_transition");
  });
});

describe("ac4_presentations_received", () => {
  it("accepting discrepant documents goes to approval; refusing needs a reason; payable needs a due date", async () => {
    const list = await lettersOfCreditApi.presentationsReceived(IMPORT_LC_IDS.ningbo);
    const discrepant = list.find((p) => p.discrepant)!;
    const clean = list.find((p) => !p.discrepant)!;
    const r = await lettersOfCreditApi.decidePresentationReceived(discrepant.id, { decision: "accept" }, discrepant.version);
    expect("approval_id" in r && !("id" in r)).toBe(true);
    expect(await code(lettersOfCreditApi.decidePresentationReceived(discrepant.id, { decision: "refuse", reason: "x" }, discrepant.version + 1))).toBe("presentation_not_decidable");
    expect(await code(lettersOfCreditApi.decidePresentationReceived(clean.id, { decision: "refuse" }, clean.version))).toBe("reason_required");
    const accepted = await lettersOfCreditApi.decidePresentationReceived(clean.id, { decision: "accept" }, clean.version);
    expect("id" in accepted && accepted.status).toBe("accepted");
    const a = accepted as typeof clean;
    expect(await code(lettersOfCreditApi.makePresentationPayable(a.id, null, a.version))).toBe("due_date_required");
    const payable = await lettersOfCreditApi.makePresentationPayable(a.id, day(14), a.version);
    expect(payable.status).toBe("payable");
    expect(payable.outgoing_payment_ref).toBeTruthy();
  });

  it("the tab shows the presentation and sends a discrepant accept to approval", async () => {
    const lc = await lettersOfCreditApi.get(IMPORT_LC_IDS.ningbo);
    renderWithProviders(<PresentationsReceived lc={lc} readOnly={false} />);
    expect(await screen.findByText("IMPBILL-7781")).toBeTruthy();
    expect(screen.getByText("2 discrepancies")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Accept discrepancies" }));
    expect(await screen.findByText("Sent for approval")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open approval" }));
    expect(push.mock.calls[0][0]).toMatch(/^\/approvals\?id=/);
  });

  it("refusing documents asks for a reason", async () => {
    const lc = await lettersOfCreditApi.get(IMPORT_LC_IDS.ningbo);
    renderWithProviders(<PresentationsReceived lc={lc} readOnly={false} />);
    await screen.findByText("IMPBILL-7790");
    fireEvent.click(screen.getAllByRole("button", { name: "Refuse documents" })[1]);
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Refuse documents" }));
    expect(await within(dialog).findByText("Give a reason.")).toBeTruthy();
    expect((await lettersOfCreditApi.presentationsReceived(IMPORT_LC_IDS.ningbo)).every((p) => p.status === "received")).toBe(true);
  });
});

describe("ac6_permissions", () => {
  it("hides the decision actions when the tab is read-only", async () => {
    const lc = await lettersOfCreditApi.get(IMPORT_LC_IDS.ningbo);
    renderWithProviders(<PresentationsReceived lc={lc} readOnly />);
    await screen.findByText("IMPBILL-7781");
    expect(screen.queryByRole("button", { name: "Accept discrepancies" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Record presentation" })).toBeNull();
  });

  it("the API refuses applicant writes without finance:write", async () => {
    const [p] = await lettersOfCreditApi.presentationsReceived(IMPORT_LC_IDS.ningbo);
    setCurrentDemo("demo_sales");
    expect(await code(lettersOfCreditApi.applyFromPurchaseOrder(poId(5), { expiry_date: day(90) }))).toBe("forbidden");
    expect(await code(lettersOfCreditApi.presentationsReceived(IMPORT_LC_IDS.ningbo))).toBe("forbidden");
    expect(await code(lettersOfCreditApi.decidePresentationReceived(p.id, { decision: "accept" }, p.version))).toBe("forbidden");
  });

  it("the register hides Apply for an LC without finance:write", async () => {
    setCurrentDemo("demo_sales");
    renderWithProviders(<LcRegister />);
    await screen.findAllByText("HTB/ILC/26/00873");
    expect(screen.queryByRole("link", { name: /Apply for an LC/ })).toBeNull();
  });
});
