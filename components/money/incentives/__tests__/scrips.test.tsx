import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@/components/ui/__tests__/helpers";
import { ToastProvider } from "@/components/ui/toast";
import { setApiMode } from "@/lib/api/core/config";
import { mockError } from "@/lib/api/core/mock";
import * as ops from "@/lib/api/core/ops";
import { incentivesApi, incentivesHttp, incentivesMock, type Scrip } from "@/lib/api/incentives";
import { resetAllMoneyMocks } from "@/lib/api/payments/mock";
import { incentiveRecs } from "@/lib/api/payments/mock/db";
import { setCurrentDemo } from "@/lib/auth/demo";
import { AddScripDialog, ScripActionDialog, ScripMovementsDialog, scripProgrammes, scripTransferable } from "../scrip-dialogs";

vi.mock("next/navigation", () => ({
  usePathname: () => "/payments/incentives/scrips",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

let qc: QueryClient;
function Providers({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={qc}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  setApiMode("mock");
  resetAllMoneyMocks();
  qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
});
afterEach(() => {
  vi.restoreAllMocks();
  setApiMode(null);
  setCurrentDemo(null);
});

const partlyUsed = async (): Promise<Scrip> => (await incentivesApi.scrips()).items.find((s) => s.status === "partly_used")!;

describe("scrips over the real operations (AC1, AC2, AC3, AC4)", () => {
  it("lists, creates (idempotent), uses, transfers and reverses through the generated operations", async () => {
    const call = vi.spyOn(ops, "callOp").mockResolvedValue({ items: [], next_cursor: null } as never);
    await incentivesHttp.scrips({ status: ["active"] });
    expect(call).toHaveBeenLastCalledWith("list_scrips", { query: { status: ["active"] } });
    await incentivesHttp.createScrip({ number: "S1", programme_code: "RODTEP", currency: "INR", face_value: "125000", issued_on: "2026-12-01" }, { idempotencyKey: "k1" });
    expect(call).toHaveBeenLastCalledWith("create_scrip", expect.objectContaining({ idempotencyKey: "k1" }));
    await incentivesHttp.utiliseScrip("s1", { amount: "50000", reference: "7712345" }, 3);
    expect(call).toHaveBeenLastCalledWith("utilise_scrip", expect.objectContaining({ path: { scrip_id: "s1" }, ifMatch: expect.stringContaining("3") }));
    await incentivesHttp.transferScrip("s1", { amount: "75000", counterparty: "Coastal", price: "73500" }, 4);
    expect(call).toHaveBeenLastCalledWith("transfer_scrip", expect.objectContaining({ path: { scrip_id: "s1" }, ifMatch: expect.stringContaining("4") }));
    await incentivesHttp.reverseScripMovement("s1", "m1", "Wrong bill", 5);
    expect(call).toHaveBeenLastCalledWith("reverse_scrip_movement", expect.objectContaining({ path: { scrip_id: "s1", movement_id: "m1" }, query: { reason: "Wrong bill" }, ifMatch: expect.stringContaining("5") }));
  });

  it("only programmes with scrip terms can be chosen; a non-transferable one hides Transfer", () => {
    const programmes = [
      { code: "RODTEP", name: "RoDTEP", scrip: { transferable: true } },
      { code: "DBK", name: "Duty drawback", scrip: null },
      { code: "ROSCTL", name: "RoSCTL", scrip: { transferable: false } },
    ] as never[];
    expect(scripProgrammes("IN", programmes).map((p) => p.code)).toEqual(["RODTEP", "ROSCTL"]);
    expect(scripTransferable(programmes, "ROSCTL")).toBe(false);
    expect(scripTransferable(programmes, "RODTEP")).toBe(true);
  });
});

describe("scrip dialogs in mock mode", () => {
  it("registers a scrip with the expiry left empty and the hint shown", async () => {
    const onClose = vi.fn();
    render(<AddScripDialog open onClose={onClose} />, { wrapper: Providers });
    expect(screen.getByText("Filled from the country pack")).toBeTruthy();
    const before = (await incentivesApi.scrips()).items.length;
    fireEvent.change(screen.getByLabelText(/^Scrip number/), { target: { value: "RODTEP-NEW-1" } });
    fireEvent.change(screen.getByLabelText(/^Face value/), { target: { value: "125000" } });
    await waitFor(() => expect((screen.getByRole("button", { name: "Add scrip" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Add scrip" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const after = (await incentivesApi.scrips()).items;
    expect(after.length).toBe(before + 1);
    expect(after.find((s) => s.number === "RODTEP-NEW-1")?.expires_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("ticking a credited claim sends its id and the credited total as the face value", async () => {
    // The seed has no credited RODTEP claim without a scrip: credit two so one pick and a total are both visible.
    const free = incentiveRecs().filter((c) => c.programme_code === "RODTEP" && !c.scrip_ref).slice(0, 2);
    expect(free.length).toBeGreaterThan(0);
    free.forEach((c, i) => Object.assign(c, { status: "received", currency: "INR", received_amount: i === 0 ? "1250.00" : "500.00" }));
    const claim = free[0]!;
    const create = vi.spyOn(incentivesMock, "createScrip");
    render(<AddScripDialog open onClose={() => undefined} />, { wrapper: Providers });
    fireEvent.change(screen.getByLabelText(/^Scrip number/), { target: { value: "RODTEP-CLAIMS-1" } });
    const box = await screen.findByRole("checkbox", { name: new RegExp(claim.declaration_ref ?? claim.id.slice(0, 8)) });
    fireEvent.click(box);
    expect(screen.getByText(/^Credited:/)).toBeTruthy();
    await waitFor(() => expect((screen.getByRole("button", { name: "Add scrip" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Add scrip" }));
    await waitFor(() => expect(create).toHaveBeenCalled());
    const body = create.mock.calls[0]![0];
    expect(body.incentive_ids).toEqual([claim.id]);
    expect(Number(body.face_value)).toBe(Number(claim.received_amount));
    expect(body.currency).toBe(claim.currency);
  });

  it("the mock refuses what the backend refuses: a non-scrip programme, a claim not credited, a second reversal", async () => {
    const code = async (p: Promise<unknown>) => p.then(() => "ok", (e: { problem?: { details?: { code?: string } } }) => e.problem?.details?.code);
    const base = { number: "N1", currency: "INR", face_value: "100", issued_on: "2026-12-01" };
    expect(await code(incentivesApi.createScrip({ ...base, programme_code: "DBK" }))).toBe("programme_has_no_scrips");
    const open = (await incentivesApi.list({ programme: "RODTEP" })).items.find((c) => c.status !== "received");
    if (open) expect(await code(incentivesApi.createScrip({ ...base, programme_code: "RODTEP", incentive_ids: [open.id] }))).toBe("incentive_not_credited");
    const s = await partlyUsed();
    const after = await incentivesApi.reverseScripMovement(s.id, s.movements[0]!.id, "Wrong bill", s.version);
    expect(await code(incentivesApi.reverseScripMovement(s.id, s.movements[0]!.id, "Again", after.version))).toBe("movement_reversed");
  });

  it("shows a backend code inline when creating fails", async () => {
    vi.spyOn(incentivesMock, "createScrip").mockRejectedValue(mockError(422, "This programme doesn't pay in scrips (programme_has_no_scrips)."));
    render(<AddScripDialog open onClose={() => undefined} />, { wrapper: Providers });
    fireEvent.change(screen.getByLabelText(/^Scrip number/), { target: { value: "X1" } });
    fireEvent.change(screen.getByLabelText(/^Face value/), { target: { value: "100" } });
    await waitFor(() => expect((screen.getByRole("button", { name: "Add scrip" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Add scrip" }));
    expect(await screen.findByText(/programme_has_no_scrips/)).toBeTruthy();
  });

  it("transfer sends the scrip's version and tells the discount; exceeds_scrip_balance shows inline", async () => {
    const s = await partlyUsed();
    const transfer = vi.spyOn(incentivesMock, "transferScrip");
    const onClose = vi.fn();
    render(<ScripActionDialog scrip={s} kind="transfer" onClose={onClose} />, { wrapper: Providers });
    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: "10000" } });
    fireEvent.change(screen.getByLabelText(/^Sold to/), { target: { value: "Demo Coastal Polymers" } });
    fireEvent.change(screen.getByLabelText(/^Price received/), { target: { value: "9850" } });
    expect(screen.getByText(/discount 150\.00/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Transfer" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(transfer).toHaveBeenCalledWith(s.id, expect.objectContaining({ amount: "10000", price: "9850" }), s.version);
    expect(await screen.findByText(/Scrip transferred · discount 150\.00/)).toBeTruthy();
  });

  it("shows the server's balance refusal inline on use", async () => {
    const s = await partlyUsed();
    vi.spyOn(incentivesMock, "utiliseScrip").mockRejectedValue(mockError(409, "That uses more than is left on the scrip (exceeds_scrip_balance)."));
    render(<ScripActionDialog scrip={s} kind="utilise" onClose={() => undefined} />, { wrapper: Providers });
    fireEvent.change(screen.getByLabelText(/^Bill of entry/), { target: { value: "7712345" } });
    fireEvent.click(screen.getByRole("button", { name: "Use against an import" }));
    expect(await screen.findByText(/exceeds_scrip_balance/)).toBeTruthy();
  });

  it("reversing a movement asks for a reason first", async () => {
    const s = await partlyUsed();
    const reverse = vi.spyOn(incentivesMock, "reverseScripMovement");
    const onClose = vi.fn();
    render(<ScripMovementsDialog scrip={s} canWrite onClose={onClose} />, { wrapper: Providers });
    fireEvent.click(screen.getByRole("button", { name: "Reverse" }));
    const confirm = screen.getAllByRole("button", { name: "Reverse" }).at(-1) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/^Reason/), { target: { value: "Wrong bill of entry" } });
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(reverse).toHaveBeenCalledWith(s.id, s.movements[0]!.id, "Wrong bill of entry", s.version);
  });
});
