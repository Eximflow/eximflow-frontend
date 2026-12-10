import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { callOp } from "@/lib/api/core/ops";
import { ApiError } from "@/lib/api/core/errors";
import { etagFor } from "@/lib/api/core/etag";
import { setCurrentDemo } from "@/lib/auth/demo";
import { resetAllMoneyMocks } from "@/lib/api/payments/mock";
import { finalizeProblems, invoicesApi, resetTaxMock, setMockLutValidTo, type InvoiceDetail } from "@/lib/api/invoices";

async function draft(): Promise<InvoiceDetail> {
  const page = await invoicesApi.list({ status: ["draft"] });
  return invoicesApi.get(page.items[0].id);
}

beforeEach(() => {
  setApiMode("mock");
  resetAllMoneyMocks();
  resetTaxMock();
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
});

describe("invoice tax treatments (mock agrees with the contract shapes)", () => {
  it("AC1 lists the options with a default and disabled reasons", async () => {
    const inv = await draft();
    const t = await callOp("list_invoice_tax_treatments", { path: { invoice_id: inv.id } });
    expect(t.default_code).toBe("export_lut");
    expect(t.pack_states_treatments).toBe(true);
    expect(t.options.find((o) => o.code === "export_lut")?.applicable).toBe(true);
    expect(t.options.filter((o) => !o.applicable).every((o) => o.why_not)).toBe(true);
  });

  it("AC2 PATCH stores the picked treatment and refuses one that doesn't apply", async () => {
    const inv = await draft();
    const out = await callOp("update_invoice", { path: { invoice_id: inv.id }, body: { tax_treatment_code: "export_igst" }, ifMatch: etagFor(inv.version) });
    expect(out.tax_treatment_code).toBe("export_igst");
    await expect(callOp("update_invoice", { path: { invoice_id: inv.id }, body: { tax_treatment_code: "domestic_b2b" }, ifMatch: etagFor(out.version) })).rejects.toMatchObject({ code: "tax_treatment_unknown" });
  });

  it("AC3 finalising with an expired LUT lists the problems and issues nothing", async () => {
    setMockLutValidTo("2026-03-31");
    const inv = await draft();
    const err = await invoicesApi.finalize(inv.id, null, inv.version).then(
      () => null,
      (e) => e,
    );
    expect(err).toBeInstanceOf(ApiError);
    const problems = finalizeProblems(err);
    expect(problems?.map((p) => p.kind)).toEqual(["registration_expired"]);
    expect(problems?.[0]).toMatchObject({ registration: "LUT", valid_to: "2026-03-31" });
    expect((await invoicesApi.get(inv.id)).status).toBe("draft");
    expect(finalizeProblems(new Error("x"))).toBeNull();
  });

  it("finalises under a live LUT (the demo seller's LUT runs to the end of the financial year)", async () => {
    const inv = await draft();
    const done = await invoicesApi.finalize(inv.id, null, inv.version);
    expect(done.status).toBe("open");
  });

  it("AC4 saves a valid e-invoice reference and rejects an invalid one with the server's message", async () => {
    const inv = await draft();
    await expect(callOp("put_invoice_e_invoice", { path: { invoice_id: inv.id }, body: { scheme: "IRN", reference: "nope" }, ifMatch: etagFor(inv.version) })).rejects.toMatchObject({ code: "e_invoice_reference_invalid", message: expect.stringContaining("IRN") });
    const ok = await callOp("put_invoice_e_invoice", { path: { invoice_id: inv.id }, body: { scheme: "IRN", reference: "a".repeat(64), qr: null }, ifMatch: etagFor(inv.version) });
    expect(ok.e_invoice_reference).toBe("a".repeat(64));
    expect((await invoicesApi.get(inv.id)).e_invoice_scheme).toBe("IRN");
  });

  it("issues once the treatment needs no registration (the e-invoice reference never refuses an issue)", async () => {
    const inv = await draft();
    const a = await callOp("update_invoice", { path: { invoice_id: inv.id }, body: { tax_treatment_code: "export_igst" }, ifMatch: etagFor(inv.version) });
    const done = await invoicesApi.finalize(inv.id, null, a.version);
    expect(done.status).toBe("open");
    expect(done.tax_treatment?.code).toBe("export_igst");
  });
});
