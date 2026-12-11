import "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { bomFixtures } from "@/lib/api/products/bom";
import { mockProduct, mockProducts } from "@/lib/api/products";
import { pid } from "@/lib/api/products/fixtures";
import type { Bom, ProductDetail } from "@/lib/api/products";
import { BomTab } from "../tabs/bom-tab";

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json", ...headers } });

type Req = { url: string; method: string; body: unknown; headers: Headers };
let reqs: Req[] = [];
let all: Bom[] = [];
let slow = false;
let getError: false | 500 = false;
let putError: null | { status: number; details?: Record<string, unknown> } = null;
let deleteError: null | { status: number; details?: Record<string, unknown> } = null;
let release: (() => void) | null = null;

const product = () => mockProduct(pid(8))! as ProductDetail;
const active = (productId: string) => all.find((b) => b.product_id === productId && b.status === "active");

function stub() {
  reqs = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.url;
      const method = (init?.method ?? "GET").toUpperCase();
      reqs.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined, headers: new Headers(init?.headers) });
      const path = new URL(url).pathname;
      const m = /\/products\/([^/]+)\/bom(\/revisions)?$/.exec(path);
      if (m) {
        const [, id, rev] = m;
        if (rev) return json({ items: all.filter((b) => b.product_id === id).sort((a, b) => b.revision - a.revision) });
        if (method === "GET") {
          if (slow) await new Promise<void>((r) => (release = r));
          if (getError) return json({ title: "Server error", status: 500, detail: "boom" }, 500);
          const a = active(id);
          return a ? json(a, 200, { ETag: `W/"${a.revision}"` }) : json({ title: "Not found", status: 404, details: { code: "bom_not_found" } }, 404);
        }
        if (method === "PUT") {
          if (putError) return json({ title: "Problem", status: putError.status, detail: "x", details: putError.details ?? null }, putError.status);
          const body = JSON.parse(String(init!.body)) as { note?: string | null; lines: { component_product_id: string; quantity: string; unit: string; scrap_pct: string; note: string | null }[] };
          const prev = active(id);
          const next: Bom = {
            id: `b-${all.length + 1}`, product_id: id, revision: (prev?.revision ?? 0) + 1, status: "active", note: body.note ?? null, created_at: "2026-12-11T09:00:00Z", created_by: null, ended_at: null,
            lines: body.lines.map((l, i) => ({ id: `l-${i}`, line_no: i + 1, component_sku: mockProduct(l.component_product_id)?.sku ?? "?", component_name: mockProduct(l.component_product_id)?.name ?? "?", component_unit: l.unit, component_archived: false, ...l })),
          };
          all = all.map((b) => (b === prev ? { ...b, status: "superseded" as const } : b)).concat(next);
          return json(next, 200, { ETag: `W/"${next.revision}"` });
        }
        if (method === "DELETE") {
          if (deleteError) return json({ title: "Problem", status: deleteError.status, detail: "x", details: deleteError.details ?? null }, deleteError.status);
          const prev = active(id);
          all = all.map((b) => (b === prev ? { ...b, status: "retired" as const } : b));
          return new Response(null, { status: 204 });
        }
      }
      const one = /\/products\/([^/]+)$/.exec(path);
      if (one) return json(mockProduct(one[1]));
      if (path.endsWith("/products")) return json({ items: mockProducts().slice(0, 25), next_cursor: null });
      return json({ title: "Not found", status: 404, detail: "n/a" }, 404);
    }),
  );
}
const writes = () => reqs.filter((r) => r.method !== "GET");
const view = (readOnly = false, p: ProductDetail = product()) => render(<Providers><BomTab product={p} readOnly={readOnly} /></Providers>);

beforeEach(() => {
  all = bomFixtures();
  slow = false;
  getError = false;
  putError = null;
  deleteError = null;
  setApiMode("http");
  setCurrentDemo("demo_owner");
  stub();
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("Bill of materials tab (#226)", () => {
  it("ac1_lists_active_revision", async () => {
    view();
    const first = await screen.findByTestId("bom-row-1");
    expect(screen.getByText("Revision 2 · Terry towel, 2026 spec")).toBeTruthy();
    expect(first.textContent).toContain("TEX-CPW-58");
    expect(first.textContent).toContain("0.5");
    expect(first.textContent).toContain("5%");
    expect(first.textContent).toContain("0.525");
    expect(within(first).getByRole("link", { name: "TEX-CPW-58" }).getAttribute("href")).toBe(`/products/${pid(7)}`);
    expect(within(first).queryByText("Archived")).toBeNull();
    expect(within(screen.getByTestId("bom-row-2")).getByText("Archived")).toBeTruthy();
    expect(reqs[0]).toMatchObject({ method: "GET" });
    expect(reqs[0].url).toContain(`/products/${pid(8)}/bom`);
  });

  it("ac2_loading_empty_error_readonly", async () => {
    slow = true;
    const { unmount } = view();
    expect(await screen.findByTestId("bom-loading")).toBeTruthy();
    release?.();
    await screen.findByTestId("bom-row-1");
    unmount();
    slow = false;

    // 404 bom_not_found is the empty state, with the button for people who can write
    const noBom = mockProduct(pid(1))! as ProductDetail;
    const empty = view(false, noBom);
    expect(await screen.findByText("No bill of materials yet")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add components" })).toBeTruthy();
    empty.unmount();

    // read-only: no empty-state button
    const ro = view(true, noBom);
    await screen.findByText("No bill of materials yet");
    expect(screen.queryByRole("button", { name: "Add components" })).toBeNull();
    ro.unmount();

    // read-only with a BOM: no edit or retire
    const ro2 = view(true);
    await screen.findByTestId("bom-row-1");
    expect(screen.queryByRole("button", { name: "Edit components" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Retire bill of materials" })).toBeNull();
    ro2.unmount();

    // another error: Retry
    getError = 500;
    view();
    expect(await screen.findByRole("alert")).toBeTruthy();
    getError = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByTestId("bom-row-1");
  });

  it("ac3_put_whole_bom_with_if_match", async () => {
    view();
    await screen.findByTestId("bom-row-1");
    fireEvent.click(screen.getByRole("button", { name: "Edit components" }));
    const save = await screen.findByRole("button", { name: "Save as revision 3" });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    const qty = screen.getAllByRole("textbox", { name: /Quantity per 1 .*, line 1/ })[0];
    fireEvent.change(qty, { target: { value: "0.0025" } });
    expect((save as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(writes()).toHaveLength(1));
    const put = writes()[0];
    expect(put.method).toBe("PUT");
    expect(put.headers.get("If-Match")).toBe('W/"2"');
    const body = put.body as { note: string; lines: Record<string, unknown>[] };
    expect(body.note).toBe("Terry towel, 2026 spec");
    expect(body.lines).toHaveLength(2);
    expect(body.lines[0]).toMatchObject({ component_product_id: pid(7), quantity: "0.0025", unit: "MTR", scrap_pct: "5.00" });
    expect(await screen.findByText(/Revision 3/)).toBeTruthy();
    expect(await screen.findByText("Bill of materials saved as revision 3")).toBeTruthy();
  });

  it("ac3_first_save_has_no_if_match_and_blocks_a_bad_draft", async () => {
    view(false, mockProduct(pid(1))! as ProductDetail);
    fireEvent.click(await screen.findByRole("button", { name: "Add components" }));
    const save = await screen.findByRole("button", { name: "Save as revision 1" });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("combobox", { name: "Component" }));
    fireEvent.click(await screen.findByRole("option", { name: /Glacial acetic acid/ }));
    await screen.findByText("CHM-AA-GL");
    expect((save as HTMLButtonElement).disabled).toBe(true); // quantity missing
    fireEvent.change(screen.getAllByRole("textbox", { name: /Quantity per 1 .*, line 1/ })[0], { target: { value: "0.0025" } });
    await waitFor(() => expect((save as HTMLButtonElement).disabled).toBe(false)); // the unit came from the component
    fireEvent.change(screen.getAllByRole("textbox", { name: "Scrap %, line 1" })[0], { target: { value: "100" } });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getAllByRole("textbox", { name: "Scrap %, line 1" })[0], { target: { value: "" } });
    fireEvent.click(save);
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0].headers.get("If-Match")).toBeNull();
    expect((writes()[0].body as { lines: unknown[] }).lines[0]).toMatchObject({ component_product_id: pid(2), quantity: "0.0025", unit: "KGM", scrap_pct: "0" });
  });

  it("ac4_errors_on_lines", async () => {
    view();
    await screen.findByTestId("bom-row-1");
    fireEvent.click(screen.getByRole("button", { name: "Edit components" }));
    fireEvent.change((await screen.findAllByRole("textbox", { name: /Quantity per 1 .*, line 1/ }))[0], { target: { value: "0.6" } });

    putError = { status: 422, details: { code: "bom_cycle", line_no: 2, path: ["TEX-CPW-44", "TEX-TWL-500"] } };
    fireEvent.click(screen.getByRole("button", { name: "Save as revision 3" }));
    const line2 = await screen.findByTestId("bom-line-2");
    expect(await within(line2).findByText("This would make a loop: TEX-CPW-44 → TEX-TWL-500.")).toBeTruthy();
    expect(within(screen.getByTestId("bom-line-1")).queryByRole("alert")).toBeNull();
    expect(screen.queryByText(/saved as revision/)).toBeNull();
    // the draft is kept
    expect((screen.getAllByRole("textbox", { name: /Quantity per 1 .*, line 1/ })[0] as HTMLInputElement).value).toBe("0.6");

    putError = { status: 422, details: { code: "bom_unit_incompatible", line_no: 1, unit: "KGM", component_unit: "C62" } };
    fireEvent.click(screen.getByRole("button", { name: "Save as revision 3" }));
    expect(await within(await screen.findByTestId("bom-line-1")).findByText("kg doesn't convert to this component's unit (pcs).")).toBeTruthy();

    putError = { status: 422, details: { code: "bom_duplicate_component", line_no: 2 } };
    fireEvent.click(screen.getByRole("button", { name: "Save as revision 3" }));
    expect(await within(await screen.findByTestId("bom-line-2")).findByText("This component is already on the list.")).toBeTruthy();

    putError = { status: 422, details: { code: "bom_component_archived", line_no: 2 } };
    fireEvent.click(screen.getByRole("button", { name: "Save as revision 3" }));
    expect(await within(await screen.findByTestId("bom-line-2")).findByText(/This component is archived/)).toBeTruthy();

    putError = { status: 409, details: { code: "product_archived" } };
    fireEvent.click(screen.getByRole("button", { name: "Save as revision 3" }));
    expect(await screen.findByText(/This product is archived/)).toBeTruthy();

    putError = { status: 412 };
    fireEvent.click(screen.getByRole("button", { name: "Save as revision 3" }));
    expect(await screen.findByText("Someone else changed this bill of materials")).toBeTruthy();
    putError = null;
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    await screen.findByTestId("bom-row-1");
    expect(screen.queryByTestId("bom-editor")).toBeNull();
  });

  it("ac5_retire_with_if_match", async () => {
    view();
    await screen.findByTestId("bom-row-1");
    fireEvent.click(screen.getByRole("button", { name: "Retire bill of materials" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Retire bill of materials" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0].method).toBe("DELETE");
    expect(writes()[0].headers.get("If-Match")).toBe('W/"2"');
    expect(await screen.findByText("No bill of materials yet")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Revision history" }));
    const row = await screen.findByTestId("bom-revision-2");
    expect(within(row).getByText("Retired")).toBeTruthy();
  });

  it("ac6_revision_history", async () => {
    view();
    await screen.findByTestId("bom-row-1");
    fireEvent.click(screen.getByRole("button", { name: "Revision history" }));
    const history = await screen.findByTestId("bom-history");
    const rows = await within(history).findAllByTestId(/bom-revision-/);
    expect(rows.map((r) => r.getAttribute("data-testid"))).toEqual(["bom-revision-2", "bom-revision-1"]);
    expect(within(rows[0]).getByText("Active")).toBeTruthy();
    expect(within(rows[1]).getByText("Superseded")).toBeTruthy();
    expect(rows[0].textContent).toContain("2 lines");
    expect(rows[1].textContent).toContain("1 line");
    expect(reqs.some((r) => r.url.endsWith(`/products/${pid(8)}/bom/revisions`))).toBe(true);
    fireEvent.click(within(rows[1]).getByRole("button", { name: "View" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Revision 1")).toBeTruthy();
    expect(dialog.textContent).toContain("0.6");
    expect(within(dialog).queryByRole("button", { name: "Edit components" })).toBeNull();
  });

  it("ac4_server_line_no_counts_only_the_lines_sent (a blank row in the middle)", async () => {
    view(false, mockProduct(pid(1))! as ProductDetail);
    fireEvent.click(await screen.findByRole("button", { name: "Add components" }));
    await screen.findByTestId("bom-line-1");
    fireEvent.click(screen.getByRole("button", { name: "Add component" }));
    fireEvent.click(screen.getByRole("button", { name: "Add component" }));
    fireEvent.click(screen.getAllByRole("combobox", { name: "Component" })[0]);
    fireEvent.click(await screen.findByRole("option", { name: /Glacial acetic acid/ }));
    await screen.findByText("CHM-AA-GL");
    fireEvent.click(screen.getAllByRole("combobox", { name: "Component" })[1]); // row 3; row 2 stays blank
    fireEvent.click(await screen.findByRole("option", { name: /Reactive Red 195/ }));
    await screen.findByText("DYE-RR-195");
    fireEvent.change(screen.getAllByRole("textbox", { name: /Quantity per 1 .*, line 1/ })[0], { target: { value: "1" } });
    fireEvent.change(screen.getAllByRole("textbox", { name: /Quantity per 1 .*, line 3/ })[0], { target: { value: "2" } });
    const save = screen.getByRole("button", { name: "Save as revision 1" });
    await waitFor(() => expect((save as HTMLButtonElement).disabled).toBe(false));
    putError = { status: 422, details: { code: "bom_component_archived", line_no: 2 } };
    fireEvent.click(save);
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect((writes()[0].body as { lines: unknown[] }).lines).toHaveLength(2);
    expect(await within(screen.getByTestId("bom-line-3")).findByText(/This component is archived/)).toBeTruthy();
    expect(within(screen.getByTestId("bom-line-2")).queryByRole("alert")).toBeNull();
    expect(within(screen.getByTestId("bom-line-1")).queryByRole("alert")).toBeNull();
  });

  it("ac3_client_messages_show_on_the_line_and_save_says_why_it_is_off", async () => {
    view();
    await screen.findByTestId("bom-row-1");
    fireEvent.click(screen.getByRole("button", { name: "Edit components" }));
    const save = await screen.findByRole("button", { name: "Save as revision 3" });
    expect((await screen.findByTestId("bom-save-reason")).textContent).toBe("Change a component, quantity or scrap to save a new revision.");
    const line1 = screen.getByTestId("bom-line-1");
    fireEvent.change(within(line1).getByRole("textbox", { name: /Quantity per 1 .*, line 1/ }), { target: { value: "0" } });
    expect(within(line1).getByRole("alert").textContent).toBe("Enter a quantity above zero.");
    expect(screen.getByTestId("bom-save-reason").textContent).toBe("Line 1: Enter a quantity above zero.");
    expect((save as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(line1).getByRole("textbox", { name: /Quantity per 1 .*, line 1/ }), { target: { value: "0.5" } });
    fireEvent.change(within(line1).getByRole("textbox", { name: "Scrap %, line 1" }), { target: { value: "100" } });
    expect(within(line1).getByRole("alert").textContent).toBe("Scrap must be at least 0 and below 100.");
    fireEvent.change(within(line1).getByRole("textbox", { name: "Scrap %, line 1" }), { target: { value: "1.234" } });
    expect(within(line1).getByRole("alert").textContent).toBe("Use at most 2 decimals for scrap.");
    fireEvent.click(screen.getByRole("button", { name: "Remove line 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove line 1" }));
    expect(screen.getByTestId("bom-save-reason").textContent).toBe("Add at least one component.");
  });

  it("ac4_product_archived_has_the_bom_wording", async () => {
    view();
    await screen.findByTestId("bom-row-1");
    fireEvent.click(screen.getByRole("button", { name: "Edit components" }));
    fireEvent.change((await screen.findAllByRole("textbox", { name: /Quantity per 1 .*, line 1/ }))[0], { target: { value: "0.6" } });
    putError = { status: 409, details: { code: "product_archived" } };
    fireEvent.click(screen.getByRole("button", { name: "Save as revision 3" }));
    expect(await screen.findByText("This product is archived, so its bill of materials is read-only.")).toBeTruthy();
  });

  it("ac5_retire_412_shows_changed_by_someone_else_and_reload_recovers", async () => {
    view();
    await screen.findByTestId("bom-row-1");
    deleteError = { status: 412 };
    fireEvent.click(screen.getByRole("button", { name: "Retire bill of materials" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Retire bill of materials" }));
    expect(await screen.findByText("Someone else changed this bill of materials")).toBeTruthy();
    deleteError = null;
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(screen.queryByText("Someone else changed this bill of materials")).toBeNull());
    expect(screen.getByTestId("bom-row-1")).toBeTruthy();
  });

  it("ac5_retire_404_bom_not_found_reloads_into_the_empty_state", async () => {
    view();
    await screen.findByTestId("bom-row-1");
    deleteError = { status: 404, details: { code: "bom_not_found" } };
    all = all.filter((b) => b.product_id !== pid(8)); // retired elsewhere meanwhile
    fireEvent.click(screen.getByRole("button", { name: "Retire bill of materials" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Retire bill of materials" }));
    expect(await screen.findByText("No bill of materials yet")).toBeTruthy();
  });
});
