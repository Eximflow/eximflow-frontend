import { screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { invoicesApi } from "@/lib/api/invoices";
import { setCurrentDemo } from "@/lib/auth/demo";
import { InvoicePrint } from "../invoice-print";

it("prints the selected issued invoice ref, customer and currency from the records API", async () => {
  setCurrentDemo("demo_owner");
  try {
    const issued = (await invoicesApi.list({ status: ["open"] })).items.find((i) => i.kind === "commercial")!;
    renderWithProviders(<InvoicePrint kind="commercial-invoice" id={issued.id} />);
    const sheet = await screen.findByRole("article");
    expect(sheet).toHaveTextContent(issued.ref!);
    expect(sheet).toHaveTextContent(issued.customer_name!);
    expect(sheet).toHaveTextContent(issued.currency);
  } finally {
    setCurrentDemo(null);
  }
});
