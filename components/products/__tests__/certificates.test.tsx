import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { defineMockOp, setApiMode } from "@/lib/api/core";
import { mockError, mockResponse } from "@/lib/api/core/mock";
import type { ProductDetail } from "@/lib/api/products";
import { CertificatesTab } from "../tabs/certificates-tab";

const product = { id: "product-a" } as ProductDetail;
const file = { document_id: "doc-a", link_id: "link-a", subject_id: product.id, subject_type: "product", is_current: true, original_filename: "SDS.pdf", label: "Safety data sheet · expires 2027-01-04", linked_at: "2026-12-15T12:00:00Z" };
const record = { id: "cert-a", product_id: product.id, document_id: file.document_id, certificate_type: "sds", valid_to: "2027-01-05" };
let saved = false;
let attached = true;
const post = vi.fn();
const upload = vi.fn();
beforeEach(() => {
  setApiMode("mock");
  saved = false;
  attached = true;
  post.mockReset();
  upload.mockReset();
  defineMockOp("list_product_certificates", () => mockResponse({ items: saved ? [record] : [], next_cursor: null }) as never);
  defineMockOp("list_files", () => mockResponse({ items: attached ? [file, { ...file, subject_id: "other", link_id: "link-b", original_filename: "wrong.pdf" }] : [], next_cursor: null }) as never);
  defineMockOp("upload_file", () => { upload(); attached = true; return mockResponse(file) as never; });
  defineMockOp("create_product_certificate", (init) => { post(init); saved = true; return mockResponse(record) as never; });
});
afterEach(() => setApiMode(null));

it("registers a label-only file once without reuploading", async () => {
  renderWithProviders(<CertificatesTab product={product} readOnly={false} />);
  await userEvent.click(await screen.findByRole("button", { name: /Register certificate.*SDS.pdf/ }));
  await waitFor(() => expect(screen.queryByRole("button", { name: /Register certificate.*SDS.pdf/ })).toBeNull());
  expect(post).toHaveBeenCalledTimes(1);
  expect(post).toHaveBeenCalledWith(expect.objectContaining({ path: { product_id: product.id }, body: expect.objectContaining({ certificate_type: "sds", valid_to: "2027-01-04", document_id: file.document_id }) }));
  expect(upload).not.toHaveBeenCalled();
  expect(screen.queryByText(/wrong.pdf/)).toBeNull();
});

it("uses structured expiry in read-only mode and offers no registration", async () => {
  saved = true;
  renderWithProviders(<CertificatesTab product={product} readOnly />);
  expect(await screen.findByText(/5 Jan 2027|Jan 5, 2027/)).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});

it.each([false, true])("uploads once, then registers its document (failure %s)", async (fail) => {
  attached = false;
  if (fail) defineMockOp("create_product_certificate", () => { post(); throw mockError(422, "Bad certificate"); });
  renderWithProviders(<CertificatesTab product={product} readOnly={false} />);
  await userEvent.click(await screen.findByRole("button", { name: "Add certificate" }));
  fireEvent.change(document.querySelector('input[type=file]')!, { target: { files: [new File(["test"], "SDS.pdf", { type: "application/pdf" })] } });
  await userEvent.click(screen.getByRole("button", { name: "Upload certificate" }));
  await waitFor(() => expect(post).toHaveBeenCalledOnce());
  expect(upload).toHaveBeenCalledOnce();
  if (fail) expect(await screen.findByRole("button", { name: /Register certificate.*SDS.pdf/ })).toBeTruthy();
  else expect(post).toHaveBeenCalledWith(expect.objectContaining({ body: expect.objectContaining({ document_id: file.document_id, certificate_type: "sds", valid_to: null }) }));
});
