import "@/components/ui/__tests__/helpers";
import { cleanup, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { plId } from "@/lib/api/price-lists/fixtures";
import { mockPriceListsApi } from "@/lib/api/price-lists";
import { mockProductsApi } from "@/lib/api/products";
import { setCurrentDemo } from "@/lib/auth/demo";
import { LinesGrid } from "../lines-grid";

vi.mock("next/navigation", () => ({ usePathname: () => "/price-lists", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

const who = vi.hoisted(() => ({ perms: [] as string[], ready: true }));
vi.mock("../../shared", async (orig) => {
  const m = await orig<typeof import("../../shared")>();
  return { ...m, usePermSet: () => ({ perms: new Set<string>(who.perms), ready: who.ready }) };
});

afterEach(() => {
  cleanup();
  setApiMode(null);
  setCurrentDemo(null);
  vi.restoreAllMocks();
});

/** What the grid asked the product catalogue and the packings for. */
async function askedWhenOpenedBy(perms: string[]) {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  const detail = await mockPriceListsApi.get(plId(1));
  who.perms = perms;
  who.ready = true;
  const list = vi.spyOn(mockProductsApi, "list");
  const packings = vi.spyOn(mockProductsApi, "packings");
  renderWithProviders(<LinesGrid detail={detail} readOnly onDirtyChange={() => {}} />);
  await waitFor(() => expect(list).toHaveBeenCalled());
  await waitFor(() => expect(packings).toHaveBeenCalled());
  return { catalogue: list.mock.calls.map((c) => c[0]), packings: packings.mock.calls.map((c) => c[1]) };
}

describe("PRL-02 grid facts and archived products (FE #432)", () => {
  it("a viewer's grid never asks for archived products or packings (the backend answers 403)", async () => {
    const asked = await askedWhenOpenedBy(["master:read"]);
    expect(asked.catalogue.some((q) => q?.include_archived)).toBe(false);
    expect(asked.packings.some(Boolean)).toBe(false);
  });

  it("an admin's grid still includes archived products", async () => {
    const asked = await askedWhenOpenedBy(["master:read", "records:archived"]);
    expect(asked.catalogue.some((q) => q?.include_archived)).toBe(true);
    expect(asked.packings.every(Boolean)).toBe(true);
  });

  it("asks for nothing until /me has said who is looking (an admin is not asked twice)", async () => {
    setApiMode("mock");
    setCurrentDemo("demo_owner");
    const detail = await mockPriceListsApi.get(plId(1));
    who.perms = [];
    who.ready = false;
    const list = vi.spyOn(mockProductsApi, "list");
    const packings = vi.spyOn(mockProductsApi, "packings");
    renderWithProviders(<LinesGrid detail={detail} readOnly onDirtyChange={() => {}} />);
    await new Promise((r) => setTimeout(r, 50));
    expect(list).not.toHaveBeenCalled();
    expect(packings).not.toHaveBeenCalled();
  });
});

it("waits for packing choices before validating saved IDs or exposing them as labels", async () => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  who.ready = true;
  who.perms = ["master:read"];
  const detail = await mockPriceListsApi.get(plId(1));
  const packed = detail.lines.find((line) => line.packing_id)!;
  const original = mockProductsApi.packings.bind(mockProductsApi);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const load = vi.spyOn(mockProductsApi, "packings").mockImplementation(async (...args) => {
    await pending;
    return original(...args);
  });
  const view = renderWithProviders(<LinesGrid detail={detail} readOnly={false} />);
  await waitFor(() => expect(load).toHaveBeenCalled());
  expect(view.container).not.toHaveTextContent(packed.packing_id!);
  expect(view.container).not.toHaveTextContent("Choose one of the options");
  release();
  await waitFor(() => expect(view.container).toHaveTextContent("160 kg HDPE drum"));
  expect(view.container).not.toHaveTextContent("Choose one of the options");
});
