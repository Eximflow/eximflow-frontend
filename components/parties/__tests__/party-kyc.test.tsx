import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { defineMockOp, setApiMode } from "@/lib/api/core";
import { mockError, mockResponse } from "@/lib/api/core/mock";
import { PartyKyc } from "../party-kyc";

const id = "qa-party";
const file = { document_id: "doc-a", subject_id: id, subject_type: "party", is_current: true, original_filename: "QA1215-KYC.xlsx" };
const row = { id: "record", kind: "trade_licence", document_id: "doc-a", expires_on: "2027-02-15", status_label: "Valid", title: file.original_filename };
let saved = false;
const post = vi.fn();
beforeEach(() => {
  setApiMode("mock");
  saved = false;
  post.mockReset();
  defineMockOp("list_party_kyc_documents", () => mockResponse({ party_id: id, items: saved ? [row] : [] }) as never);
  defineMockOp("list_files", () => mockResponse({ items: [file, { ...file, subject_id: "another-party", original_filename: "excluded" }], next_cursor: null }) as never);
  defineMockOp("create_party_kyc_document", (init) => {
    post(init);
    saved = true;
    return mockResponse(row) as never;
  });
});
afterEach(() => setApiMode(null));

async function fill() {
  const user = userEvent.setup();
  renderWithProviders(<PartyKyc id={id} readOnly={false} />);
  expect(await screen.findByText("QA1215-KYC.xlsx")).toBeInTheDocument();
  expect(screen.queryByText("excluded")).toBeNull();
  const submit = screen.getByRole("button", { name: "Add KYC document" });
  expect(submit).toBeDisabled();
  await user.selectOptions(screen.getByLabelText("Attached file"), "doc-a");
  await user.selectOptions(screen.getByLabelText("Document type"), "trade_licence");
  expect(submit).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Expiry date"), { target: { value: "2027-02-15" } });
  await user.click(submit);
}

it("links an existing file to this party with expiry and prevents a duplicate after refetch", async () => {
  await fill();
  expect(await screen.findByText(/2027-02-15/)).toBeInTheDocument();
  expect(post).toHaveBeenCalledTimes(1);
  expect(post).toHaveBeenCalledWith(expect.objectContaining({ path: { party_id: id }, body: { document_id: "doc-a", kind: "trade_licence", expires_on: "2027-02-15", title: file.original_filename } }));
  expect(screen.queryByRole("button", { name: "Add KYC document" })).toBeNull();
});

it("keeps the expiry visible read-only", async () => {
  saved = true;
  renderWithProviders(<PartyKyc id={id} readOnly />);
  expect(await screen.findByText(/2027-02-15/)).toBeInTheDocument();
  expect(screen.queryByRole("button")).toBeNull();
});

it("retains edits when the server rejects the link", async () => {
  post.mockImplementation(() => { throw mockError(409, "Conflict"); });
  await fill();
  expect(await screen.findByRole("alert")).toBeInTheDocument();
  expect(screen.getByLabelText("Expiry date")).toHaveValue("2027-02-15");
});
