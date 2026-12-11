import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@/components/ui/__tests__/helpers";
import { ToastProvider } from "@/components/ui/toast";
import { setApiMode } from "@/lib/api/core/config";
import { mockError } from "@/lib/api/core/mock";
import { resetAllMoneyMocks } from "@/lib/api/payments/mock";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { taxReturnsApi, taxReturnsHttp, taxReturnsMock, type TaxReturnCheck } from "@/lib/api/tax-returns";
import { setCurrentDemo } from "@/lib/auth/demo";
import { dayKey } from "@/lib/dates";
import { IgstCheckScreen } from "../igst-check-screen";
import { IncentiveTabs } from "../../shared";
import { previousMonth } from "@/lib/api/tax-returns/logic";

const perms = vi.hoisted(() => ({ value: ["finance:read", "finance:write"] as string[] }));
const nav = vi.hoisted(() => ({ search: "", replace: vi.fn() }));
vi.mock("@/lib/permissions", async (orig) => ({ ...(await orig<typeof import("@/lib/permissions")>()), usePermission: (p: string | string[]) => [p].flat().every((x) => perms.value.includes(x)) }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/payments/incentives/igst-check",
  useRouter: () => ({ push: nav.replace, replace: nav.replace }),
  useSearchParams: () => new URLSearchParams(nav.search),
}));

const PERIOD = previousMonth(dayKey(Date.now()));
const json = (body: object = { gstin: "24AAACE1234F1Z5" }) => JSON.stringify(body);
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
  nav.replace.mockReset();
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
    const button = screen.getByRole("button", { name: "Upload GSTR-1" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    choose(container, gstr1(json({ gstin: "24AAACE1234F1Z5", note: "second file" })));
    expect(screen.getByText(/Selected: gstr1\.json/)).toBeTruthy();
    expect(screen.getByText("Replaces version 1; the earlier version is kept.")).toBeTruthy();
    fireEvent.click(button);
    // pending state while the request runs
    await screen.findByText("Uploading the GSTR-1…");
    await screen.findByText("GSTR-1 uploaded as version 2.");
    expect(upload).toHaveBeenCalledTimes(1);
    expect(upload.mock.calls[0]![1]).toBe("IN_GSTR1");
    // the card shows the new version and the earlier one is listed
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
    const file = json({ gstin: "24AAACE1234F1Z5", note: "same" });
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
      ["tax_return_unreadable", { reason: "missing fp" }, "The file couldn't be read as a GSTR-1: missing fp"],
      ["tax_return_kind_unknown", {}, "This kind of return isn't supported."],
      ["tax_return_tax_id_unknown", {}, "This GSTIN isn't registered on any of your companies. Add it under Settings → Company → Registrations."],
      ["tax_return_tax_id_ambiguous", {}, "This GSTIN is registered on more than one of your companies, so we can't tell which one the return belongs to."],
    ];
    const upload = vi.spyOn(taxReturnsMock, "upload");
    for (const [code, details, text] of cases) {
      upload.mockRejectedValueOnce(mockError(422, "backend text", { code, ...details }));
      choose(container, gstr1());
      fireEvent.click(screen.getByRole("button", { name: "Upload GSTR-1" }));
      expect((await screen.findByRole("alert", {}, { timeout: 2000 })).textContent).toBe(text);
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
});

describe("match table (AC2)", () => {
  it("shows every status with its pill, in the API's order, with the counts", async () => {
    open();
    await screen.findByText("7801234");
    const table = screen.getByRole("table");
    const bodyRows = within(table).getAllByRole("row").slice(1);
    expect(bodyRows.map((r) => within(r).queryByText(/^(Matched|Mismatch|Missing from GSTR-1|Not in records)$/)?.textContent)).toEqual(["Mismatch", "Missing from GSTR-1", "Not in records", "Matched", "Matched"]);
    expect(within(table).getByText("EXP/26-27/041")).toBeTruthy();
    // "1 problem" and the GSTR-1 IGST with Indian grouping
    expect(within(table).getByText("1 problem")).toBeTruthy();
    expect(within(table).getAllByText(/1,80,000\.00/).length).toBeGreaterThan(0);
    const summary = screen.getByRole("region", { name: "Match summary" });
    expect(within(summary).getByText("Matched").nextSibling?.textContent).toBe("2");
    expect(within(summary).getByText("Mismatch").nextSibling?.textContent).toBe("1");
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
    choose(container, gstr1(json({ gstin: "24AAACE1234F1Z5", n: 2 })));
    fireEvent.click(screen.getByRole("button", { name: "Upload GSTR-1" }));
    const summary = await screen.findByText("Earlier versions (1)");
    fireEvent.click(summary);
    expect(screen.getByText(new RegExp(`^Version 1 · GSTR1_24AAACE1234F1Z5_.*\\.json · uploaded `))).toBeTruthy();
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

  it("offers the tab in India", async () => {
    render(<IncentiveTabs />, { wrapper: Providers });
    expect(await screen.findByRole("link", { name: "IGST refund check" })).toBeTruthy();
  });
});

function view_cleanup() {
  cleanup();
  qc.clear();
}
