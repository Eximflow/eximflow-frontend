import "@/components/ui/__tests__/helpers";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui/toast";
import { callOp } from "@/lib/api/core";
import { makeQueryClient } from "@/lib/api/core/query-client";
import "@/lib/api/me";
import { resetExportControlsMock } from "@/lib/api/export-controls";
import { setCurrentDemo } from "@/lib/auth/demo";
import { ExportLicenceScreen } from "../export-licence-screen";
import { ExportLicencesScreen } from "../export-licences-screen";
import { ExportLicencesLinkCard } from "../link-card";

// The record page keeps its tab in the URL, so a test picks the tab through the query string.
const url = vi.hoisted(() => ({ query: "" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/compliance/export-licences", useSearchParams: () => new URLSearchParams(url.query) }));

const meLoaded = (c: QueryClient) => c.getQueryCache().findAll({ queryKey: ["me"] }).some((q) => q.state.status === "success");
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
  resetExportControlsMock();
  setCurrentDemo("demo_owner");
  url.query = "";
});
afterEach(() => setCurrentDemo(null));

const licenceId = async (number: string) => (await callOp("list_export_licences", { query: {} })).items.find((l) => l.number === number)!.id;

describe("ECL-01 export licence register", () => {
  it("ac3_lists_licences_with_status_pills_and_balances", async () => {
    renderIt(<ExportLicencesScreen />);
    const table = await screen.findByRole("table", { name: "Export licences" });
    const row = (await within(table).findByText("D2026-014477")).closest('[role="row"]') as HTMLElement;
    expect(row).toHaveTextContent("Valid");
    expect(row).toHaveTextContent("of");
    expect(within(table).getByText("SIEL/2027/00421").closest('[role="row"]')).toHaveTextContent("Not yet valid");
    expect(within(table).getByText("0311009876").closest('[role="row"]')).toHaveTextContent("Expired");
    expect(within(table).getByText("D2026-009120").closest('[role="row"]')).toHaveTextContent("Exhausted");
  });
});

describe("ECL-02 export licence record", () => {
  it("ac3_shows_balance_rings_and_permitted_countries_and_end_users", async () => {
    renderIt(<ExportLicenceScreen id={await licenceId("D2026-014477")} />);
    expect(await screen.findByText("D2026-014477")).toBeInTheDocument();
    await waitFor(() => expect(document.querySelector("[data-balance]")).not.toBeNull());
    expect(screen.getAllByRole("img", { name: /Value left: 27% left/ }).length).toBeGreaterThan(0);
    expect(screen.getByText("Sahara Telecom FZ-LLC")).toBeInTheDocument();
  });

  it("ac3_drawdowns_table_marks_reversed_ones", async () => {
    url.query = "tab=drawdowns";
    renderIt(<ExportLicenceScreen id={await licenceId("D2026-014477")} />);
    const table = await screen.findByRole("table", { name: "Drawdowns on this licence" });
    expect(within(table).getByText("SO-2026-0114 line 1")).toBeInTheDocument();
    expect(within(table).getByText(/Reversed: Shipment cancelled/)).toBeInTheDocument();
  });

  it("ac3_adding_a_statement_uploads_a_document_then_attaches_it", async () => {
    const id = await licenceId("D2026-014477");
    url.query = "tab=statements";
    renderIt(<ExportLicenceScreen id={id} />);
    expect(await screen.findByText(/Signed statement/)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Add statement" })[0]);
    const dlg = await screen.findByRole("dialog", { name: "Add an end-user statement" });
    // Nothing chosen: both problems are named and nothing is sent.
    fireEvent.click(within(dlg).getByRole("button", { name: "Upload and add" }));
    expect(await within(dlg).findByText("Choose the signed statement.")).toBeInTheDocument();
    expect(within(dlg).getByText("Choose the end user.")).toBeInTheDocument();
    expect((await callOp("list_export_licence_end_user_statements", { path: { licence_id: id } })).items).toHaveLength(1);
  });

  it("ac3_a_chosen_file_is_uploaded_as_a_document_and_the_statement_attached", async () => {
    const id = await licenceId("D2026-014477");
    url.query = "tab=statements";
    renderIt(<ExportLicenceScreen id={id} />);
    fireEvent.click((await screen.findAllByRole("button", { name: "Add statement" }))[0]);
    const dlg = await screen.findByRole("dialog", { name: "Add an end-user statement" });
    const input = dlg.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(["signed"], "eus-sahara.pdf", { type: "application/pdf" })] } });
    expect(await within(dlg).findByText("eus-sahara.pdf")).toBeInTheDocument();
    fireEvent.click(within(dlg).getByRole("combobox"));
    fireEvent.click((await screen.findAllByRole("option"))[0]);
    fireEvent.click(within(dlg).getByRole("button", { name: "Upload and add" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const items = (await callOp("list_export_licence_end_user_statements", { path: { licence_id: id } })).items;
    expect(items).toHaveLength(2);
    expect(items[0].party_id).toBeTruthy();
    expect(items[0].document_id).toBeTruthy();
  });

  it("ac5_without_trade_write_there_is_no_add_statement", async () => {
    setCurrentDemo("demo_viewer");
    renderIt(<ExportLicenceScreen id={await licenceId("D2026-014477")} />);
    await screen.findByText("D2026-014477");
    await waitFor(() => expect(meLoaded(client)).toBe(true));
    expect(screen.queryByRole("button", { name: "Add statement" })).toBeNull();
  });
});

describe("compliance link card", () => {
  it("links to the register for people who can read trade data", async () => {
    renderIt(<ExportLicencesLinkCard />);
    expect(await screen.findByTestId("export-licences-link")).toHaveAttribute("href", "/compliance/export-licences");
  });
});

// Last: these replace the register's mock handler for the rest of the file.
describe("ECL-01 states", () => {
  it("ac5_shows_the_empty_state", async () => {
    const { defineMockOp } = await import("@/lib/api/core/ops");
    defineMockOp("list_export_licences", () => ({ items: [], next_cursor: null }));
    renderIt(<ExportLicencesScreen />);
    expect(await screen.findByText("No export licences yet")).toBeInTheDocument();
  });

  it("ac5_shows_an_error_with_retry", async () => {
    const { defineMockOp } = await import("@/lib/api/core/ops");
    const { mockError } = await import("@/lib/api/core/mock");
    defineMockOp("list_export_licences", () => {
      throw mockError(500, "Something went wrong");
    });
    renderIt(<ExportLicencesScreen />);
    expect(await screen.findByRole("button", { name: /try again|retry/i })).toBeInTheDocument();
  });
});
