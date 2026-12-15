import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@/components/ui/__tests__/helpers";
import { ToastProvider } from "@/components/ui/toast";
import { setApiMode } from "@/lib/api/core/config";
import { defineMockOp } from "@/lib/api/core/ops";
import { setCurrentDemo } from "@/lib/auth/demo";
import { invoicesApi, mockTaxTreatments, resetTaxMock, type InvoiceDetail } from "@/lib/api/invoices";
import { resetAllMoneyMocks } from "@/lib/api/payments/mock";
import { PARTY_TAB_SEGMENTS } from "@/components/parties/tabs";
import { FinalizeProblems } from "../finalize-problems";
import { TaxTreatmentField } from "../tax-treatment-field";

vi.mock("next/navigation", () => ({ usePathname: () => "/payments", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

let qc: QueryClient;
const wrap = (ui: ReactNode) => (
  <QueryClientProvider client={qc}>
    <ToastProvider>{ui}</ToastProvider>
  </QueryClientProvider>
);

async function draft(): Promise<InvoiceDetail> {
  const page = await invoicesApi.list({ status: ["draft"] });
  return invoicesApi.get(page.items[0].id);
}

beforeEach(() => {
  setApiMode("mock");
  resetAllMoneyMocks();
  resetTaxMock();
  qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
});
afterEach(() => {
  defineMockOp("list_invoice_tax_treatments", () => mockTaxTreatments());
  setApiMode(null);
  setCurrentDemo(null);
});

describe("TaxTreatmentField", () => {
  it("AC1 preselects the default, previews its legend and what it needs", async () => {
    const inv = await draft();
    render(wrap(<TaxTreatmentField invoice={inv} canWrite />));
    expect(await screen.findByText("Export under LUT, without payment of IGST")).toBeInTheDocument();
    expect(screen.getByText(/SUPPLY MEANT FOR EXPORT UNDER LETTER OF UNDERTAKING/)).toBeInTheDocument();
    expect(screen.getByText(/Needs: LUT · IRN/)).toBeInTheDocument();
    expect(screen.getByText(/Proof: Customs declaration, one of Bill of lading \/ Air waybill, within 3 months/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("combobox", { name: /Tax treatment/ }));
    expect(await screen.findByText("Doesn't apply to this destination")).toBeInTheDocument();
    expect(screen.getByText("Buyer has no tax registration number")).toBeInTheDocument();
  });

  it("AC5 says so quietly when the country pack states no treatments", async () => {
    defineMockOp("list_invoice_tax_treatments", () => ({ ...mockTaxTreatments(), pack_states_treatments: false, options: [], default_code: null }));
    const inv = await draft();
    render(wrap(<TaxTreatmentField invoice={inv} canWrite />));
    expect(await screen.findByText("Your country pack doesn't state tax treatments yet.")).toBeInTheDocument();
  });

  it("AC5 tags a rule to verify", async () => {
    const inv = { ...(await draft()), tax_treatment_code: "export_igst" };
    render(wrap(<TaxTreatmentField invoice={inv} canWrite />));
    expect(await screen.findByText("Rule to verify")).toBeInTheDocument();
  });

  it("AC7 without finance:write the field is read-only and offers no e-invoice button", async () => {
    const inv = await draft();
    render(wrap(<TaxTreatmentField invoice={inv} canWrite={false} />));
    expect(await screen.findByText(/can view the tax treatment but not change it/)).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: /Tax treatment/ })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Add e-invoice reference" })).toBeNull();
  });

  it("AC7 shows an error with a retry when the treatments can't load", async () => {
    defineMockOp("list_invoice_tax_treatments", () => {
      throw new Error("boom");
    });
    const inv = await draft();
    render(wrap(<TaxTreatmentField invoice={inv} canWrite />));
    expect(await screen.findByText("Couldn't load the tax treatments.")).toBeInTheDocument();
  });

  it("AC4 shows the server's message inline for an invalid reference, then saves a valid one", async () => {
    const inv = await draft();
    render(wrap(<TaxTreatmentField invoice={inv} canWrite />));
    fireEvent.click(await screen.findByRole("button", { name: "Add e-invoice reference" }));
    const ref = await screen.findByLabelText(/^Reference/);
    fireEvent.change(ref, { target: { value: "nope" } });
    fireEvent.click(screen.getByRole("button", { name: "Save reference" }));
    expect(await screen.findByText(/doesn't look like a IRN reference/)).toBeInTheDocument();
    fireEvent.change(ref, { target: { value: "c".repeat(64) } });
    fireEvent.click(screen.getByRole("button", { name: "Save reference" }));
    await waitFor(async () => expect((await invoicesApi.get(inv.id)).e_invoice_reference).toBe("c".repeat(64)));
  });
});

describe("FinalizeProblems", () => {
  it("AC3 lists each problem with its fix link; the buyer link points at a real party tab", () => {
    const onAdd = vi.fn();
    render(
      wrap(
        <FinalizeProblems
          customerId="c1"
          onAddEInvoice={onAdd}
          problems={[
            { kind: "registration_expired", registration: "LUT", valid_to: "2026-03-31" },
            { kind: "buyer_id_missing", buyer_id: "VAT" },
            { kind: "e_invoice_reference_missing", scheme: "IRN", label: "IRN" },
          ]}
        />,
      ),
    );
    expect(screen.getByText(/LUT registration expired on 31 Mar 2026/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Update registrations" })).toHaveAttribute("href", "/settings/registrations");
    expect(screen.getByRole("link", { name: "Update the buyer's ids" })).toHaveAttribute("href", "/parties/c1/overview");
    expect(PARTY_TAB_SEGMENTS).toContain("overview");
    fireEvent.click(screen.getByRole("button", { name: "Add e-invoice reference" }));
    expect(onAdd).toHaveBeenCalled();
  });
});
