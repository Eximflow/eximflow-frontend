import "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { pid, specRevisionFixtures, supplierFixtures } from "@/lib/api/products/fixtures";
import type { ProductDetail, ProductSupplier, SpecRevision } from "@/lib/api/products";
import { SpecsTab } from "../tabs/specs-tab";
import { SuppliersTab } from "../tabs/suppliers-tab";

const perms = vi.hoisted(() => ({ value: ["master:read", "master:write", "finance:read", "trade:write", "records:archived"] as string[] }));
vi.mock("../shared", async (orig) => ({ ...(await orig<typeof import("../shared")>()), usePermSet: () => ({ perms: new Set(perms.value), ready: true }) }));

const product = { id: pid(1), unit: "KGM", grade: "Standard" } as unknown as ProductDetail;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json" } });

type Req = { url: string; method: string; body: unknown; headers: Headers };
let reqs: Req[] = [];
let specs: SpecRevision[] = [];
let suppliers: ProductSupplier[] = [];
let listError: false | 403 | 500 = false;

function stub() {
  reqs = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.url;
      const method = (init?.method ?? "GET").toUpperCase();
      reqs.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined, headers: new Headers(init?.headers) });
      const path = new URL(url).pathname;
      if (/\/products\/[^/]+\/specs$/.test(path) || /\/products\/[^/]+\/suppliers$/.test(path)) {
        if (method === "GET") {
          if (listError === 403) return json({ title: "Forbidden", status: 403, detail: "no", code: "costs_hidden" }, 403);
          if (listError) return json({ title: "Server error", status: 500, detail: "boom" }, 500);
          const archived = new URL(url).searchParams.get("include_archived") === "true";
          const all = path.endsWith("/specs") ? specs : suppliers;
          return json({ items: all.filter((x) => archived || !x.archived_at), next_cursor: null });
        }
        if (path.endsWith("/specs")) return json({ ...specs[0], id: "new-draft", revision: 4, status: "draft", status_label: "Draft", parameters: [] }, 201);
        return json({ ...suppliers[0], id: "new-link" }, 201);
      }
      if (method === "DELETE") return new Response(null, { status: 204 });
      if (method === "PATCH") return json({ ...(specs.find((s) => path.endsWith(s.id)) ?? suppliers.find((s) => path.endsWith(s.id))), version: 99 });
      return json({ title: "Not found", status: 404, detail: "n/a" }, 404);
    }),
  );
}
const writes = () => reqs.filter((r) => r.method !== "GET");

beforeEach(() => {
  perms.value = ["master:read", "master:write", "finance:read", "trade:write", "records:archived"];
  specs = specRevisionFixtures().filter((s) => s.product_id === pid(1));
  suppliers = supplierFixtures().filter((s) => s.product_id === pid(1));
  listError = false;
  setApiMode("http");
  setCurrentDemo("demo_owner");
  stub();
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("Specifications tab on the real API (#16)", () => {
  it("ac1_lists_revisions_per_grade_with_status_and_dates", async () => {
    render(<Providers><SpecsTab product={product} readOnly={false} /></Providers>);
    const active = await screen.findByTestId(`spec-${specs.find((s) => s.status === "active")!.id}`);
    expect(within(active).getByText("Revision 2")).toBeTruthy();
    expect(within(active).getByText("Active")).toBeTruthy();
    expect(active.textContent).toMatch(/In force from/);
    expect(screen.getByText("Superseded")).toBeTruthy();
    expect(screen.getByText("Draft")).toBeTruthy();
    expect(screen.getByRole("group", { name: "Grade Standard" })).toBeTruthy();
    expect(reqs[0].url).toContain("/products/" + pid(1) + "/specs");
  });

  it("ac1_archived_revisions_only_with_show_archived", async () => {
    const archived = { ...specs[0], id: "arch-1", revision: 9, status: "draft" as const, status_label: "Draft", archived_at: "2026-12-01T00:00:00Z" };
    specs = [...specs, archived];
    render(<Providers><SpecsTab product={product} readOnly={false} /></Providers>);
    await screen.findByText("Revision 2");
    expect(screen.queryByText("Revision 9")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "Show archived" }));
    expect(await screen.findByText("Revision 9")).toBeTruthy();
    expect(reqs.some((r) => r.url.includes("include_archived=true"))).toBe(true);
  });

  it("show_archived_needs_records_archived", async () => {
    perms.value = ["master:read", "master:write"];
    render(<Providers><SpecsTab product={product} readOnly={false} /></Providers>);
    await screen.findByText("Revision 2");
    expect(screen.queryByRole("checkbox", { name: "Show archived" })).toBeNull();
  });

  it("ac2_active_is_read_only_and_new_revision_creates_a_draft_based_on_it", async () => {
    render(<Providers><SpecsTab product={product} readOnly={false} /></Providers>);
    const activeId = specs.find((s) => s.status === "active")!.id;
    const row = await screen.findByTestId(`spec-${activeId}`);
    expect(within(row).queryByText("Edit parameters")).toBeNull();
    expect(row.textContent).toMatch(/read-only/);
    fireEvent.click(within(row).getByRole("button", { name: "New revision" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toMatchObject({ method: "POST", body: { based_on_spec_id: activeId } });
    expect(writes()[0].headers.get("Idempotency-Key")).toBeTruthy();
  });

  it("ac2_editing_a_draft_sends_the_parameters_with_if_match", async () => {
    render(<Providers><SpecsTab product={product} readOnly={false} /></Providers>);
    const draft = specs.find((s) => s.status === "draft")!;
    const row = await screen.findByTestId(`spec-${draft.id}`);
    fireEvent.click(within(row).getByRole("button", { name: "Edit parameters" }));
    const dialog = await screen.findByRole("dialog");
    const names = within(dialog).getAllByLabelText(/^Parameter/);
    fireEvent.change(names[0], { target: { value: "Purity (GC) revised" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    const w = writes()[0];
    expect(w.method).toBe("PATCH");
    expect(w.url).toContain(`/specs/${draft.id}`);
    expect(w.headers.get("If-Match")).toBe(`W/"${draft.version}"`);
    const body = w.body as { parameters: { name: string }[] };
    expect(body.parameters).toHaveLength(draft.parameters.length);
    expect(body.parameters.map((p) => p.name)).toContain("Purity (GC) revised");
  });

  it("ac2_creating_a_specification_posts_a_draft", async () => {
    render(<Providers><SpecsTab product={product} readOnly={false} /></Providers>);
    await screen.findByText("Revision 2");
    fireEvent.click(screen.getByRole("button", { name: "New specification" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/Grade/), { target: { value: "Pharma" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create draft" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toMatchObject({ method: "POST", body: { grade: "Pharma" } });
  });

  it("states_loading_error_empty_and_read_only", async () => {
    specs = [];
    const { unmount } = render(<Providers><SpecsTab product={product} readOnly /></Providers>);
    expect(await screen.findByText("No specification yet")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "New specification" })).toBeNull();
    unmount();
    listError = 500;
    render(<Providers><SpecsTab product={product} readOnly={false} /></Providers>);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });
});

describe("Approved suppliers tab on the real API (#16)", () => {
  it("ac3_shows_approval_code_moq_last_price_and_the_po_link", async () => {
    render(<Providers><SuppliersTab product={product} readOnly={false} /></Providers>);
    const row = await screen.findByTestId(`supplier-${suppliers[0].id}`);
    expect(within(row).getByText("Narmada Solvents Pvt Ltd")).toBeTruthy();
    expect(within(row).getAllByText("Approved").length).toBeGreaterThan(0);
    expect(within(row).getByText("Preferred")).toBeTruthy();
    expect(row.textContent).toContain("NS-IPA-99 · IPA 99.9% drum grade");
    expect(row.textContent).toMatch(/MOQ 3200 .*/);
    expect(row.textContent).toContain("92.50");
    expect(row.textContent).toContain("INR");
    const po = within(row).getByRole("link", { name: "PO-26-0042" });
    expect(po.getAttribute("href")).toBe(`/purchasing/orders/${suppliers[0].last_purchase_order_id}`);
    expect(screen.getByText("Pending approval")).toBeTruthy();
  });

  it("ac3_costs_hidden_shows_hidden_for_your_role", async () => {
    suppliers = suppliers.map((s) => ({ ...s, costs_visible: false, last_price: null, last_price_currency: null, last_price_unit: null, last_purchase_order_ref: null, last_purchase_order_id: null }));
    render(<Providers><SuppliersTab product={product} readOnly={false} /></Providers>);
    const row = await screen.findByTestId(`supplier-${suppliers[0].id}`);
    expect(within(row).getByText("Hidden for your role")).toBeTruthy();
  });

  it("ac5_hidden_supplier_master_data_renders_hidden_not_a_crash", async () => {
    suppliers = [{ ...suppliers[0], supplier_id: null as unknown as string, supplier_name: null as unknown as string }];
    render(<Providers><SuppliersTab product={product} readOnly={false} /></Providers>);
    const row = await screen.findByTestId(`supplier-${suppliers[0].id}`);
    expect(within(row).getAllByText("Hidden for your role").length).toBeGreaterThan(0);
    expect(within(row).getByRole("button", { name: "Edit a supplier" })).toBeTruthy();
    expect(within(row).queryByRole("link", { name: /Narmada/ })).toBeNull();
  });

  it("ac4_edit_sends_if_match_and_archive_deletes_with_if_match", async () => {
    render(<Providers><SuppliersTab product={product} readOnly={false} /></Providers>);
    const link = suppliers[0];
    const row = await screen.findByTestId(`supplier-${link.id}`);
    fireEvent.click(within(row).getByRole("button", { name: "Edit Narmada Solvents Pvt Ltd" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/Supplier's product code/), { target: { value: "NS-NEW" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save supplier" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toMatchObject({ method: "PATCH", body: { supplier_product_code: "NS-NEW", approval_status: "approved" } });
    expect(writes()[0]?.body).not.toHaveProperty("preferred");
    expect(writes()[0].headers.get("If-Match")).toBe(`W/"${link.version}"`);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    fireEvent.click(within(row).getByRole("button", { name: "Remove Narmada Solvents Pvt Ltd" }));
    const confirm = await screen.findByRole("dialog");
    fireEvent.click(within(confirm).getByRole("button", { name: "Remove supplier" }));
    await waitFor(() => expect(writes().some((w) => w.method === "DELETE")).toBe(true));
    const del = writes().find((w) => w.method === "DELETE")!;
    expect(del.url).toContain(`/suppliers/${link.id}`);
    expect(del.headers.get("If-Match")).toBe(`W/"${link.version}"`);
  });

  it("states_empty_error_and_read_only", async () => {
    suppliers = [];
    const { unmount } = render(<Providers><SuppliersTab product={product} readOnly /></Providers>);
    expect(await screen.findByText("No approved suppliers")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add supplier" })).toBeNull();
    unmount();
    listError = 500;
    render(<Providers><SuppliersTab product={product} readOnly={false} /></Providers>);
    expect(await screen.findByRole("alert")).toBeTruthy();
  });

  it("a 403 on the list shows the no-access state, not Try again", async () => {
    listError = 403;
    render(<Providers><SuppliersTab product={product} readOnly={false} /></Providers>);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("add without a price sends no price keys", async () => {
    suppliers = [];
    render(<Providers><SuppliersTab product={product} readOnly={false} /></Providers>);
    fireEvent.click((await screen.findAllByRole("button", { name: "Add supplier" }))[0]);
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Add supplier" }));
    expect(await within(dialog).findByText("Choose the supplier")).toBeTruthy();
    expect(writes()).toHaveLength(0);
  });
});
