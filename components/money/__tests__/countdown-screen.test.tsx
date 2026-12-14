import "@/components/ui/__tests__/helpers";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import type { ExportProceedsPage, ExportProceedsRow } from "@/lib/api/proceeds";
import { mockError } from "@/lib/api/core/mock";
import { resetAllMoneyMocks } from "@/lib/api/payments/mock";
import { proceedsMock } from "@/lib/api/proceeds/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { CountdownScreen } from "../proceeds/countdown-screen";

// #353 Countdown (RLS-01): open shipping bills with chain, days left and risk band, on the mock adapter.

// The URL is real state here: router.replace changes what useSearchParams returns and re-renders.
let search = new URLSearchParams();
const listeners = new Set<() => void>();
const setSearch = (next: URLSearchParams) => {
  search = next;
  listeners.forEach((l) => l());
};
const push = vi.fn();
const replace = vi.fn((url: string) => {
  window.history.replaceState(null, "", url);
  setSearch(new URLSearchParams(url.split("?")[1] ?? ""));
});
vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    usePathname: () => "/payments/realisation/countdown",
    useRouter: () => ({ push, replace, prefetch: vi.fn() }),
    useSearchParams: () => useSyncExternalStore((cb) => (listeners.add(cb), () => void listeners.delete(cb)), () => search, () => search),
  };
});
// jsdom has no layout width: show every column.
vi.mock("../shared", async (orig) => ({ ...(await orig<typeof import("../shared")>()), useFittedColumns: <T,>(columns: T[]) => columns }));

beforeEach(() => {
  setSearch(new URLSearchParams());
  window.history.replaceState(null, "", "/payments/realisation/countdown");
  push.mockClear();
  replace.mockClear();
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  resetAllMoneyMocks();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setApiMode(null);
  setCurrentDemo(null);
});

const billNumbers = () => [...new Set(screen.getAllByText(/^44\d{5}$/).map((e) => e.textContent))];

async function openBill(number: string) {
  const cell = (await screen.findAllByText(number))[0];
  await userEvent.click(cell);
  return screen.findByRole("dialog");
}

const chip = (name: string) => within(screen.getByRole("group", { name: "Filter by risk band" })).getByRole("button", { name: new RegExp(`^${name} `) });

/** The real backend's rows: what `drafts_for` sends (invoice-only write-off, extension with no records, live kinds skipped). */
async function withRows(edit: (rows: ExportProceedsRow[]) => ExportProceedsRow[], page: Partial<ExportProceedsPage> = {}) {
  const real = proceedsMock.exportProceeds;
  vi.spyOn(proceedsMock, "exportProceeds").mockImplementation(async (q) => {
    const p = await real(q);
    return { ...p, ...page, items: edit(p.items) };
  });
  // The drawer reads the same row from the detail call.
  const realDetail = proceedsMock.exportProceedsDetail;
  vi.spyOn(proceedsMock, "exportProceedsDetail").mockImplementation(async (id) => {
    const d = await realDetail(id);
    const row = edit([d])[0];
    return { ...d, ...row };
  });
}

describe("ac1 list", () => {
  it("renders rows and band totals", async () => {
    renderWithProviders(<CountdownScreen />);
    await screen.findAllByText("4410275");
    // The server's order (days left, soonest first, no due date last).
    expect(billNumbers()).toEqual(["4410275", "4410390", "4410560", "4410981", "4411002"]);
    expect(screen.getAllByText("276 days overdue").length).toBeGreaterThan(0);
    expect(screen.getAllByText("9 days left").length).toBeGreaterThan(0);
    // Bill date, customer, bank code (the pack's own label), outstanding per currency (zero lines are left out).
    const row = screen.getAllByText("4410560")[0].closest("[role=row]") as HTMLElement;
    expect(within(row).getByText("6390005000009")).toBeTruthy();
    expect(within(row).getByText("Veldhuis Pharma B.V.")).toBeTruthy();
    expect(within(row).getByText(/8,000\.00/)).toBeTruthy();
    expect(within(row).getByText(/6,500\.00/)).toBeTruthy();
    const paid = screen.getAllByText("4410981")[0].closest("[role=row]") as HTMLElement;
    expect(within(paid).queryByText(/0\.00/)).toBeNull();
    expect(row.textContent).toMatch(/\d{4}/);
    // The band chips: the server's counts and outstanding per currency; bands it left out show 0.
    expect(within(screen.getByRole("group", { name: "Filter by risk band" })).getByRole("button", { name: /^Overdue 2 .*27,755\.00/ })).toBeTruthy();
    expect(chip("Overdue").textContent).toMatch(/27,755\.00/);
    expect(chip("Due soon").textContent).toMatch(/8,000\.00.*6,500\.00/);
    expect(chip("Caution-list risk").textContent).toMatch(/0/);
    expect(chip("No due date yet").textContent).toMatch(/1/);
    // The header is the pack's AD code label (the home pack's `branch_code_label`).
    expect(screen.getAllByText("AD code").length).toBeGreaterThan(0);
    expect(screen.queryByText("IFSC")).toBeNull();
    // As-of date reads as a date, not ISO.
    expect(screen.queryByText(/As of \d{4}-\d{2}-\d{2}/)).toBeNull();
    expect(screen.getByText(/^As of /)).toBeTruthy();
  });

  it("combines rapid band changes before the router commits the previous URL", async () => {
    renderWithProviders(<CountdownScreen />);
    await screen.findAllByText("4410275");
    replace.mockImplementationOnce(() => {});
    await userEvent.click(chip("Overdue"));
    await userEvent.click(chip("Due soon"));
    expect(replace).toHaveBeenLastCalledWith("/payments/realisation/countdown?band=overdue&band=due_soon", { scroll: false });
    await waitFor(() => expect(billNumbers()).toEqual(["4410275", "4410390", "4410560"]));
  });

  it("band chips filter through the URL", async () => {
    const spy = vi.spyOn(proceedsMock, "exportProceeds");
    renderWithProviders(<CountdownScreen />);
    await screen.findAllByText("4410275");
    await userEvent.click(chip("Overdue"));
    expect(replace).toHaveBeenLastCalledWith("/payments/realisation/countdown?band=overdue", { scroll: false });
    await userEvent.click(chip("Due soon"));
    expect(replace).toHaveBeenLastCalledWith("/payments/realisation/countdown?band=overdue&band=due_soon", { scroll: false });
    // The URL drives the query: both bands are sent, and only those rows show.
    await waitFor(() => expect(spy.mock.calls.some(([q]) => JSON.stringify(q?.band) === JSON.stringify(["overdue", "due_soon"]))).toBe(true));
    await waitFor(() => expect(billNumbers()).toEqual(["4410275", "4410390", "4410560"]));
    expect(chip("Overdue").getAttribute("aria-pressed")).toBe("true");
    await userEvent.click(chip("Overdue"));
    expect(replace).toHaveBeenLastCalledWith("/payments/realisation/countdown?band=due_soon", { scroll: false });
  });

  it("applies the bank code on Enter", async () => {
    renderWithProviders(<CountdownScreen />);
    await screen.findAllByText("4410275");
    const field = screen.getByRole("textbox", { name: /^AD code/ });
    await userEvent.type(field, "6390007000011{Enter}");
    expect(replace).toHaveBeenLastCalledWith("/payments/realisation/countdown?bank_code=6390007000011", { scroll: false });
  });
});

describe("ac2 chain and detail", () => {
  it("drawer shows the chain with linked records", async () => {
    renderWithProviders(<CountdownScreen />);
    const drawer = await openBill("4410981");
    // The drawer is deep-linkable: the URL carries the bill.
    expect(replace).toHaveBeenLastCalledWith(expect.stringMatching(/\?id=/), { scroll: false });
    expect(within(drawer).getByText("Due date from the invoice date")).toBeTruthy();
    const steps = within(drawer).getByRole("region", { name: "Chain" });
    expect(within(steps).getByText("Payment received")).toBeTruthy();
    // The missing step is highlighted and announced.
    const missing = steps.querySelector("[data-missing]")!;
    expect(missing.getAttribute("data-step")).toBe("bank_advice");
    expect(missing.getAttribute("aria-current")).toBe("step");
    expect(within(missing as HTMLElement).getByText(/Next missing step/)).toBeTruthy();
    expect(within(steps).getAllByText("Done").length).toBeGreaterThan(0);
    expect(within(drawer).getByRole("link", { name: /^INV-/ }).getAttribute("href")).toMatch(/^\/payments\/invoices\//);
    expect(within(drawer).getByRole("link", { name: "IRM0026118871" }).getAttribute("href")).toMatch(/^\/payments\/realisation\/irm\?id=/);
    // The register reads `?invoice=`.
    expect(within(drawer).getByRole("link", { name: "Realisation record" }).getAttribute("href")).toMatch(/^\/payments\/realisation\?invoice=/);
    expect(within(drawer).getByRole("link", { name: /^Open Shipping bill/ }).getAttribute("href")).toBe(`/customs/${search.get("id")}`);
    // A "get the bank's advice" row only hints, in lower case; it has no send action.
    expect(within(drawer).getByRole("link", { name: "Map the IRM to this shipping bill" }).getAttribute("href")).toBe("/payments/realisation/irm?new=1");
    expect(within(drawer).queryByRole("button", { name: /^Draft/ })).toBeNull();
  });

  it("names the stage to complete and finds records by position, not by IN stage codes", async () => {
    // A pack with its own stage codes and no remittance step: the records still show.
    await withRows((rows) =>
      rows.map((r) => (r.shipping_bill_number === "4410981" ? { ...r, next_action: "complete_stage" as const, next_stage: "ebrc_filed", missing_step: "settle_x", steps: r.steps.map((s) => (s.step === "bank_advice" ? { ...s, step: "settle_x", label: "Settled" } : s)) } : r)),
    );
    renderWithProviders(<CountdownScreen />);
    const drawer = await openBill("4410981");
    expect(within(drawer).getByText("Complete e-BRC filed")).toBeTruthy();
    expect(within(drawer).getByRole("link", { name: "Realisation record" })).toBeTruthy();
  });

  it("a deep link opens the drawer", async () => {
    setSearch(new URLSearchParams("id=00000000-0000-4000-8061-000000000004"));
    renderWithProviders(<CountdownScreen />);
    const drawer = await screen.findByRole("dialog");
    expect(await within(drawer).findByText("Due date from the invoice date")).toBeTruthy();
  });
});

describe("ac3 drafts", () => {
  it("draft extension prefills and creates the draft as sent, edits included", async () => {
    const create = vi.spyOn(proceedsMock, "createRequest");
    renderWithProviders(<CountdownScreen />);
    const drawer = await openBill("4410275");
    const draft = (await proceedsMock.exportProceeds()).items.find((r) => r.shipping_bill_number === "4410275")!.request_drafts.find((d) => d.kind === "extension")!;
    await userEvent.click(within(drawer).getByRole("button", { name: "Draft extension" }));
    const dialog = await screen.findByRole("dialog", { name: "Request extension or write-off" });
    // The backend's extension names no record (nothing received yet): invoices only, nothing to select.
    expect(within(dialog).queryByRole("combobox", { name: /^Shipping bill/ })).toBeNull();
    expect(within(dialog).getByText("This draft covers 1 invoice of the bill.")).toBeTruthy();
    const reason = within(dialog).getByLabelText(/^Reason/) as HTMLTextAreaElement;
    await waitFor(() => expect(reason.value).toBe(draft.body.reason));
    await userEvent.type(reason, " Edited.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Draft the letter" }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0][0]).toMatchObject({ kind: "extension", invoice_ids: draft.body.invoice_ids, requested_date: draft.body.requested_date, reason: `${draft.body.reason} Edited.` });
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    const made = await create.mock.results[0].value;
    expect(push.mock.calls[0][0]).toBe(`/payments/realisation/requests?id=${made.id}`);
  });

  it("a write-off draft that names no records creates through the dialog", async () => {
    const create = vi.spyOn(proceedsMock, "createRequest");
    renderWithProviders(<CountdownScreen />);
    const drawer = await openBill("4410275");
    await userEvent.click(within(drawer).getByRole("button", { name: "Draft write-off" }));
    const dialog = await screen.findByRole("dialog", { name: "Request extension or write-off" });
    expect(within(dialog).getByLabelText(/^Amount to write off/)).toBeTruthy();
    await userEvent.click(within(dialog).getByRole("button", { name: "Draft the letter" }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0][0]).toMatchObject({ kind: "write_off", realisation_ids: [], amount: "18355.0000" });
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
  });

  it("live request replaces the draft button, with the backend's shape (the live kind is not drafted)", async () => {
    renderWithProviders(<CountdownScreen />);
    const drawer = await openBill("4410390");
    const link = within(drawer).getByRole("link", { name: /^Open request RRQ/ });
    expect(link.getAttribute("href")).toMatch(/^\/payments\/realisation\/requests\?id=.+/);
    expect(within(drawer).queryByRole("button", { name: "Draft extension" })).toBeNull();
    expect(within(drawer).getByRole("button", { name: "Draft write-off" })).toBeTruthy();
  });

  it("shows the link even when the backend sends no drafts at all", async () => {
    await withRows((rows) => rows.map((r) => (r.shipping_bill_number === "4410390" ? { ...r, request_drafts: [] } : r)));
    renderWithProviders(<CountdownScreen />);
    const drawer = await openBill("4410390");
    expect(within(drawer).getByRole("link", { name: /^Open request RRQ/ })).toBeTruthy();
  });

  it("two currencies: each draft is told apart by its currency", async () => {
    renderWithProviders(<CountdownScreen />);
    const drawer = await openBill("4410560");
    expect(within(drawer).getByRole("button", { name: "Draft extension (USD)" })).toBeTruthy();
    expect(within(drawer).getByRole("button", { name: "Draft extension (EUR)" })).toBeTruthy();
    expect(within(drawer).getByRole("button", { name: "Draft write-off (EUR)" })).toBeTruthy();
  });

  it("read-only member sees no draft actions", async () => {
    setCurrentDemo("demo_admin");
    renderWithProviders(<CountdownScreen />);
    const drawer = await openBill("4410275");
    expect(within(drawer).queryByRole("button", { name: /^Draft/ })).toBeNull();
  });
});

describe("ac4 states", () => {
  it("shows a loading skeleton first", async () => {
    const { container } = renderWithProviders(<CountdownScreen />);
    expect(container.querySelector("span.animate-pulse")).toBeTruthy();
    expect(screen.queryByText("No open shipping bill records")).toBeNull();
    await screen.findAllByText("4410275");
  });

  it("empty, error, untracked and no-access states", async () => {
    const real = proceedsMock.exportProceeds;
    const page = async (over: object) => ({ ...(await real({})), ...over });
    vi.spyOn(proceedsMock, "exportProceeds").mockImplementation(async () => page({ items: [], totals: [] }));
    const first = renderWithProviders(<CountdownScreen />);
    expect(await screen.findByText("No open shipping bill records")).toBeTruthy();
    expect(screen.getByText("Every shipping bill is realised.")).toBeTruthy();
    first.unmount();
    vi.spyOn(proceedsMock, "exportProceeds").mockRejectedValue(mockError(500, "boom"));
    const second = renderWithProviders(<CountdownScreen />);
    expect(await screen.findByRole("button", { name: /retry|try again/i })).toBeTruthy();
    second.unmount();
    vi.spyOn(proceedsMock, "exportProceeds").mockImplementation(async () => page({ tracked: false, items: [] }));
    const third = renderWithProviders(<CountdownScreen />);
    expect(await screen.findByText("Not tracked for your country")).toBeTruthy();
    third.unmount();
    setCurrentDemo("demo_sales");
    renderWithProviders(<CountdownScreen />);
    expect(await screen.findByText(/don't have access|no access|can't view|permission/i)).toBeTruthy();
  });

  it("shows the truncated and the caution-rule callouts, and a caution band when the pack has one", async () => {
    await withRows((rows) => rows.map((r, i) => (i === 0 ? { ...r, band: "caution" as const } : r)), { truncated: true });
    renderWithProviders(<CountdownScreen />);
    expect(await screen.findByText("Showing the 2,000 oldest open shipping bill records")).toBeTruthy();
    // The default mock mirrors the IN pack: no confirmed threshold.
    expect(screen.getByText(/has no confirmed caution-list threshold yet, so overdue bills show as overdue/)).toBeTruthy();
    expect(screen.getByText(/Not yet confirmed by an expert/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Rule source/ }).getAttribute("href")).toMatch(/^https:/);
    expect(screen.getAllByText("Caution-list risk").length).toBeGreaterThan(0);
  });

  it("never says agent", async () => {
    const { container } = renderWithProviders(<CountdownScreen />);
    await screen.findAllByText("4410275");
    expect(container.textContent).not.toMatch(/\bagent/i);
  });
});
