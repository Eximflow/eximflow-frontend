import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core";
import { resetMockGates, setMockWorkspaceAi } from "@/lib/api/me";
import { setCurrentDemo } from "@/lib/auth/demo";
import { ReadSwiftFromDocument } from "../read-swift";

beforeEach(() => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  resetMockGates();
  setCurrentDemo(null);
  setApiMode(null);
});

const upload = (file: File) => fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [file] } });

describe("ReadSwiftFromDocument (LC-02)", () => {
  it("AC1: fills the text box and highlights the unsure lines with their evidence", async () => {
    const onText = vi.fn();
    render(<ReadSwiftFromDocument kind="mt700" title="Read the LC" onText={onText} />, { wrapper: Providers });
    await screen.findByLabelText(/Drop the LC PDF here/);
    upload(new File(["%PDF-1.4"], "lc.pdf", { type: "application/pdf" }));
    await waitFor(() => expect(onText).toHaveBeenCalledTimes(1));
    expect(onText.mock.calls[0][0]).toContain(":20:HHB/DC/26/11872");
    const row = await screen.findByTestId("check-line");
    expect(row).toHaveTextContent("Check this");
    expect(row).toHaveTextContent(":39A:");
    expect(row).toHaveTextContent("Page 1");
    expect(screen.getByText(/Nothing is saved until you save the LC/)).toBeInTheDocument();
  });

  it("AC2: hidden while document reading is off", async () => {
    setMockWorkspaceAi(false);
    const { container } = render(<ReadSwiftFromDocument kind="mt700" title="Read the LC" onText={() => {}} />, { wrapper: Providers });
    await waitFor(() => expect(container.querySelector("[data-testid=read-swift]")).toBeNull());
    expect(document.querySelector('input[type="file"]')).toBeNull();
  });

  it("AC3: an unreadable file shows a clear message and fills nothing", async () => {
    const onText = vi.fn();
    render(<ReadSwiftFromDocument kind="mt700" title="Read the LC" onText={onText} />, { wrapper: Providers });
    await screen.findByLabelText(/Drop the LC PDF here/);
    upload(new File([], "empty.pdf", { type: "application/pdf" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn't read SWIFT fields/);
    expect(onText).not.toHaveBeenCalled();
  });

  it("AC4: the file input is labelled and reachable", async () => {
    render(<ReadSwiftFromDocument kind="mt707" title="Read the amendment" onText={() => {}} />, { wrapper: Providers });
    const input = await screen.findByLabelText(/Drop the LC PDF here/);
    expect(input).toHaveAttribute("type", "file");
    expect(input).toHaveAttribute("accept", expect.stringContaining(".pdf"));
  });
});
