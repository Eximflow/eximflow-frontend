import "@/components/ui/__tests__/helpers";
import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core";
import { mockError } from "@/lib/api/core/mock";
import { resetSigningMock, setMockDocumentSignatures, signingApi, type DocumentSignature } from "@/lib/api/signing";
import { setCurrentDemo } from "@/lib/auth/demo";
import { SignaturesPanel } from "../signatures-panel";

const sig = (over: Partial<DocumentSignature> = {}): DocumentSignature => ({
  field_name: "Signature1",
  signer_name: "A. Person",
  certificate_subject: "CN=A. Person",
  certificate_fingerprint_sha256: "1f3a".padEnd(64, "0"),
  signed_at: new Date(Date.now() - 3_600_000).toISOString(),
  valid: true,
  intact: true,
  covers_whole_document: true,
  revocation_checked: false,
  problems: ["revocation_not_checked"],
  ...over,
});

const show = (id: string) =>
  render(
    <Providers>
      <SignaturesPanel documentId={id} />
    </Providers>,
  );

beforeEach(() => {
  setApiMode("mock");
  resetSigningMock();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setCurrentDemo(null);
  setApiMode(null);
  vi.restoreAllMocks();
});

describe("signatures panel (DOC-06)", () => {
  it("ac4_states", async () => {
    setMockDocumentSignatures("doc-ok", [sig()]);
    setMockDocumentSignatures("doc-part", [sig({ signer_name: "B. Partial", covers_whole_document: false, revocation_checked: true, problems: ["not_whole_document"] })]);
    setMockDocumentSignatures("doc-bad", [sig({ signer_name: null, certificate_subject: null, valid: false, intact: false, problems: ["modified_after_signing", "revocation_not_checked", "some_new_code"] })]);

    // Valid: check mark, whole document, revocation note, no problem list.
    const ok = show("doc-ok");
    const okRow = (await screen.findByText("A. Person")).closest("li")!;
    expect(okRow.getAttribute("data-verdict")).toBe("ok");
    expect(within(okRow).getByText("Valid")).toBeTruthy();
    expect(within(okRow).getByText(/Whole document · Revocation not checked/)).toBeTruthy();
    expect(within(okRow).getByText(/^SHA-256 1F:3A:/)).toBeTruthy();
    expect(okRow.querySelector("ul")).toBeNull();
    ok.unmount();

    // Partial coverage: warn with its problem; revocation was checked so no note.
    const part = show("doc-part");
    const partRow = (await screen.findByText("B. Partial")).closest("li")!;
    expect(partRow.getAttribute("data-verdict")).toBe("warn");
    expect(within(partRow).getByText("Check")).toBeTruthy();
    expect(within(partRow).getByText("Doesn't cover the whole document")).toBeTruthy();
    expect(within(partRow).queryByText(/Revocation not checked/)).toBeNull();
    part.unmount();

    // Broken: block, unknown signer, problems (revocation not repeated; unknown codes shown as sent).
    const bad = show("doc-bad");
    const badRow = (await screen.findByText("Unknown signer")).closest("li")!;
    expect(badRow.getAttribute("data-verdict")).toBe("block");
    expect(within(badRow).getByText("Not valid")).toBeTruthy();
    const problems = within(badRow).getAllByRole("listitem").map((li) => li.textContent);
    expect(problems).toEqual(["Changed after signing", "some_new_code"]);
    bad.unmount();

    // Empty.
    const empty = show("doc-none");
    expect(await screen.findByText("No digital signatures in this file.")).toBeTruthy();
    empty.unmount();
  });

  it("loading, error and no-access states", async () => {
    let resolve: (v: DocumentSignature[]) => void = () => {};
    const spy = vi.spyOn(signingApi, "signatures").mockImplementationOnce(() => new Promise((r) => (resolve = r)));
    const loading = show("doc-wait");
    expect(loading.container.querySelector('[aria-busy="true"]')).not.toBeNull();
    resolve([]);
    expect(await screen.findByText("No digital signatures in this file.")).toBeTruthy();
    loading.unmount();

    spy.mockRejectedValueOnce(mockError(403, "Forbidden", { code: "forbidden" }, "Forbidden"));
    const denied = show("doc-403");
    expect(await screen.findByText("You don't have access to this document's signatures.")).toBeTruthy();
    denied.unmount();

    spy.mockRejectedValueOnce(mockError(500, "Server error", undefined, "Server error"));
    show("doc-500");
    expect(await screen.findByRole("button", { name: /try again|retry/i })).toBeTruthy();
  });
});
