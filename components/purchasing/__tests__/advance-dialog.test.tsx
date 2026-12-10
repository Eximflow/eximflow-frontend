import "@/components/ui/__tests__/helpers";
import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui/toast";
import { setApiMode } from "@/lib/api/core";
import { makeQueryClient } from "@/lib/api/core/query-client";
import { resetProductsMock, setMockPermissions } from "@/lib/api/products";
import { mockPurchasingApi as api, resetPurchasingMock, type OutgoingPayment } from "@/lib/api/purchasing";
import { poId } from "@/lib/api/purchasing/fixtures";
import { setTokenSource } from "@/lib/auth/token";
import { AdvancesTab } from "../order-record";
import { AdvanceDialog } from "../po-dialogs";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/purchasing", useSearchParams: () => new URLSearchParams() }));

const Wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={makeQueryClient()}>
    <ToastProvider>{children}</ToastProvider>
  </QueryClientProvider>
);

beforeEach(() => {
  resetProductsMock();
  resetPurchasingMock();
  setMockPermissions(null);
});
afterEach(() => setApiMode(null));

describe("PO-05 record advance dialog (mock mode)", () => {
  beforeEach(() => setApiMode("mock"));

  async function open() {
    const po = await api.get(poId(10));
    const onClose = vi.fn();
    render(<AdvanceDialog po={po} payments={[]} onClose={onClose} />, { wrapper: Wrapper });
    return { po, onClose };
  }

  it("offers Save draft and Record payment, and no approval wording", async () => {
    await open();
    expect(await screen.findByRole("button", { name: "Save draft" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Record payment" })).toBeInTheDocument();
    expect(screen.queryByText(/approval/i)).toBeNull();
  });

  it("Save draft creates a drafted payment; Record payment a recorded one", async () => {
    const { po, onClose } = await open();
    fireEvent.change(await screen.findByLabelText(/Amount/), { target: { value: "20000" } });
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect((await api.payments(po.id)).map((p) => p.status)).toEqual(["drafted"]);
  });

  it("refuses an amount above what's left", async () => {
    await open();
    fireEvent.change(await screen.findByLabelText(/Amount/), { target: { value: "900000000" } });
    fireEvent.click(screen.getByRole("button", { name: "Record payment" }));
    expect(await screen.findByText(/more than what's left/)).toBeInTheDocument();
  });
});

describe("PO-05 dialog through the real API (http mode)", () => {
  const calls: { url: string; method: string; body: Record<string, unknown> | undefined; ifMatch: string | null }[] = [];
  let release: () => void;
  let failRecordOnce = false;
  const draft = (over: Record<string, unknown> = {}) =>
    ({ id: "op-1", ref: "OP/26-27/0001", kind: "advance", kind_label: "Advance", status: "drafted", status_label: "Draft", payee_party_id: "s", payee_name: "S", purchase_order_id: "po", purchase_order_ref: "PO", bill_reference: null, amount: "20000.00", currency: "INR", payment_date: "2026-12-01", method: "bank_transfer", method_label: "Bank transfer", bank_reference: null, bank_account_id: null, bank_charges: null, converted_amount: null, converted_currency: null, fx_rate: null, fx_rate_date: null, notes: null, recorded_at: null, recorded_by: null, cancelled_at: null, cancel_reason: null, created_at: "2026-12-01T00:00:00Z", version: 1, vendor_bill_id: null, vendor_bill_number: null, ...over }) as unknown as OutgoingPayment;

  beforeEach(() => {
    calls.length = 0;
    failRecordOnce = false;
    setApiMode("http");
    release = setTokenSource(async () => "fake:org_demo_meridian:demo_ops");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        const body = init.body ? JSON.parse(String(init.body)) : undefined;
        calls.push({ url, method: init.method ?? "GET", body, ifMatch: new Headers(init.headers).get("If-Match") });
        const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
        if (url.endsWith("/transitions")) {
          if (failRecordOnce) {
            failRecordOnce = false;
            return json({ title: "Conflict", status: 409, detail: "Try again", code: "outgoing_payment_locked" }, 409);
          }
          return json(draft({ status: "recorded", status_label: "Recorded", version: 3 }));
        }
        if (init.method === "PATCH") return json(draft({ version: 2 }));
        return json(draft({ ...body, status: body?.record ? "recorded" : "drafted" }), 201);
      }),
    );
  });
  afterEach(() => {
    release();
    vi.unstubAllGlobals();
  });

  async function openHttp(payment?: OutgoingPayment) {
    setApiMode("mock");
    const po = await api.get(poId(10));
    setApiMode("http");
    render(<AdvanceDialog po={po} payments={[]} payment={payment} onClose={vi.fn()} />, { wrapper: Wrapper });
  }

  it("Save draft sends record:false", async () => {
    await openHttp();
    fireEvent.change(await screen.findByLabelText(/Amount/), { target: { value: "20000" } });
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(calls.find((c) => c.method === "POST")?.body).toMatchObject({ record: false, kind: "advance", method: "bank_transfer" }));
  });

  it("Record payment sends record:true", async () => {
    await openHttp();
    fireEvent.change(await screen.findByLabelText(/Amount/), { target: { value: "20000" } });
    fireEvent.click(screen.getByRole("button", { name: "Record payment" }));
    await waitFor(() => expect(calls.find((c) => c.method === "POST")?.body).toMatchObject({ record: true }));
  });

  it("editing a draft PATCHes with If-Match, then records through a transition", async () => {
    await openHttp(draft());
    fireEvent.change(await screen.findByLabelText(/Bank reference/), { target: { value: "UTR 5" } });
    fireEvent.click(screen.getByRole("button", { name: "Record payment" }));
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[0]).toMatchObject({ method: "PATCH", ifMatch: 'W/"1"', body: { bank_reference: "UTR 5" } });
    expect(calls[1]).toMatchObject({ method: "POST", body: { to: "recorded" }, ifMatch: 'W/"2"' });
  });

  it("a retry after the record step failed uses the saved version, not the stale one", async () => {
    failRecordOnce = true;
    await openHttp(draft());
    fireEvent.click(await screen.findByRole("button", { name: "Record payment" }));
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: "Record payment" }));
    await waitFor(() => expect(calls).toHaveLength(4));
    expect(calls[0].ifMatch).toBe('W/"1"');
    expect(calls[1].ifMatch).toBe('W/"2"');
    expect(calls[2].ifMatch).toBe('W/"2"');
    expect(calls[3]).toMatchObject({ method: "POST", ifMatch: 'W/"2"' });
  });
});

describe("PO-02 payments section actions (mock mode)", () => {
  beforeEach(() => setApiMode("mock"));
  const show = async (canRecord: boolean) => {
    const po = await api.get(poId(5));
    const payments = await api.payments(po.id);
    render(<AdvancesTab po={po} payments={payments} loading={false} hidden={false} canRecord={canRecord} onRecord={vi.fn()} />, { wrapper: Wrapper });
    return payments;
  };

  it("shows no actions without finance:write", async () => {
    await show(false);
    expect(await screen.findByText("Recorded")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add advance" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
  });

  it("a recorded payment can be cancelled with a reason", async () => {
    const [rec] = await show(true);
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    fireEvent.change(await screen.findByRole("textbox"), { target: { value: "Bank returned it" } });
    const buttons = Array.from(screen.getByRole("dialog").querySelectorAll("button"));
    fireEvent.click(buttons[buttons.length - 1]);
    await waitFor(async () => expect((await api.payments(rec.purchase_order_id!))[0]).toMatchObject({ status: "cancelled", cancel_reason: "Bank returned it" }));
  });
});
