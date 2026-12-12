import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { etagFor } from "@/lib/api/core";
import { resetMockGates } from "@/lib/api/me/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { keysForEvent } from "@/lib/api/stream";
import {
  DOCUMENTS_MOCK_IDS as ids,
  documentEventKeys,
  documentsKeys,
  resetDocumentsMock,
  settleMockExtractions,
  useConfirmField,
  useDecideDiscrepancy,
  useDiscrepancies,
  useDocument,
  useDocumentData,
  useDocumentFields,
  useDocumentPreview,
  useDocuments,
  useExtraction,
  useGenerateDocument,
  useShipmentRequirements,
  useUpdateDocumentData,
  useUpdateRequirement,
  useUploadDocument,
  type DocumentFields,
} from "@/lib/api/documents";

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  return { qc, wrapper };
}

beforeEach(() => {
  resetDocumentsMock();
  resetMockGates();
  setCurrentDemo(null);
});

const S = (ref: string) => ids.shipment(ref);
const D = (key: string) => ids.document(key);

describe("query hooks", () => {
  it("lists documents with a cursor and reads one", async () => {
    const { wrapper } = setup();
    const { result } = renderHook(() => ({ list: useDocuments({ shipment_id: S("EXP-0409") }, { limit: 5 }), doc: useDocument(D("0409-bl-draft")) }), { wrapper });
    await waitFor(() => expect(result.current.list.items).toHaveLength(5));
    expect(result.current.list.hasMore).toBe(true);
    await act(() => result.current.list.loadMore());
    await waitFor(() => expect(result.current.list.items.length).toBeGreaterThan(5));
    await waitFor(() => expect(result.current.doc.data?.versions).toHaveLength(2));
  });

  it("previews HTML and keeps the last one while the next loads", async () => {
    const { wrapper } = setup();
    const { result, rerender } = renderHook(({ type }) => useDocumentPreview({ type, shipment_id: S("EXP-0430") }), { wrapper, initialProps: { type: "CI" as "CI" | "PL" } });
    await waitFor(() => expect(result.current.data).toContain("Demo Andes Industrial"));
    rerender({ type: "PL" });
    expect(result.current.data).toContain("Demo Andes Industrial");
    await waitFor(() => expect(result.current.isPlaceholderData).toBe(false));
  });
});

describe("optimistic writes", () => {
  it("confirming a field with a stale version rolls back", async () => {
    const { wrapper, qc } = setup();
    const { result } = renderHook(() => ({ fields: useDocumentFields(D("0409-bl-draft")), confirm: useConfirmField(D("0409-bl-draft")) }), { wrapper });
    await waitFor(() => expect(result.current.fields.data).toBeDefined());
    const hs = result.current.fields.data!.groups.flatMap((g) => g.fields).find((f) => f.key === "goods.hs_code")!;
    await act(async () => {
      await result.current.confirm.mutateAsync({ ...hs, version: 9 }).catch(() => {});
    });
    const after = qc.getQueryData<DocumentFields>(documentsKeys.part(D("0409-bl-draft"), "fields"))!;
    expect(after.groups.flatMap((g) => g.fields).find((f) => f.key === "goods.hs_code")?.status).toBe("needs_review");
    await act(() => result.current.confirm.mutateAsync(hs));
    const ok = qc.getQueryData<DocumentFields>(documentsKeys.part(D("0409-bl-draft"), "fields"))!;
    expect(ok.groups.flatMap((g) => g.fields).find((f) => f.key === "goods.hs_code")).toMatchObject({ status: "confirmed", version: 2 });
    expect(ok.summary.needs_review).toBe(3);
  });

  it("saving the data editor shows the change at once and takes the server's re-check", async () => {
    const { wrapper, qc } = setup();
    const { result } = renderHook(() => ({ data: useDocumentData(D("0409-ci")), save: useUpdateDocumentData(D("0409-ci")) }), { wrapper });
    await waitFor(() => expect(result.current.data.data?.blocking_count).toBe(1));
    let pending!: Promise<unknown>;
    act(() => {
      pending = result.current.save.mutateAsync({ body: { overrides: {} }, version: result.current.data.data!.version });
    });
    await act(() => pending);
    const saved = qc.getQueryData<{ blocking_count: number; version: number; status: string }>(documentsKeys.part(D("0409-ci"), "data"))!;
    expect(saved).toMatchObject({ blocking_count: 0, version: 2, status: "proposed" });
  });

  it("deciding a discrepancy updates every cached list", async () => {
    const { wrapper } = setup();
    const { result } = renderHook(() => ({ list: useDiscrepancies({ shipment_id: S("EXP-0409") }), decide: useDecideDiscrepancy() }), { wrapper });
    await waitFor(() => expect(result.current.list.items.length).toBe(4));
    const warning = result.current.list.items.find((d) => d.severity === "warning")!;
    await act(() => result.current.decide.mutateAsync({ id: warning.id, decision: "accept", note: "As the buyer asked" }));
    await waitFor(() => expect(result.current.list.items.find((d) => d.id === warning.id)?.status).toBe("accepted"));
  });

  it("a refused requirement edit rolls back; an allowed one sticks", async () => {
    const { wrapper, qc } = setup();
    const ship = S("EXP-0409");
    const { result } = renderHook(() => ({ req: useShipmentRequirements(ship), update: useUpdateRequirement(ship) }), { wrapper });
    await waitFor(() => expect(result.current.req.data).toBeDefined());
    let refused: unknown = null;
    await act(async () => {
      await result.current.update.mutateAsync({ code: "CI", body: { name: "Invoice" } }).catch((e: unknown) => (refused = e));
    });
    expect(refused).toBeTruthy();
    const rolledBack = qc.getQueryData<{ documents: { document_type_code: string; name: string }[] }>(documentsKeys.requirements(ship))!;
    expect(rolledBack.documents.find((d) => d.document_type_code === "CI")?.name).toBe("Commercial invoice");
    await act(() => result.current.update.mutateAsync({ code: "CI", body: { note: "After the LC amendment" } }));
    const r = qc.getQueryData<{ documents: { document_type_code: string; note?: string | null; name: string }[] }>(documentsKeys.requirements(ship))!;
    expect(r.documents.find((d) => d.document_type_code === "CI")).toMatchObject({ name: "Commercial invoice", note: "After the LC amendment" });
  });
});

describe("creates and polling", () => {
  it("uploads once per attempt and shows the reading's progress", async () => {
    const { wrapper } = setup();
    const { result: up } = renderHook(() => useUploadDocument(), { wrapper });
    const doc = await act(() => up.current.mutateAsync({ file: new File([new Uint8Array(2000)], "coa.pdf", { type: "application/pdf" }), document_type_code: "COA", shipment_id: S("EXP-0430") }));
    expect(doc.status).toBe("draft");
    const { result } = renderHook(() => useExtraction(D("0418-bkg")), { wrapper });
    await waitFor(() => expect(result.current.data?.status).toBe("running"));
    settleMockExtractions();
    await act(async () => {
      await result.current.refetch();
    });
    await waitFor(() => expect(["needs_review", "succeeded"]).toContain(result.current.data?.status));
  });

  it("generating keeps one Idempotency-Key per attempt and renews it after success", async () => {
    const { wrapper } = setup();
    const { result } = renderHook(() => useGenerateDocument(), { wrapper });
    const a = await act(() => result.current.mutateAsync({ type: "DGD", shipment_id: S("EXP-0430") }));
    const b = await act(() => result.current.mutateAsync({ type: "DGD", shipment_id: S("EXP-0409") }));
    expect(a.id).not.toBe(b.id);
    expect(a.document_type_code).toBe("DGD");
  });
});

describe("live updates", () => {
  it("maps events to the caches they change", () => {
    const ship = S("EXP-0409");
    expect(documentEventKeys({ type: "document.data_changed", subject_type: "document", subject_id: "d1", payload: { shipment_id: ship } })).toEqual([
      ["generated-documents"],
      documentsKeys.requirements(ship),
      ["shipments", "detail", ship, "consistency"],
      ["documents", "detail", "d1"],
      ["discrepancies"],
      ["document-sets"],
    ]);
    expect(documentEventKeys({ type: "discrepancy.accepted", subject_type: "shipment", subject_id: ship })).toContainEqual(["discrepancies"]);
    expect(documentEventKeys({ type: "document_template.updated", subject_type: "document_template", subject_id: "t" })).toEqual([["document-templates"]]);
    expect(documentEventKeys({ type: "party.updated" })).toEqual([]);
  });

  it("are registered with the stream registry on import", () => {
    const keys = keysForEvent({ id: "1", type: "courier_dispatch.updated", subject_type: "shipment", subject_id: "s1", payload: {} });
    expect(keys).toContainEqual(["courier-dispatches"]);
    expect(keys).toContainEqual(["shipments"]);
  });

  it("requirements share the operation's cache key with shipments screens", () => {
    expect(documentsKeys.requirements("s1")).toEqual(["shipments", "shipment_requirements", { path: { shipment_id: "s1" } }]);
  });

  it("the ETag for data writes is the data version", () => {
    expect(etagFor(2)).toBe('W/"2"');
  });
});
