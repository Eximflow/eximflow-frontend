import "@/components/ui/__tests__/helpers";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ToastProvider } from "@/components/ui/toast";
import { makeQueryClient } from "@/lib/api/core/query-client";
import "@/lib/api/me";
import { resetExportControlsMock } from "@/lib/api/export-controls";
import type { ProductDetail } from "@/lib/api/products";
import { setCurrentDemo } from "@/lib/auth/demo";
import { ExportControlTab } from "../export-control-tab";

const product = { id: "prd_tab_1" } as ProductDetail;
let client: QueryClient;

function renderTab(readOnly = false) {
  client = makeQueryClient();
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
  return render(<ExportControlTab product={product} readOnly={readOnly} />, { wrapper: Wrapper });
}

const meLoaded = (c: QueryClient) => c.getQueryCache().findAll({ queryKey: ["me"] }).some((q) => q.state.status === "success");
const card = async (regime: string) => {
  await screen.findByRole("heading", { name: /US EAR/ });
  return document.querySelector(`[data-regime="${regime}"]`) as HTMLElement;
};

beforeEach(() => {
  resetExportControlsMock();
  setCurrentDemo("demo_owner");
});
afterEach(() => setCurrentDemo(null));

describe("PRD-14 export control tab", () => {
  it("ac1_one_card_per_regime_with_code_list_version_method_and_review_date", async () => {
    renderTab();
    const ear = await card("ear");
    expect(within(ear).getByTestId("export-code")).toHaveTextContent("5A002");
    expect(ear).toHaveTextContent("Commerce Control List (2026)");
    expect(ear).toHaveTextContent("classified by an adviser");
    expect(ear).toHaveTextContent(/review by \d{1,2} \w+ \d{4}/);
    // Regimes of the other enabled packs each get a card; unclassified ones say so.
    expect(document.querySelector('[data-regime="scomet"]')).toHaveTextContent("Not classified");
    expect(within(document.querySelector('[data-regime="scomet"]') as HTMLElement).getByRole("button", { name: "Classify" })).toBeInTheDocument();
  });

  it("ac1_not_listed_shows_the_regime_code_and_ac4_overdue_review_is_highlighted", async () => {
    renderTab();
    await card("ear");
    const eu = document.querySelector('[data-regime="eu_dual_use"]') as HTMLElement;
    expect(eu).toHaveTextContent("Not listed");
    expect(eu).toHaveAttribute("data-review-due", "true");
    expect(eu).toHaveTextContent("Review due");
    expect(eu).toHaveTextContent(/Review overdue since/);
    expect(document.querySelector('[data-regime="ear"]')).not.toHaveAttribute("data-review-due");
    expect(screen.getByRole("status")).toHaveTextContent("1 classification is due for review");
  });

  it("ac1_classifying_saves_and_shows_the_new_card", async () => {
    renderTab();
    await card("ear");
    const scomet = document.querySelector('[data-regime="scomet"]') as HTMLElement;
    fireEvent.click(within(scomet).getByRole("button", { name: "Classify" }));
    const dlg = await screen.findByRole("dialog", { name: /Classify under India SCOMET/ });
    fireEvent.change(within(dlg).getByLabelText("Control code"), { target: { value: "5A002" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Save classification" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(within(document.querySelector('[data-regime="scomet"]') as HTMLElement).getByTestId("export-code")).toHaveTextContent("5A002"));
    expect(document.querySelector('[data-regime="scomet"]')).toHaveTextContent("SCOMET list (2025)");
  });

  it("ac2_a_server_422_shows_inline_on_the_code", async () => {
    renderTab();
    await card("ear");
    fireEvent.click(within(document.querySelector('[data-regime="scomet"]') as HTMLElement).getByRole("button", { name: "Classify" }));
    const dlg = await screen.findByRole("dialog");
    fireEvent.change(within(dlg).getByLabelText("Control code"), { target: { value: "not-a-code" } });
    // The pattern is only a hint: the dialog still sends it, and the server's answer lands under the field.
    expect(within(dlg).getByText(/does not look like a SCOMET list code/)).toBeInTheDocument();
    fireEvent.click(within(dlg).getByRole("button", { name: "Save classification" }));
    expect(await within(dlg).findByText(/is not a SCOMET list code/)).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("ac5_without_master_write_there_are_no_actions", async () => {
    setCurrentDemo("demo_viewer");
    renderTab();
    await card("ear");
    // Permissions must have loaded, or "no button" would be true while /me is still loading.
    await waitFor(() => expect(meLoaded(client)).toBe(true));
    expect(screen.queryByRole("button", { name: "Classify" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
  });

  it("ac5_a_read_only_product_hides_actions_too", async () => {
    renderTab(true);
    await card("ear");
    expect(screen.queryByRole("button", { name: "Classify" })).toBeNull();
  });

  it("ac5_an_error_shows_a_retry_state", async () => {
    const { defineMockOp } = await import("@/lib/api/core/ops");
    const { mockError } = await import("@/lib/api/core/mock");
    defineMockOp("list_product_export_controls", () => {
      throw mockError(500, "Something went wrong");
    });
    renderTab();
    expect(await screen.findByRole("button", { name: /try again|retry/i })).toBeInTheDocument();
  });
});
