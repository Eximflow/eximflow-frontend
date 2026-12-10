import "@/components/ui/__tests__/helpers";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui/toast";
import { setApiMode } from "@/lib/api/core/config";
import { makeQueryClient } from "@/lib/api/core/query-client";
import * as ops from "@/lib/api/core/ops";
import { incentivesApi, incentivesHttp, incentivesMock, type Licence } from "@/lib/api/incentives";
import { resetAllMoneyMocks } from "@/lib/api/payments/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { CreateLicenceDialog, TransitionDialog } from "../licence-dialogs";
import { LicenceScreen } from "../licence-screen";
import { LicencesScreen } from "../licences-screen";

const url = vi.hoisted(() => ({ query: "" }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/licences",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(url.query),
}));

let client: QueryClient;
function renderIt(node: ReactNode) {
  client = makeQueryClient();
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
  return render(node, { wrapper: Wrapper });
}

beforeEach(() => {
  setApiMode("mock");
  resetAllMoneyMocks();
  setCurrentDemo("demo_owner");
  url.query = "";
});
afterEach(() => {
  vi.restoreAllMocks();
  setApiMode(null);
  setCurrentDemo(null);
});

const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { problem?: { details?: { code?: string } } }) => e.problem?.details?.code);
const byNumber = async (n: string): Promise<Licence> => (await incentivesApi.licences()).items.find((l) => l.number === n)!;

describe("AC1 list over the generated operations", () => {
  it("calls list_licences, and lists with programme, obligation progress and next due", async () => {
    const call = vi.spyOn(ops, "callOp").mockResolvedValue({ items: [], next_cursor: null } as never);
    await incentivesHttp.licences({ status: ["active"], programme_code: "EPCG" });
    expect(call).toHaveBeenLastCalledWith("list_licences", { query: { status: ["active"], programme_code: "EPCG" } });
    call.mockRestore();

    renderIt(<LicencesScreen />);
    const table = await screen.findByRole("table", { name: "Licences" });
    const aa = (await within(table).findByText("0310876543")).closest('[role="row"]') as HTMLElement;
    expect(aa).toHaveTextContent("Advance Authorisation");
    expect(aa).toHaveTextContent(/98,75,000\.00 INR of 2,15,00,000\.00 INR/);
    expect(aa).toHaveTextContent(/Next: import validity ends/);
    const eu = within(table).getByText("IP-DE-SYN-001").closest('[role="row"]') as HTMLElement;
    expect(eu).toHaveTextContent("Inward processing");
    expect(eu).toHaveTextContent("Over entitlement");
  });
});

describe("AC2 create offers relief programmes of enabled packs only", () => {
  it("lists relief programmes, not incentive ones, and sends programme_code with an Idempotency-Key", async () => {
    renderIt(<CreateLicenceDialog open onClose={() => undefined} />);
    const picker = await screen.findByRole("combobox", { name: /Programme/ });
    await waitFor(() => expect(picker.textContent).toMatch(/Advance Authorisation/));
    fireEvent.click(picker);
    const names = (await screen.findAllByRole("option")).map((o) => o.textContent ?? "");
    expect(names.some((n) => n.includes("EPCG"))).toBe(true);
    expect(names.some((n) => n.includes("Inward processing"))).toBe(true);
    expect(names.some((n) => n.includes("RoDTEP") || n.includes("Duty drawback"))).toBe(false);

    const call = vi.spyOn(ops, "callOp").mockResolvedValue({} as never);
    await incentivesHttp.createLicence({ number: "N", programme_code: "EPCG" } as never, { idempotencyKey: "k1" });
    expect(call).toHaveBeenLastCalledWith("create_licence", expect.objectContaining({ idempotencyKey: "k1", body: expect.objectContaining({ programme_code: "EPCG" }) }));
  });

  it("the mock refuses a programme that is not a relief scheme", async () => {
    const body = { number: "X-1", programme_code: "RODTEP", issued_on: "2026-12-01", import_valid_until: "2027-12-01", eo_due_on: "2028-06-01", currency: "INR", duty_saved: "1000.00", eo_required_value: "6000.00", items: [{ description: "Resin", unit: "KG", allowed_value: "5000.00" }] };
    expect(await code(incentivesApi.createLicence(body))).toBe("licence_programme_not_relief");
    const made = await incentivesApi.createLicence({ ...body, programme_code: "EPCG" });
    expect(made).toMatchObject({ programme_name: "EPCG (capital goods)", status: "active", eo_fulfilled_value: "0.00", authorisation_label: "EPCG authorisation" });
  });
});

describe("AC3 record: used vs allowed, closure through transition_licence with If-Match", () => {
  it("shows warn on an item over its entitlement and moves through closure_applied then closed", async () => {
    url.query = "";
    const eu = await byNumber("IP-DE-SYN-001");
    renderIt(<LicenceScreen id={eu.id} />);
    expect(await screen.findByText("IP-DE-SYN-001")).toBeInTheDocument();
    expect((await screen.findAllByText("Over entitlement")).length).toBeGreaterThan(1);
    expect(screen.getByText(/Next: import validity ends/)).toBeInTheDocument();

    const call = vi.spyOn(ops, "callOp").mockResolvedValue({} as never);
    await incentivesHttp.transitionLicence(eu.id, { to: "closure_applied", reference: "BOD-1", on: "2026-12-01" }, 4);
    expect(call).toHaveBeenLastCalledWith("transition_licence", expect.objectContaining({ path: { licence_id: eu.id }, ifMatch: expect.stringContaining("4") }));
    call.mockRestore();

    expect(await code(incentivesApi.transitionLicence(eu.id, { to: "closed", reference: "R", on: "2026-12-02" }, eu.version))).toBe("invalid_transition");
    const applied = await incentivesApi.transitionLicence(eu.id, { to: "closure_applied", reference: "BOD-1", on: "2026-12-01" }, eu.version);
    expect(applied.status).toBe("closure_applied");
    const closed = await incentivesApi.transitionLicence(eu.id, { to: "closed", reference: "BOD-1", on: "2026-12-02" }, applied.version);
    expect(closed).toMatchObject({ status: "closed", eodc_ref: "BOD-1", closed_on: "2026-12-02" });
  });

  it("the closure dialog names the pack's closing and records reference and date", async () => {
    const aa = await byNumber("0310876543");
    const onClose = vi.fn();
    const spy = vi.spyOn(incentivesMock, "transitionLicence");
    renderIt(<TransitionDialog licence={aa} to="closure_applied" onClose={onClose} />);
    expect(await screen.findByText(/Closing: Export obligation discharge certificate \(EODC\)/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/^Reference/), { target: { value: "EODC-APP-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Record application" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(spy).toHaveBeenCalledWith(aa.id, expect.objectContaining({ to: "closure_applied", reference: "EODC-APP-1" }), aa.version);
  });
});

describe("AC4 links: manual, from a declaration, claim links read-only", () => {
  it("calls the link operations with If-Match and the declaration body", async () => {
    const call = vi.spyOn(ops, "callOp").mockResolvedValue({} as never);
    await incentivesHttp.linkLicence("l1", { kind: "export", document_ref: "SB 1", document_date: "2026-12-01", line_no: 1, value: "10.00" }, 2);
    expect(call).toHaveBeenLastCalledWith("create_licence_link", expect.objectContaining({ path: { licence_id: "l1" }, ifMatch: expect.stringContaining("2") }));
    await incentivesHttp.linkLicenceDeclaration("l1", { customs_declaration_id: "d1", line_nos: [1, 2] }, 3);
    expect(call).toHaveBeenLastCalledWith("link_licence_declaration", expect.objectContaining({ body: { customs_declaration_id: "d1", line_nos: [1, 2] }, ifMatch: expect.stringContaining("3") }));
    await incentivesHttp.deleteLicenceLink("l1", "k1", 4);
    expect(call).toHaveBeenLastCalledWith("delete_licence_link", expect.objectContaining({ path: { licence_id: "l1", link_id: "k1" } }));
    await incentivesHttp.licenceLinks("l1");
    expect(call).toHaveBeenLastCalledWith("list_licence_links", expect.objectContaining({ path: { licence_id: "l1" } }));
  });

  it("flags but accepts an import past its entitlement; refuses to remove a claim's link; a manual link comes off", async () => {
    const aa = await byNumber("0310876543");
    const item = aa.items[1]!;
    const over = await incentivesApi.linkLicence(aa.id, { kind: "import", document_ref: "BE 9", document_date: new Date().toISOString().slice(0, 10), line_no: 9, item_id: item.id, quantity: "1.000", value: "9000000.00" }, aa.version);
    expect(over.warnings).toContain("over_entitlement");
    expect(over.items.find((i) => i.id === item.id)?.warnings).toEqual(["over_entitlement"]);
    expect(typeof over.items[1]!.used_value).toBe("string");

    const claim = over.links.find((k) => k.source === "claim")!;
    expect(await code(incentivesApi.deleteLicenceLink(aa.id, claim.id, over.version))).toBe("link_from_claim");
    const manual = over.links.find((k) => k.document_ref === "BE 9")!;
    const after = await incentivesApi.deleteLicenceLink(aa.id, manual.id, over.version);
    expect(after.warnings).not.toContain("over_entitlement");
  });

  it("shows a claim's link as read-only with no Remove", async () => {
    url.query = "tab=links";
    const aa = await byNumber("0310876543");
    renderIt(<LicenceScreen id={aa.id} />);
    expect(await screen.findByText("SB 7338701")).toBeInTheDocument();
    expect(screen.getByText(/Follows its claim|This link follows its claim/)).toBeInTheDocument();
    const rows = screen.getAllByRole("listitem");
    expect(rows.filter((r) => within(r).queryByRole("button", { name: "Remove link" }))).toHaveLength(2);
  });
});

describe("AC5 nothing India-only left in the adapter", () => {
  it("has no advance_authorisation enum and no licences mock marker outside fixtures and tests", () => {
    const dir = join(process.cwd(), "lib/api/incentives");
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".ts"))) {
      const text = readFileSync(join(dir, f), "utf8");
      expect(text, f).not.toMatch(/advance_authorisation/);
      expect(text, f).not.toMatch(/MOCK:.*\/licences/);
    }
  });
});
