import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { resetSalesMock, salesDb } from "@/lib/api/sales/mock/db";
import { salesOrdersMock } from "@/lib/api/sales-orders";
import { ProformaScreen } from "../proforma-screen";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/sales",
  notFound: () => {
    throw new Error("not found");
  },
}));

beforeEach(() => {
  setApiMode("mock");
  resetSalesMock();
  setCurrentDemo("demo_owner");
  vi.restoreAllMocks();
});

describe("proforma screen: an edit typed while the post-save refetch is in flight", () => {
  it("stays unsaved: Save stays enabled and the typed text is kept", async () => {
    const draft = salesDb().salesOrders.list({ filter: (o) => o.status === "draft" })[0];
    renderWithProviders(<ProformaScreen id={draft.id} />);
    const notes = (await screen.findAllByRole("textbox")).find((e) => e.tagName === "TEXTAREA") as HTMLTextAreaElement;
    const saveBtn = () => screen.getByRole("button", { name: "Save proforma" }) as HTMLButtonElement;

    fireEvent.change(notes, { target: { value: "First note" } });
    await waitFor(() => expect(saveBtn().disabled).toBe(false));

    const real = salesOrdersMock.get.bind(salesOrdersMock);
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const spy = vi.spyOn(salesOrdersMock, "get").mockImplementation(async (...a) => {
      await gate;
      return real(...a);
    });
    fireEvent.click(saveBtn());
    // The refetch after the save is now held at the gate.
    await waitFor(() => expect(spy).toHaveBeenCalled());
    fireEvent.change(notes, { target: { value: "Second note typed during the refetch" } });
    await act(async () => release());
    await screen.findByText("Proforma saved");
    await act(async () => {});
    expect((notes as HTMLTextAreaElement).value).toBe("Second note typed during the refetch");
    expect(saveBtn().disabled).toBe(false);
  });

  it("a plain save with no edit meanwhile leaves nothing unsaved", async () => {
    const draft = salesDb().salesOrders.list({ filter: (o) => o.status === "draft" })[0];
    renderWithProviders(<ProformaScreen id={draft.id} />);
    const notes = (await screen.findAllByRole("textbox")).find((e) => e.tagName === "TEXTAREA") as HTMLTextAreaElement;
    const saveBtn = () => screen.getByRole("button", { name: "Save proforma" }) as HTMLButtonElement;
    fireEvent.change(notes, { target: { value: "Plain note" } });
    await waitFor(() => expect(saveBtn().disabled).toBe(false));
    fireEvent.click(saveBtn());
    await screen.findByText("Proforma saved");
    await waitFor(() => expect(saveBtn().disabled).toBe(true));
    expect(notes.value).toBe("Plain note");
  });

  it("Issue proforma does not go ahead without an edit typed during the save", async () => {
    const draft = salesDb().salesOrders.list({ filter: (o) => o.status === "draft" })[0];
    renderWithProviders(<ProformaScreen id={draft.id} />);
    const notes = (await screen.findAllByRole("textbox")).find((e) => e.tagName === "TEXTAREA") as HTMLTextAreaElement;
    const issueBtn = screen.getByRole("button", { name: "Issue proforma" }) as HTMLButtonElement;
    await waitFor(() => expect(issueBtn.disabled).toBe(false));
    const issue = vi.spyOn(salesOrdersMock, "issueProforma");
    fireEvent.change(notes, { target: { value: "First note" } });
    const real = salesOrdersMock.get.bind(salesOrdersMock);
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const get = vi.spyOn(salesOrdersMock, "get").mockImplementation(async (...a) => {
      await gate;
      return real(...a);
    });
    fireEvent.click(issueBtn);
    await waitFor(() => expect(get).toHaveBeenCalled());
    fireEvent.change(notes, { target: { value: "Typed during the save" } });
    await act(async () => release());
    await screen.findByText("Proforma saved");
    await act(async () => {});
    expect(issue).not.toHaveBeenCalled();
    expect(notes.value).toBe("Typed during the save");
  });
});
