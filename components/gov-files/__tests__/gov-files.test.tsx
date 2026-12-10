import "@/components/ui/__tests__/helpers";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui/toast";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { invoicesApi, resetTaxMock } from "@/lib/api/invoices";
import { govFilesApi, resetGovFilesMock } from "@/lib/api/gov-files";
import { resetAllMoneyMocks } from "@/lib/api/payments/mock";
import enGovFiles from "@/messages/en/gov-files.json";
import { GovFilesMenu, GovFilesPanel, ImportDialog, useGovFilesBulk } from "..";

vi.mock("next/navigation", () => ({ usePathname: () => "/payments", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

let qc: QueryClient;
const wrap = (ui: ReactNode) => (
  <QueryClientProvider client={qc}>
    <ToastProvider>{ui}</ToastProvider>
  </QueryClientProvider>
);
const IRN = "a".repeat(64);
const saved: string[] = [];

async function invoice(status: "draft" | "open") {
  const page = await invoicesApi.list({ status: [status], limit: 50 });
  return invoicesApi.get(page.items.find((i) => (status === "open" ? !!i.ref : true))!.id);
}
const file = (body: unknown, name = "response.json") => new File([typeof body === "string" ? body : JSON.stringify(body)], name, { type: "application/json" });

beforeEach(() => {
  setApiMode("mock");
  resetAllMoneyMocks();
  resetTaxMock();
  resetGovFilesMock();
  setCurrentDemo("demo_owner");
  saved.length = 0;
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    saved.push(this.href);
  });
  qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
});
afterEach(() => {
  vi.restoreAllMocks();
  setApiMode(null);
  setCurrentDemo(null);
});

describe("BM-180 government files on an invoice", () => {
  it("ac1_actions_by_pack: an IN workspace gets the file menu, a workspace whose pack has no kinds gets nothing", async () => {
    const inv = await invoice("open");
    const user = userEvent.setup();
    const { unmount } = render(wrap(<GovFilesMenu recordType="invoice" records={[{ id: inv.id }]} canWrite />));
    await user.click(await screen.findByRole("button", { name: "Government files" }));
    expect(await screen.findByRole("menuitem", { name: /Download e-invoice file \(IRP\)/ })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /Upload IRP response/ })).toBeTruthy();
    unmount();

    setCurrentDemo("demo_owner", "org_demo_nordhafen");
    qc.clear();
    render(wrap(<GovFilesPanel recordType="invoice" records={[{ id: inv.id }]} canWrite />));
    await waitFor(() => expect(qc.isFetching()).toBe(0));
    expect(await govFilesApi.kinds("invoice")).toEqual([]);
    expect(screen.queryByRole("button", { name: "Government files" })).toBeNull();
    expect(screen.queryByTestId("gov-files-panel")).toBeNull();
  });

  it("ac1_actions_by_pack: a person who can't write sees no actions, and shipments get their own kinds", async () => {
    const { unmount } = render(wrap(<GovFilesMenu recordType="invoice" records={[{ id: "x" }]} canWrite={false} />));
    expect(screen.queryByRole("button", { name: "Government files" })).toBeNull();
    unmount();
    const user = userEvent.setup();
    render(wrap(<GovFilesMenu recordType="shipment" records={[{ id: "s1" }]} canWrite />));
    await user.click(await screen.findByRole("button", { name: "Government files" }));
    expect(await screen.findByRole("menuitem", { name: /Download e-way bill file/ })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: /e-invoice/ })).toBeNull();
  });

  it("ac2_generate_and_incomplete: download saves the file; a draft opens the dialog with what's missing and nothing is saved", async () => {
    const ok = await invoice("open");
    const draft = await invoice("draft");
    const user = userEvent.setup();
    const { rerender } = render(wrap(<GovFilesMenu recordType="invoice" records={[{ id: ok.id }]} canWrite />));
    await user.click(await screen.findByRole("button", { name: "Government files" }));
    await user.click(await screen.findByRole("menuitem", { name: /Download e-invoice file/ }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]).toMatch(/^data:application\/json/);
    expect(await screen.findByText(/is ready: 1 record\./)).toBeTruthy();

    rerender(wrap(<GovFilesMenu recordType="invoice" records={[{ id: ok.id }, { id: draft.id }]} canWrite />));
    await user.click(screen.getByRole("button", { name: "Government files" }));
    await user.click(await screen.findByRole("menuitem", { name: /Download e-invoice file/ }));
    const dialog = await screen.findByRole("dialog", { name: "Some records are missing data" });
    const list = within(dialog).getByTestId("gov-incomplete");
    expect(within(list).getByText("ref")).toBeTruthy();
    expect(within(list).getByText("Draft (no number yet)")).toBeTruthy();
    expect(within(list).getByRole("link", { name: "Fix Draft (no number yet)" }).getAttribute("href")).toBe(`/payments/invoices/${draft.id}`);
    expect(saved).toHaveLength(1);
  });

  it("ac3_import_outcomes: each row shows its outcome and applied rows give the invoice its reference", async () => {
    const inv = await invoice("open");
    const user = userEvent.setup();
    const kinds = await govFilesApi.kinds("invoice");
    render(wrap(<ImportDialog kind={kinds.find((k) => k.direction === "import_response")!} onClose={() => {}} />));
    const body = [
      { DocDtls: { No: inv.ref }, Irn: IRN, SignedQRCode: "qr-data" },
      { DocDtls: { No: "NOPE/1" }, Irn: IRN },
      { DocDtls: { No: inv.ref }, Irn: "short" },
    ];
    await user.upload(document.querySelector('input[type="file"]') as HTMLInputElement, file(body));
    await user.click(await screen.findByRole("button", { name: "Read the response" }));
    const table = await screen.findByRole("table", { name: "Results" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getAllByRole("cell")[2].textContent)).toEqual(["Recorded", "Not found", "Invalid"]);
    expect(screen.getByRole("status").textContent).toBe("1 invoice updated with its reference.");
    expect((await invoicesApi.get(inv.id)).e_invoice_reference).toBe(IRN);

    await user.click(screen.getByRole("button", { name: "Upload another" }));
    await user.upload(document.querySelector('input[type="file"]') as HTMLInputElement, file([body[0]]));
    await user.click(await screen.findByRole("button", { name: "Read the response" }));
    expect(await screen.findByText("Already recorded")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("No invoice was updated.");
  });

  it("ac3_import_outcomes: a file that isn't the portal's JSON shows the server's message and records nothing", async () => {
    const user = userEvent.setup();
    const kinds = await govFilesApi.kinds("invoice");
    render(wrap(<ImportDialog kind={kinds.find((k) => k.direction === "import_response")!} onClose={() => {}} />));
    await user.upload(document.querySelector('input[type="file"]') as HTMLInputElement, file("<html><script>alert(1)</script></html>"));
    await user.click(await screen.findByRole("button", { name: "Read the response" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/couldn't read this file/);
    expect(document.body.innerHTML).not.toContain("<script>alert");
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("ac4_unverified_note_and_copy: to_verify kinds carry the note, and no copy says EximFlow files anything", async () => {
    const inv = await invoice("open");
    const user = userEvent.setup();
    render(wrap(<GovFilesMenu recordType="invoice" records={[{ id: inv.id }]} canWrite />));
    await user.click(await screen.findByRole("button", { name: "Government files" }));
    const upload = await screen.findByRole("menuitem", { name: /Upload IRP response/ });
    expect(within(upload).getByText("Format not yet verified by an expert")).toBeTruthy();
    const verified = screen.getByRole("menuitem", { name: /Download e-invoice file/ });
    expect(within(verified).queryByText("Format not yet verified by an expert")).toBeNull();

    const strings: string[] = [];
    const walk = (n: unknown) => (typeof n === "string" ? strings.push(n) : Object.values(n as object).forEach(walk));
    walk(enGovFiles);
    const joined = strings.join("\n");
    expect(joined).not.toMatch(/\bsubmit/i);
    expect(joined).not.toMatch(/\b(we|EximFlow) (file|filed|files|send|sends|submit)\b/i);
    expect(joined).toMatch(/You file on the portal yourself/);
  });
});

describe("BM-180 bulk download on the invoices list", () => {
  function Harness({ rows }: { rows: { id: string }[] }) {
    const bulk = useGovFilesBulk<{ id: string }>("invoice", true);
    return (
      <>
        {bulk.actions.map((a) => (
          <button key={a.id} disabled={!!a.disabledReason?.(rows)} title={a.disabledReason?.(rows) ?? undefined} onClick={() => void a.run(rows, () => {})}>
            {a.label}
          </button>
        ))}
        {bulk.dialogs}
      </>
    );
  }

  it("ac5_bulk_limit: up to 100 selected downloads; 101 disables the action with a hint and sends nothing", async () => {
    const page = await invoicesApi.list({ status: ["open"], limit: 50 });
    const real = page.items.filter((i) => i.ref).slice(0, 3).map((i) => ({ id: i.id }));
    const user = userEvent.setup();
    const generate = vi.spyOn(govFilesApi, "generate");
    const { rerender } = render(wrap(<Harness rows={real} />));
    await user.click(await screen.findByRole("button", { name: "Download e-invoice file (IRP)" }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(generate).toHaveBeenCalledWith("IN_EINVOICE_JSON", real.map((r) => r.id));

    const many = Array.from({ length: 101 }, (_, i) => ({ id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}` }));
    rerender(wrap(<Harness rows={many} />));
    const button = screen.getByRole("button", { name: "Download e-invoice file (IRP)" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.title).toBe("A file holds up to 100 records. Select fewer.");
    await user.click(button);
    expect(generate).toHaveBeenCalledTimes(1);

    const hundred = many.slice(0, 100);
    rerender(wrap(<Harness rows={hundred} />));
    expect((screen.getByRole("button", { name: "Download e-invoice file (IRP)" }) as HTMLButtonElement).disabled).toBe(false);
  });
});
