import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@/components/ui/__tests__/helpers";
import { ToastProvider } from "@/components/ui/toast";
import { setApiMode } from "@/lib/api/core/config";
import { mockError } from "@/lib/api/core/mock";
import { resetAllMoneyMocks } from "@/lib/api/payments/mock";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { taxReturnsApi, taxReturnsHttp, taxReturnsMock, type TaxReturnCheck } from "@/lib/api/tax-returns";
import { MOCK_GSTIN, MOCK_GSTIN_2 } from "@/lib/api/tax-returns/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { dayKey } from "@/lib/dates";
import { IgstCheckScreen } from "../igst-check-screen";
import { IncentiveTabs } from "../../shared";
import { monthText, previousMonth, shiftMonth } from "@/lib/api/tax-returns/logic";

const perms = vi.hoisted(() => ({ value: ["finance:read", "finance:write"] as string[] }));
/** `replace` is the router: it changes the URL and, like Next, renders the screen again. */
const nav = vi.hoisted(() => ({ search: "", onChange: null as null | (() => void), replace: vi.fn((url: string) => { nav.search = url.split("?")[1] ?? ""; nav.onChange?.(); }) }));
vi.mock("@/lib/permissions", async (orig) => ({ ...(await orig<typeof import("@/lib/permissions")>()), usePermission: (p: string | string[]) => [p].flat().every((x) => perms.value.includes(x)) }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/payments/incentives/igst-check",
  useRouter: () => ({ push: nav.replace, replace: nav.replace }),
  useSearchParams: () => new URLSearchParams(nav.search),
}));

const PERIOD = previousMonth(dayKey(Date.now()));
const fp = (period: string) => `${period.slice(5)}${period.slice(0, 4)}`;
/** A GSTR-1 as the mock reads it: the filing period and the GSTIN. */
const json = (body: object = {}, period = PERIOD, gstin = MOCK_GSTIN) => JSON.stringify({ fp: fp(period), gstin, ...body });
const gstr1 = (content = json(), name = "gstr1.json") => new File([content], name, { type: "application/json" });

let qc: QueryClient;
function Providers({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={qc}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
}
const open = (search = `period=${PERIOD}`) => {
  nav.search = search;
  return render(<IgstCheckScreen />, { wrapper: Providers });
};
const fileInput = (c: HTMLElement) => c.querySelector('input[type="file"]') as HTMLInputElement;
const choose = (c: HTMLElement, file: File) => fireEvent.change(fileInput(c), { target: { files: [file] } });

beforeEach(() => {
  setApiMode("mock");
  resetAllMoneyMocks();
  resetSetupMocks();
  perms.value = ["finance:read", "finance:write"];
  nav.search = "";
  nav.replace.mockClear();
  nav.onChange = null;
  window.history.replaceState(null, "", "/payments/incentives/igst-check");
  qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setApiMode(null);
  setCurrentDemo(null);
});

describe("upload (AC1)", () => {
  it("uploads and refreshes", async () => {
    const { container } = open();
    await screen.findByText(/Version 1/);
    const upload = vi.spyOn(taxReturnsMock, "upload");
    const check = vi.spyOn(taxReturnsMock, "check");
    const button = screen.getByRole("button", { name: "Upload GSTR-1" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    choose(container, gstr1(json({ note: "second file" })));
    expect(screen.getByText(/Selected: gstr1\.json/)).toBeTruthy();
    expect(screen.getByText("Replaces version 1; the earlier version is kept.")).toBeTruthy();
    fireEvent.click(button);
    // pending state while the request runs
    await screen.findByText("Uploading the GSTR-1…");
    await screen.findByText("GSTR-1 uploaded as version 2.");
    expect(upload).toHaveBeenCalledTimes(1);
    expect(upload.mock.calls[0]![1]).toBe("IN_GSTR1");
    // the match is read again after the upload, and the card shows the new version
    await waitFor(() => expect(check).toHaveBeenCalled());
    await screen.findByText(/Version 2/);
    expect(screen.getByText("Earlier versions (1)")).toBeTruthy();
  });

  it("sends kind_code IN_GSTR1 with the file and reads 201 as new and 200 as the same file (http)", async () => {
    setApiMode("http");
    const seen: { url: string; kind: string | null; file: string | null }[] = [];
    let status = 201;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (u: string, init: RequestInit = {}) => {
        const form = init.body as FormData;
        seen.push({ url: `${init.method} ${new URL(String(u), "http://localhost").pathname.replace(/^.*\/api\/v1/, "")}`, kind: form.get("kind_code") as string, file: (form.get("file") as File).name });
        return new Response(JSON.stringify({ id: "u1", period: PERIOD, version: 2 }), { status, headers: { "content-type": "application/json" } });
      }),
    );
    const first = await taxReturnsHttp.upload(gstr1());
    expect(first.alreadyCurrent).toBe(false);
    status = 200;
    expect((await taxReturnsHttp.upload(gstr1())).alreadyCurrent).toBe(true);
    expect(seen[0]).toEqual({ url: "POST /tax-returns/uploads", kind: "IN_GSTR1", file: "gstr1.json" });
  });

  it("same file is already current", async () => {
    const { container } = open();
    await screen.findByText(/Version 1/);
    const file = json({ note: "same" });
    choose(container, gstr1(file));
    fireEvent.click(screen.getByRole("button", { name: "Upload GSTR-1" }));
    await screen.findByText("GSTR-1 uploaded as version 2.");
    choose(container, gstr1(file));
    fireEvent.click(screen.getByRole("button", { name: "Upload GSTR-1" }));
    await screen.findByText("This file is already the current version.");
    // no third version was made
    expect((await taxReturnsApi.uploads({ period: PERIOD, include_superseded: true })).items.length).toBe(2);
  });

  it("maps upload errors", async () => {
    const { container } = open();
    await screen.findByText(/Version 1/);
    const cases: [string, Record<string, unknown>, string][] = [
      ["tax_return_too_large", {}, "That file is too large to upload."],
      ["tax_return_format", {}, "Only the GSTR-1 JSON from the GST portal can be uploaded; Excel files aren't accepted."],
      // the machine code in `reason` never reaches the user: the localised sentence is the problem's detail
      ["tax_return_unreadable", { reason: "not_gstr1" }, "The file couldn't be read as a GSTR-1: backend text"],
      ["tax_return_kind_unknown", {}, "This kind of return isn't supported."],
      ["tax_return_tax_id_unknown", { tax_id: "27AAACE9999F1Z2" }, "The GSTIN 27AAACE9999F1Z2 isn't registered on any of your companies. Add it under Settings → Registrations.Open registrations"],
      ["tax_return_tax_id_ambiguous", { tax_id: "27AAACE9999F1Z2" }, "The GSTIN 27AAACE9999F1Z2 is registered on more than one of your companies, so we can't tell which one the return belongs to."],
      ["upload_conflict", {}, "Someone uploaded a GSTR-1 for this month at the same moment. Try again."],
    ];
    const upload = vi.spyOn(taxReturnsMock, "upload");
    for (const [code, details, text] of cases) {
      upload.mockRejectedValueOnce(mockError(422, "backend text", { code, ...details }));
      choose(container, gstr1());
      fireEvent.click(screen.getByRole("button", { name: "Upload GSTR-1" }));
      const alert = await screen.findByRole("alert", {}, { timeout: 2000 });
      expect(alert.textContent).toBe(text);
      expect(alert.textContent).not.toContain("not_gstr1");
      if (code === "tax_return_tax_id_unknown") expect(within(alert).getByRole("link", { name: "Open registrations" }).getAttribute("href")).toBe("/settings/registrations");
    }
    // an unknown code shows the backend's own detail, and nothing else changed (still version 1)
    upload.mockRejectedValueOnce(mockError(422, "The backend says no.", { code: "brand_new_code" }));
    choose(container, gstr1());
    fireEvent.click(screen.getByRole("button", { name: "Upload GSTR-1" }));
    await screen.findByText("The backend says no.");
    expect(screen.getByText(/Version 1/)).toBeTruthy();
    expect(screen.queryByText(/Version 2/)).toBeNull();
  });

  it("refuses non-json", async () => {
    const { container } = open();
    await screen.findByText(/Version 1/);
    const upload = vi.spyOn(taxReturnsMock, "upload");
    choose(container, new File(["x"], "gstr1.xlsx", { type: "application/vnd.ms-excel" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/gstr1\.xlsx/);
    expect((screen.getByRole("button", { name: "Upload GSTR-1" }) as HTMLButtonElement).disabled).toBe(true);
    expect(upload).not.toHaveBeenCalled();
  });

  it("a refused drop does not keep the earlier pick ready to send", async () => {
    const { container } = open();
    await screen.findByText(/Version 1/);
    choose(container, gstr1());
    expect(screen.getByText(/Selected: gstr1\.json/)).toBeTruthy();
    choose(container, new File(["x"], "gstr1.xlsx", { type: "application/vnd.ms-excel" }));
    await screen.findByRole("alert");
    expect(screen.queryByText(/Selected:/)).toBeNull();
    expect((screen.getByRole("button", { name: "Upload GSTR-1" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("switches to the file's month, also when the file is already the current one", async () => {
    const other = shiftMonth(PERIOD, -1);
    const first = open();
    nav.onChange = () => first.rerender(<IgstCheckScreen />);
    const { container } = { container: first.container };
    await screen.findByText(/Version 1/);
    const file = gstr1(json({ note: "october" }, other));
    choose(container, file);
    fireEvent.click(screen.getByRole("button", { name: "Upload GSTR-1" }));
    await screen.findByText(`That file is for ${monthText(other)}, so that month is shown now.`);
    expect(nav.replace.mock.calls.at(-1)![0]).toContain(`period=${other}`);
    expect(screen.getByText(`GSTR-1 for ${monthText(other)}`)).toBeTruthy();
    // back on the first month, the same file is "already current" for its own month, and the screen follows it again
    nav.search = `period=${PERIOD}`;
    first.rerender(<IgstCheckScreen />);
    choose(container, gstr1(json({ note: "october" }, other)));
    fireEvent.click(screen.getByRole("button", { name: "Upload GSTR-1" }));
    await screen.findByText(`This file is already the current version for ${monthText(other)}.`);
    expect(nav.replace.mock.calls.at(-1)![0]).toContain(`period=${other}`);
  });

  it("clears the notice when the month changes", async () => {
    const view = open();
    await screen.findByText(/Version 1/);
    choose(view.container, gstr1(json({ note: "x" })));
    fireEvent.click(screen.getByRole("button", { name: "Upload GSTR-1" }));
    await screen.findByText("GSTR-1 uploaded as version 2.");
    nav.search = `period=${shiftMonth(PERIOD, -1)}`;
    view.rerender(<IgstCheckScreen />);
    await screen.findByText(`GSTR-1 for ${monthText(shiftMonth(PERIOD, -1))}`);
    expect(screen.queryByText("GSTR-1 uploaded as version 2.")).toBeNull();
  });

  it("lists every GSTIN's current upload and does not claim to replace one when there are two", async () => {
    const { container } = open();
    await screen.findByText(/Version 1/);
    choose(container, gstr1(json({ note: "second gstin" }, PERIOD, MOCK_GSTIN_2)));
    fireEvent.click(screen.getByRole("button", { name: "Upload GSTR-1" }));
    await screen.findByText("GSTR-1 uploaded as version 1.");
    await waitFor(() => expect(screen.getAllByText(/^GSTIN 2[49]AAACE/).length).toBe(2));
    expect(screen.getByText(new RegExp(`GSTIN ${MOCK_GSTIN_2}`))).toBeTruthy();
    expect(screen.getByText(new RegExp(`GSTIN ${MOCK_GSTIN} `))).toBeTruthy();
    choose(container, gstr1(json({ note: "third" })));
    expect(screen.queryByText(/^Replaces version/)).toBeNull();
  });
});

describe("match table (AC2)", () => {
  it("shows every status with its pill, in the API's order, with the counts", async () => {
    open();
    await screen.findByText("7801234");
    const table = screen.getByRole("table");
    const bodyRows = within(table).getAllByRole("row").slice(1);
    expect(bodyRows.map((r) => within(r).queryByText(/^(Matched|Mismatch|Missing from GSTR-1|No GSTR-1 uploaded|Not in records)$/)?.textContent)).toEqual(["Mismatch", "Missing from GSTR-1", "No GSTR-1 uploaded", "Not in records", "Matched", "Matched"]);
    expect(within(table).getByText("EXP/26-27/041")).toBeTruthy();
    // "1 problem" and the GSTR-1 IGST with Indian grouping
    expect(within(table).getByText("1 problem")).toBeTruthy();
    expect(within(table).getAllByText(/1,80,000\.00/).length).toBeGreaterThan(0);
    const summary = screen.getByRole("region", { name: "Match summary" });
    expect(within(summary).getByText("Matched").nextSibling?.textContent).toBe("2");
    expect(within(summary).getByText("Mismatch").nextSibling?.textContent).toBe("1");
    // not in the API's counts: counted from the rows, and offered as a figure and a chip only when there are some
    expect(within(summary).getByText("No GSTR-1 uploaded").nextSibling?.textContent).toBe("1");
    expect(screen.getByRole("button", { name: /^No GSTR-1 uploaded/ })).toBeTruthy();
  });

  it("a shipping bill whose GSTIN has no return says which GSTIN", async () => {
    open();
    fireEvent.click((await screen.findByText("7801250")).closest('[role="row"]')!);
    const panel = await screen.findByRole("dialog");
    expect(within(panel).getByText("GSTIN 27AAACE9999F1Z2")).toBeTruthy();
    expect(within(panel).getByText("Upload the GSTR-1 for this month to check this shipping bill.")).toBeTruthy();
    expect(within(panel).getByRole("link", { name: "Open shipment" })).toBeTruthy();
    expect(within(panel).getByRole("link", { name: "Open claim" })).toBeTruthy();
    // the filter chip narrows to it
    cleanup();
    open(`period=${PERIOD}&qf=no_return_uploaded`);
    await screen.findByText("7801250");
    expect(screen.queryByText("7801234")).toBeNull();
  });

  it("our IGST is shown only where the amounts differ", async () => {
    open();
    await screen.findByText("7801230");
    const matched = screen.getByText("7801230").closest('[role="row"]')!;
    expect(within(matched as HTMLElement).getAllByText(/95,000\.00/).length).toBe(1);
  });

  it("filters by status", async () => {
    const view = open(`period=${PERIOD}&qf=mismatch`);
    await screen.findByText("7801234");
    expect(screen.queryByText("7801240")).toBeNull();
    expect(screen.queryByText("7801230")).toBeNull();
    expect(screen.getByRole("button", { name: /^Mismatch/ }).getAttribute("aria-pressed")).toBe("true");
    view.unmount();
    open(`period=${PERIOD}&qf=missing_from_return`);
    await screen.findByText("7801240");
    expect(screen.queryByText("7801234")).toBeNull();
    // the chip writes the filter to the URL
    fireEvent.click(screen.getByRole("button", { name: /^Not in records/ }));
    expect(decodeURIComponent(window.location.search)).toContain("not_in_records");
  });

  it("shows field diffs and links", async () => {
    open();
    fireEvent.click((await screen.findByText("7801234")).closest('[role="row"]')!);
    const panel = await screen.findByRole("dialog");
    const diff = within(panel).getByRole("table");
    const cells = within(diff).getAllByRole("row")[1]!;
    expect(cells.textContent).toContain("Invoice number");
    expect(cells.textContent).toContain("EXP/26-27/14");
    expect(cells.textContent).toContain("EXP/26-27/041");
    expect(cells.textContent).toContain("SB005");
    expect(cells.textContent).toContain("Amend the invoice number in GSTR-1 Table 9A");
    // explicit roles keep the table a table when the phone layout restyles it
    expect(diff.querySelector('thead[role="rowgroup"]')).toBeTruthy();
    expect(within(diff).getAllByRole("columnheader").length).toBe(5);
    expect(within(cells).getAllByRole("cell").length).toBe(4);
    expect(within(panel).getByRole("link", { name: "Open shipment" }).getAttribute("href")).toMatch(/^\/shipments\/.+/);
    expect(within(panel).getByRole("link", { name: "Open claim" }).getAttribute("href")).toMatch(/^\/payments\/incentives\?id=.+/);
  });

  it("a row we do not have shows its GSTR-1 line and no claim link", async () => {
    open();
    fireEvent.click((await screen.findByText("7801299")).closest('[role="row"]')!);
    const panel = await screen.findByRole("dialog");
    expect(within(panel).queryByRole("link", { name: "Open claim" })).toBeNull();
    expect(within(panel).queryByRole("link", { name: "Open shipment" })).toBeNull();
    expect(within(panel).getByText(/EximFlow has no shipping bill for it/)).toBeTruthy();
  });
});

describe("versions (AC3)", () => {
  it("lists earlier versions", async () => {
    const { container } = open();
    await screen.findByText(/Version 1/);
    expect(screen.queryByText(/^Earlier versions/)).toBeNull();
    choose(container, gstr1(json({ n: 2 })));
    fireEvent.click(screen.getByRole("button", { name: "Upload GSTR-1" }));
    const summary = await screen.findByText("Earlier versions (1)");
    fireEvent.click(summary);
    expect(screen.getByText(new RegExp(`^Version 1 · 24AAACE1234F1Z5 · GSTR1_24AAACE1234F1Z5_.*\\.json · uploaded `))).toBeTruthy();
  });
});

describe("states (AC4)", () => {
  it("loading empty and error states", async () => {
    // loading: skeleton while the check is read
    const view = open();
    expect(document.querySelector(".animate-pulse")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    await screen.findByText("7801234");
    view.unmount();

    // no upload for the month
    open("period=2020-03");
    expect(await screen.findByText("No GSTR-1 uploaded for March 2020")).toBeTruthy();
    // nothing to filter in a month without an upload
    expect(screen.queryByRole("button", { name: /^Mismatch/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Upload GSTR-1" })).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    view_cleanup();

    // an upload with no rows
    const empty: TaxReturnCheck = { kind_code: "IN_GSTR1", period: "2026-11", entity_id: "e", tax_id: "24AAACE1234F1Z5", upload: { id: "u", entity_id: "e", pack_code: "IN", kind_code: "IN_GSTR1", tax_id: "24AAACE1234F1Z5", period: "2026-11", version: 1, superseded_at: null, filename: "a.json", sha256: "x", line_count: 0, created_at: "2026-12-01T00:00:00Z", created_by: null }, uploads: [], counts: { matched: 0, mismatch: 0, missing_from_return: 0, not_in_records: 0 }, rows: [] };
    vi.spyOn(taxReturnsMock, "check").mockResolvedValue(empty);
    open("period=2026-11");
    expect(await screen.findByText("No IGST-paid shipping bills or GSTR-1 exports this month")).toBeTruthy();
    view_cleanup();

    // API error with retry
    const check = vi.spyOn(taxReturnsMock, "check").mockRejectedValueOnce(mockError(500, "The server is down."));
    open("period=2026-11");
    expect(await screen.findByRole("alert")).toBeTruthy();
    check.mockResolvedValue(empty);
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByText("No IGST-paid shipping bills or GSTR-1 exports this month")).toBeTruthy();
  });

  it("read only without finance write", async () => {
    perms.value = ["finance:read"];
    const { container } = open();
    await screen.findByText("7801234");
    expect(screen.queryByRole("button", { name: "Upload GSTR-1" })).toBeNull();
    expect(fileInput(container)).toBeNull();
  });

  it("no access without finance read", async () => {
    perms.value = [];
    const check = vi.spyOn(taxReturnsMock, "check");
    const uploads = vi.spyOn(taxReturnsMock, "uploads");
    open();
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    expect(check).not.toHaveBeenCalled();
    expect(uploads).not.toHaveBeenCalled();
  });

  it("hidden outside India", async () => {
    setCurrentDemo("demo_owner", "org_demo_harbourline");
    open();
    expect(await screen.findByText("The IGST refund check isn't available in your country")).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 1 }).length).toBe(1);
    // the tab is not offered either
    expect(screen.getByRole("link", { name: "Scrips" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "IGST refund check" })).toBeNull();
  });

  it("a future month in the URL falls back to the default month", async () => {
    open("period=2999-01");
    expect(await screen.findByText(`GSTR-1 for ${monthText(PERIOD)}`)).toBeTruthy();
  });

  it("a failed pack request is an error, not 'not available in your country'", async () => {
    setApiMode("http");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ title: "Server error", status: 500 }), { status: 500, headers: { "content-type": "application/problem+json" } })));
    open();
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByText("The IGST refund check isn't available in your country")).toBeNull();
  });

  it("keeps the tab while the pack loads, so it does not pop in", async () => {
    setCurrentDemo("demo_owner", "org_demo_harbourline");
    render(<IncentiveTabs />, { wrapper: Providers });
    expect(screen.getByRole("link", { name: "IGST refund check" })).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("link", { name: "IGST refund check" })).toBeNull());
  });

  it("offers the tab in India", async () => {
    render(<IncentiveTabs />, { wrapper: Providers });
    expect(await screen.findByRole("link", { name: "IGST refund check" })).toBeTruthy();
  });
});

function view_cleanup() {
  cleanup();
  qc.clear();
}
