import "@/components/ui/__tests__/helpers";
import { fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { PackagePicker } from "@/components/ui";
import { apiErrorFrom, setApiMode } from "@/lib/api/core";
import { masterListsMock } from "@/lib/api/master-lists/mock";
import { masterListsTable } from "@/lib/api/master-lists/mock";
import { mockPackingsOf, mockProduct, mockProductsApi, resetProductsMock, type PackingRead, type ProductDetail } from "@/lib/api/products";
import { pid } from "@/lib/api/products/fixtures";
import { resetSetupMocks, setMockActor } from "@/lib/api/setup/mock-kit";
import { setCurrentDemo } from "@/lib/auth/demo";
import { PackingDialog } from "../packing-dialog";
import { useUnitReference } from "../packing-context";

const wrap = ({ children }: { children: ReactNode }) => <Providers>{children}</Providers>;
let product: ProductDetail;

beforeEach(async () => {
  resetSetupMocks();
  resetProductsMock();
  setMockActor(null);
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  product = (await mockProduct(pid(1)))!;
  await masterListsMock.create("package_types", { code: "CRT-L", name: "Large crate", length_cm: "120", width_cm: "80", height_cm: "100", tare_kg: "12.5" });
});
afterEach(() => {
  vi.restoreAllMocks();
  setApiMode(null);
  setCurrentDemo(null);
});

async function fillNew() {
  const dlg = await screen.findByRole("dialog");
  await userEvent.type(screen.getByRole("textbox", { name: /^Name/ }), "Crate of 25");
  await userEvent.type(screen.getByRole("combobox", { name: /^Package/ }), "CRT");
  await userEvent.click(await screen.findByRole("option", { name: /Large crate/ }));
  fireEvent.change(screen.getByRole("textbox", { name: /Quantity per package/ }), { target: { value: "25" } });
  fireEvent.change(screen.getByRole("textbox", { name: /^Net/ }), { target: { value: "25" } });
  return dlg;
}
const save = () => userEvent.click(screen.getByRole("button", { name: "Add packing" }));

describe("packing with a custom package type", () => {
  it("ac2_fill_hint_and_no_fields_sent", async () => {
    const create = vi.spyOn(mockProductsApi, "createPacking");
    render(<PackingDialog product={product} units={undefined} packing={null} isFirst={false} onClose={() => {}} />, { wrapper: wrap });
    await fillNew();
    expect(await screen.findByText("Filled from Large crate when you save: tare 12.5 kg, 120 × 80 × 100 cm")).toBeInTheDocument();
    await save();
    await waitFor(() => expect(create).toHaveBeenCalled());
    const body = create.mock.calls[0][1] as Record<string, unknown>;
    for (const k of ["tare_weight", "gross_weight", "length", "width", "height", "dimension_unit"]) expect(body).not.toHaveProperty(k);
    expect(body).toMatchObject({ package_type: "CRT-L", net_weight: "25" });
    // the saved row shows what the backend returned
    await waitFor(() => expect(mockPackingsOf(product.id).find((p) => p.name === "Crate of 25")).toBeTruthy());
    expect(mockPackingsOf(product.id).find((p) => p.name === "Crate of 25")).toMatchObject({ package_type: "CRT-L", package_type_name: "Large crate", tare_weight: "12.5", gross_weight: "37.5", length: "120", width: "80", height: "100", dimension_unit: "CMT" });
  });

  it("ac2_typed_values_win", async () => {
    const create = vi.spyOn(mockProductsApi, "createPacking");
    render(<PackingDialog product={product} units={undefined} packing={null} isFirst={false} onClose={() => {}} />, { wrapper: wrap });
    await fillNew();
    fireEvent.change(screen.getByRole("textbox", { name: /^Tare/ }), { target: { value: "3" } });
    fireEvent.change(screen.getByRole("textbox", { name: /^Length/ }), { target: { value: "50" } });
    fireEvent.change(screen.getByRole("textbox", { name: /^Width/ }), { target: { value: "40" } });
    fireEvent.change(screen.getByRole("textbox", { name: /^Height/ }), { target: { value: "30" } });
    expect(screen.queryByText(/Filled from Large crate/)).toBeNull();
    await save();
    await waitFor(() => expect(create).toHaveBeenCalled());
    expect(create.mock.calls[0][1]).toMatchObject({ tare_weight: "3", length: "50", width: "40", height: "30", dimension_unit: "CMT" });
    await waitFor(() => expect(mockPackingsOf(product.id).find((p) => p.name === "Crate of 25")).toMatchObject({ tare_weight: "3", length: "50" }));
  });

  it("the mock fills only keys that were not sent: an explicit null counts as given, like the backend", async () => {
    const base = { name: "Crate", package_type: "CRT-L", quantity_per_package: "25", net_weight: "25", weight_unit: "KGM", is_default: false };
    const omitted = await mockProductsApi.createPacking(product.id, base as never);
    expect(omitted).toMatchObject({ tare_weight: "12.5", length: "120" });
    const nulls = await mockProductsApi.createPacking(product.id, { ...base, name: "Crate 2", tare_weight: null, gross_weight: null, length: null, width: null, height: null, dimension_unit: null } as never);
    expect(nulls.tare_weight).toBeNull();
    expect(nulls.length).toBeNull();
  });

  it("does not fill or hint on edit", async () => {
    const existing = { ...mockPackingsOf(product.id)[0], package_type: "CRT-L" } as PackingRead;
    render(<PackingDialog product={product} units={undefined} packing={existing} isFirst={false} onClose={() => {}} />, { wrapper: wrap });
    await screen.findByRole("dialog");
    expect(screen.queryByText(/Filled from Large crate/)).toBeNull();
  });

  it("ac1_archived_code_stays_valid_on_the_record", async () => {
    const live = masterListsTable.all().find((e) => e.code === "CRT-L")!;
    masterListsTable.insert({ ...live, id: "old-x", code: "OLD-X", name: "Old crate", archived_at: "2026-01-01T00:00:00Z" });
    // the packing checks accept a stored archived code, and refuse it when the packing does not hold it
    const withStored = renderHook(() => useUnitReference(["OLD-X"]), { wrapper: wrap });
    const without = renderHook(() => useUnitReference([]), { wrapper: wrap });
    await waitFor(() => expect(withStored.result.current.packageTypes.has("CRT-L")).toBe(true));
    expect(withStored.result.current.packageTypes.has("OLD-X")).toBe(true);
    expect(without.result.current.packageTypes.has("OLD-X")).toBe(false);
    expect(withStored.result.current.packageName("OLD-X")).toBe("Old crate");
    // the picker shows it with its note on the record that holds it, and offers it nowhere else
    const held = render(<PackagePicker label="Package" value="OLD-X" onChange={() => {}} />, { wrapper: wrap });
    const input = await screen.findByRole("combobox", { name: "Package" });
    await waitFor(() => expect((input as HTMLInputElement).value).toBe("Old crate"));
    await userEvent.click(input);
    expect(await screen.findByText("Archived package type")).toBeInTheDocument();
    held.unmount();
    render(<PackagePicker label="Package" value="" onChange={() => {}} />, { wrapper: wrap });
    await userEvent.click(await screen.findByRole("combobox", { name: "Package" }));
    expect(await screen.findByText("Large crate")).toBeInTheDocument();
    expect(screen.queryByText("Old crate")).toBeNull();
    expect(screen.getByText("Your package types")).toBeInTheDocument();
    expect(screen.getByText("Standard")).toBeInTheDocument();
  });

  it("ac1_standard_only_when_lists_forbidden", async () => {
    // Positive control: with access, the same picker lists the workspace's own type.
    const open = render(<PackagePicker label="Package" value="" onChange={() => {}} />, { wrapper: wrap });
    await userEvent.click(await screen.findByRole("combobox", { name: "Package" }));
    expect(await screen.findByText("Large crate")).toBeInTheDocument();
    open.unmount();
    // Without access (the call answers 403) it falls back to the standard list and does not fail.
    vi.spyOn(masterListsMock, "list").mockRejectedValue(apiErrorFrom({ title: "Forbidden", status: 403, detail: "Your role doesn't allow this." }));
    render(<PackagePicker label="Package" value="" onChange={() => {}} />, { wrapper: wrap });
    await userEvent.click(await screen.findByRole("combobox", { name: "Package" }));
    expect((await screen.findAllByRole("option")).length).toBeGreaterThan(10);
    expect(screen.queryByText("Large crate")).toBeNull();
    expect(screen.queryByText("Your package types")).toBeNull();
  });
});
