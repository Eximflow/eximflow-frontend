import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { setApiMode } from "@/lib/api/core/config";
import { ApiError } from "@/lib/api/core/errors";
import { createAiDraft } from "@/lib/api/ai-drafts";
import { validateContainerNumber } from "@/lib/api/containers/iso6346";
import { imoCheck } from "@/lib/api/bookings/logic";
import { validateAwbNumber } from "@/lib/api/transport-documents";
import { SHIPMENT_IDS } from "@/lib/api/shipment-ops/fixtures";
import { resetShipmentOps } from "@/lib/api/shipment-ops/state";
import { mockPartyDirectory, partyFromFacts, portZone, useShipmentFacts } from "@/lib/api/shipment-ops/facts";
import { containersRead, generatedDocumentRead, opsOf } from "@/lib/api/shipment-ops/state";

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  resetShipmentOps();
  setApiMode("mock");
});
afterEach(() => setApiMode(null));

describe("shipment facts", () => {
  it("resolves a ref to the shipment with ports in their zones", async () => {
    const { result } = renderHook(() => useShipmentFacts("EXP-0418"), { wrapper });
    await waitFor(() => expect(result.current.data).toBeTruthy());
    const f = result.current.data!;
    expect(f.id).toBe(SHIPMENT_IDS.s0418);
    expect(f.pol.timezone).toBe("Asia/Kolkata");
    expect(f.pod.timezone).toBe("Europe/Berlin");
    expect(f.lines.length).toBeGreaterThan(0);
  });

  it("answers 404 for an unknown shipment", async () => {
    const { result } = renderHook(() => useShipmentFacts("EXP-9999"), { wrapper });
    await waitFor(() => expect(result.current.error).toBeTruthy());
    expect(result.current.error).toBeInstanceOf(ApiError);
    expect((result.current.error as ApiError).status).toBe(404);
  });

  it("knows single-zone countries and falls back to the viewer's zone", () => {
    expect(portZone("DE")).toBe("Europe/Berlin");
    expect(portZone("KE")).toBe("Africa/Nairobi");
    expect(portZone("US")).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
  });

  it("lists carriers and forwarders for the mock pickers and names parties by id", () => {
    const carriers = mockPartyDirectory("carrier");
    expect(carriers.map((p) => p.name)).toContain("Hapag-Lloyd AG");
    expect(mockPartyDirectory("forwarder").every((p) => !carriers.includes(p))).toBe(true);
    expect(partyFromFacts(null, carriers[0].id)?.name).toBe(carriers[0].name);
    expect(partyFromFacts(null, null)).toBeNull();
  });
});

describe("AI drafts (mock)", () => {
  it("reads a booking confirmation into the booking form", async () => {
    const d = await createAiDraft("booking_confirmation", { subject: { type: "shipment", id: SHIPMENT_IDS.s0433 } });
    const paths = d.fields.map((f) => f.path);
    expect(paths).toEqual(expect.arrayContaining(["booking_number", "vessel_name", "voyage_no", "etd", "eta", "si_cutoff", "vgm_cutoff"]));
    const imo = d.fields.find((f) => f.path === "vessel_imo")!;
    expect(imoCheck(imo.value).ok).toBe(true);
    expect(d.fields.every((f) => f.evidence.length > 0 && f.confidence > 0.8)).toBe(true);
  });

  it("reads a release order with a valid ISO 6346 number", async () => {
    const d = await createAiDraft("container_release", { subject: { type: "shipment", id: SHIPMENT_IDS.s0418 }, current: {} });
    const n = d.fields.find((f) => f.path === "container_number")!;
    expect(validateContainerNumber(n.value).ok).toBe(true);
  });

  it("reads a weighbridge ticket heavier than tare and contents", async () => {
    const c = containersRead(opsOf(SHIPMENT_IDS.s0418))[1];
    const d = await createAiDraft("weighbridge_ticket", { subject: { type: "shipment", id: SHIPMENT_IDS.s0418 }, current: { container_id: c.id } });
    const vgm = Number(d.fields.find((f) => f.path === "verified_gross_mass")!.value);
    expect(vgm).toBeGreaterThan(Number(c.tare_weight));
  });

  it("reads a BL draft: number, to-order form and originals from the LC", async () => {
    const d = await createAiDraft("bl_draft", { subject: { type: "shipment", id: SHIPMENT_IDS.s0415 } });
    const byPath = Object.fromEntries(d.fields.map((f) => [f.path, f.value]));
    expect(byPath.document_type_code).toBe("BL");
    expect(byPath.bl_form).toBe("order");
    expect(byPath.originals_count).toBe("3");
    expect(byPath.number).toBe("MEDUNH948120");
    expect(d.fields.every((f) => f.evidence.length > 0)).toBe(true);
  });

  it("reads an AWB draft with a valid mod-7 number for an air shipment", async () => {
    const d = await createAiDraft("bl_draft", { subject: { type: "shipment", id: SHIPMENT_IDS.s0431 } });
    const n = d.fields.find((f) => f.path === "number")!.value;
    expect(d.fields.find((f) => f.path === "document_type_code")!.value).toBe("AWB");
    expect(validateAwbNumber(n).ok).toBe(true);
    expect(d.fields.some((f) => f.path === "bl_form")).toBe(false);
  });

  it("proposes packing ranges from the product packings", async () => {
    const d = await createAiDraft("packing_list", { subject: { type: "shipment", id: SHIPMENT_IDS.s0418 } });
    expect(d.fields.length).toBeGreaterThan(0);
    expect(d.fields[0].path).toMatch(/^suggestion\./);
  });
});

describe("generatedDocumentRead carries the issued and out-of-date flags (#551)", () => {
  it("a drafted record is proposed and current; an issued, stale one says so", () => {
    const rec = opsOf(SHIPMENT_IDS.s0418).documents.find((x) => x.type === "SI")!;
    expect(generatedDocumentRead(SHIPMENT_IDS.s0418, rec)).toMatchObject({ status: "proposed", out_of_date: false, issued_at: null });
    const issued = generatedDocumentRead(SHIPMENT_IDS.s0418, { ...rec, status: "issued", out_of_date: true });
    expect(issued).toMatchObject({ status: "issued", out_of_date: true, issued_at: rec.created_at });
  });
});
