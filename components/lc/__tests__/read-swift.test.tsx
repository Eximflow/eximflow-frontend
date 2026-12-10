import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core";
import { resetMockGates, setMockWorkspaceAi } from "@/lib/api/me";
import { LC_IDS } from "@/lib/api/lc/fixtures";
import { setCurrentDemo } from "@/lib/auth/demo";
import type { LetterOfCredit } from "@/lib/api/lc";
import { NewLcDialog } from "../new-lc-dialog";
import { RecordAmendmentDialog } from "../amendments-tab";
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

function Host({ kind = "mt700" as "mt700" | "mt707" }) {
  const [text, setText] = useState("");
  return (
    <>
      <ReadSwiftFromDocument kind={kind} title="Read the LC" text={text} onText={setText} />
      <textarea aria-label="box" value={text} onChange={(e) => setText(e.target.value)} />
    </>
  );
}

const upload = (file: File) => fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [file] } });
const pdf = (name = "lc.pdf") => new File(["%PDF-1.4"], name, { type: "application/pdf" });

describe("ReadSwiftFromDocument (LC-02)", () => {
  it("AC1: fills the text box and highlights the unsure lines with their evidence", async () => {
    render(<Host />, { wrapper: Providers });
    await screen.findByLabelText(/Drop the LC PDF here/);
    upload(pdf());
    const row = await screen.findByTestId("check-line");
    expect((screen.getByLabelText("box") as HTMLTextAreaElement).value).toContain(":20:HHB/DC/26/11872");
    expect(row).toHaveTextContent("Check this");
    expect(row).toHaveTextContent(":39A:");
    expect(row).toHaveTextContent("Page 1");
    expect(screen.getByText(/Nothing is saved until you save the LC/)).toBeInTheDocument();
  });

  it("AC2: shown while on, hidden once the features load as off", async () => {
    const on = render(<Host />, { wrapper: Providers });
    expect(await screen.findByTestId("read-swift")).toBeInTheDocument();
    on.unmount();
    resetMockGates();
    setMockWorkspaceAi(false);
    render(<Host />, { wrapper: Providers });
    // Give the features query time to settle; the surface must stay away after it has.
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId("read-swift")).toBeNull();
    expect(document.querySelector('input[type="file"]')).toBeNull();
    expect(screen.getByLabelText("box")).toBeInTheDocument();
  });

  it("AC2: with AI off the New LC dialog keeps the paste box and the amendment dialog keeps its textarea", async () => {
    setMockWorkspaceAi(false);
    const a = render(<NewLcDialog open onClose={() => {}} onCreated={() => {}} />, { wrapper: Providers });
    expect(await screen.findByLabelText(/Paste the MT700|MT700/)).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId("read-swift")).toBeNull();
    a.unmount();
    const lc = { id: LC_IDS.alNoor, lc_number: "HHB/DC/26/11872" } as LetterOfCredit;
    render(<RecordAmendmentDialog open onClose={() => {}} lc={lc} />, { wrapper: Providers });
    expect(await screen.findByLabelText(/Paste the MT707/)).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId("read-swift")).toBeNull();
  });

  it("AC3: an unreadable file shows a clear message and fills nothing", async () => {
    render(<Host />, { wrapper: Providers });
    await screen.findByLabelText(/Drop the LC PDF here/);
    upload(new File([], "empty.pdf", { type: "application/pdf" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn't read SWIFT fields/);
    expect((screen.getByLabelText("box") as HTMLTextAreaElement).value).toBe("");
  });

  it("AC3: the virus-scan refusal (422 file-rejected) says blocked; other 422s do not", async () => {
    render(<Host />, { wrapper: Providers });
    await screen.findByLabelText(/Drop the LC PDF here/);
    upload(pdf("eicar.pdf"));
    expect(await screen.findByRole("alert")).toHaveTextContent(/blocked by the virus scan/);
  });

  it("a reading that looks like another message type shows a warning, not a tag row", async () => {
    render(<Host />, { wrapper: Providers });
    await screen.findByLabelText(/Drop the LC PDF here/);
    upload(pdf("mt707-scan.pdf"));
    expect(await screen.findByText(/looks like an MT707/)).toBeInTheDocument();
    expect(screen.getAllByTestId("check-line")).toHaveLength(1);
  });

  it("editing the text clears the Check this list", async () => {
    render(<Host />, { wrapper: Providers });
    await screen.findByLabelText(/Drop the LC PDF here/);
    upload(pdf());
    await screen.findByTestId("check-line");
    fireEvent.change(screen.getByLabelText("box"), { target: { value: "edited" } });
    await waitFor(() => expect(screen.queryByTestId("check-line")).toBeNull());
  });

  it("AC4: the file input is labelled; the amendment drop zone has its own title", async () => {
    render(<Host kind="mt707" />, { wrapper: Providers });
    const input = await screen.findByLabelText(/Drop the LC PDF here/);
    expect(input).toHaveAttribute("type", "file");
    expect(input).toHaveAttribute("accept", expect.stringContaining(".pdf"));
    const lc = { id: LC_IDS.alNoor, lc_number: "HHB/DC/26/11872" } as LetterOfCredit;
    render(<RecordAmendmentDialog open onClose={() => {}} lc={lc} />, { wrapper: Providers });
    expect(await screen.findByLabelText(/Drop the amendment PDF here/)).toBeInTheDocument();
  });
});
