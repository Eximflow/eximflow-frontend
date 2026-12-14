import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { PrintGalleryScreen } from "../print-gallery-screen";
import { PrintPreviewScreen } from "../print-preview-screen";

const replace = vi.fn();
const push = vi.fn();
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  useRouter: () => ({ replace, push }),
  usePathname: () => "/print/commercial-invoice/ci-in-sa-0047",
}));

function wrap(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

describe("print preview (PRN-01…20)", () => {
  it("renders the document in the buyer's language by default", async () => {
    const { container } = wrap(<PrintPreviewScreen kind="commercial-invoice" id="ci-in-sa-0047" />);
    expect(await screen.findByTestId("print-stack")).toHaveAttribute("data-lang", "ar");
    expect(container.querySelector("article.pr-sheet")).toHaveAttribute("dir", "rtl");
    expect(screen.getByRole("heading", { level: 1 })).toBe(container.querySelector("article h1"));
  });

  it("follows ?lang= and ?paper=", async () => {
    wrap(<PrintPreviewScreen kind="commercial-invoice" id="ci-in-sa-0047" lang="fr" paper="Letter" />);
    const stack = await screen.findByTestId("print-stack");
    expect(stack).toHaveAttribute("data-lang", "fr");
    expect(stack).toHaveAttribute("data-paper", "Letter");
    expect(stack.querySelector("article h1")).toHaveTextContent("Facture commerciale");
  });

  it("changes the paper through the URL", async () => {
    wrap(<PrintPreviewScreen kind="quotation" id="qt-in-ae-118" />);
    await screen.findByTestId("print-stack");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Quotation");
    fireEvent.click(screen.getByRole("tab", { name: "Letter" }));
    expect(replace).toHaveBeenCalledWith(expect.stringContaining("paper=Letter"), { scroll: false });
  });

  it("zooms with + and − and prints with P", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    wrap(<PrintPreviewScreen kind="quotation" id="qt-in-ae-118" />);
    await screen.findByTestId("print-stack");
    const before = screen.getByText(/^\d+%$/).textContent;
    fireEvent.keyDown(window, { key: "+" });
    expect(screen.getByText(/^\d+%$/).textContent).not.toBe(before);
    fireEvent.keyDown(window, { key: "p" });
    expect(print).toHaveBeenCalled();
  });

  it("says when a document is hidden for the role, without document controls", async () => {
    wrap(<PrintPreviewScreen kind="commercial-invoice" id="demo-forbidden" />);
    expect(await screen.findByText("Hidden for your role")).toBeInTheDocument();
    expect(screen.queryByTestId("preview-controls")).toBeNull();
    expect(screen.queryByRole("button", { name: "Print or save PDF" })).toBeNull();
  });

  it("says when a document doesn't exist, and P prints nothing", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    print.mockClear();
    wrap(<PrintPreviewScreen kind="commercial-invoice" id="no-such-doc" />);
    expect(await screen.findByText("This document doesn't exist")).toBeInTheDocument();
    expect(screen.queryByTestId("preview-controls")).toBeNull();
    fireEvent.keyDown(window, { key: "p" });
    expect(print).not.toHaveBeenCalled();
  });

  it("offers the sample switcher only for sample ids", async () => {
    wrap(<PrintPreviewScreen kind="commercial-invoice" id="ci-in-sa-0047" />);
    await screen.findByTestId("print-stack");
    expect(screen.getByRole("combobox", { name: "Sample" })).toBeInTheDocument();
  });

  it("offers a retry when the service fails", async () => {
    wrap(<PrintPreviewScreen kind="commercial-invoice" id="demo-error" />);
    expect(await screen.findByRole("button", { name: /try again/i })).toBeInTheDocument();
  });

  it("explains an unknown layout", () => {
    wrap(<PrintPreviewScreen kind="crew-list" id="x" />);
    expect(screen.getByText("There's no print layout called “crew-list”")).toBeInTheDocument();
  });
});

describe("print gallery", () => {
  it("lists twenty layouts and filters by search and group", () => {
    wrap(<PrintGalleryScreen />);
    expect(screen.getAllByTestId("kind-card")).toHaveLength(20);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "PRN-15" } });
    expect(screen.getAllByTestId("kind-card").map((c) => c.getAttribute("data-kind"))).toEqual(["dg-declaration"]);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("tab", { name: /Bank/ }));
    expect(screen.getAllByTestId("kind-card")).toHaveLength(4);
  });

  it("shows an empty state with a way back", () => {
    wrap(<PrintGalleryScreen />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzzz" } });
    expect(screen.getByText("No layouts match “zzzz”")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Clear search" })[0]);
    expect(screen.getAllByTestId("kind-card")).toHaveLength(20);
  });

  it("focuses search with /", () => {
    wrap(<PrintGalleryScreen />);
    fireEvent.keyDown(window, { key: "/" });
    expect(screen.getByRole("searchbox")).toHaveFocus();
  });
});
