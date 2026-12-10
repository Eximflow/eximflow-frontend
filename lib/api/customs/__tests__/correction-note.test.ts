import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { ApiError } from "@/lib/api/core/errors";
import { setCurrentDemo } from "@/lib/auth/demo";
import "../adapter";
import { draftCorrectionNote, resetCorrectionNotes } from "../correction-note";
import { docId, sid } from "../directory";
import { jobPutBody } from "../logic";
import { customsMock as api, resetCustomsDb } from "../mock";

async function fails(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (err) {
    if (err instanceof ApiError) return err;
    throw err;
  }
  throw new Error("expected the call to fail");
}

const SHIPMENT = sid("sh", 7);
const returnV1 = () => api.decideChecklist(SHIPMENT, 1, { decision: "return", corrections: [{ field: "FOB value", expected: "45200.00", found: "47000.00" }] });

beforeEach(() => {
  resetCustomsDb();
  resetCorrectionNotes();
  setCurrentDemo(null);
  setApiMode("mock");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("correction note (#252)", () => {
  it("ac1_http_calls_op", async () => {
    setApiMode("http");
    const read = { approval_id: "0193a000-0000-7000-8000-0000000000ap", route: "require_approval", route_reason: "no_policy", status: "pending", recipient_party_id: "0193a000-0000-7000-8000-0000000000br", channel: "email", created: true };
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(read), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    const got = await draftCorrectionNote(SHIPMENT, 3, "  Please send the revised checklist today.  ");
    expect(got).toEqual(read);
    const [input, init] = (fetchMock.mock.calls as unknown[][])[0]! as [string | Request, RequestInit | undefined];
    const url = typeof input === "string" ? input : input.url;
    expect(url).toContain(`/api/v1/shipments/${SHIPMENT}/customs-job/checklists/3/correction-note`);
    expect((init?.method ?? "GET").toUpperCase()).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({ note: "Please send the revised checklist today." });
    const headers = new Headers(init?.headers);
    expect(headers.get("if-match")).toBeNull();
  });

  it("ac4_mock_idempotent", async () => {
    await returnV1();
    const first = await draftCorrectionNote(SHIPMENT, 1, "Please send the revised checklist today.");
    expect(first).toMatchObject({ route: "require_approval", status: "pending", channel: "email", created: true });
    const again = await draftCorrectionNote(SHIPMENT, 1);
    expect(again).toMatchObject({ approval_id: first.approval_id, recipient_party_id: first.recipient_party_id, created: false });
  });

  it("answers in the same words as the API when the note can't be drafted", async () => {
    expect((await fails(draftCorrectionNote(SHIPMENT, 1))).code).toBe("checklist_not_returned");
    expect((await fails(draftCorrectionNote(SHIPMENT, 9))).status).toBe(404);
    // a job without a broker
    const job = await api.job(sid("sh", 8));
    await api.saveJob(sid("sh", 8), { ...jobPutBody(job), broker_id: null }, job.version);
    await api.addChecklist(sid("sh", 8), { document_id: docId(8, "CI") });
    await api.decideChecklist(sid("sh", 8), 1, { decision: "return", corrections: [{ field: "FOB value", expected: "1", found: "2" }] });
    expect((await fails(draftCorrectionNote(sid("sh", 8), 1))).code).toBe("broker_missing");
    setCurrentDemo("demo_viewer");
    expect((await fails(draftCorrectionNote(SHIPMENT, 1))).kind).toBe("forbidden");
  });

  it("returns the existing draft even after the broker is removed, and a reset starts fresh", async () => {
    await returnV1();
    const first = await draftCorrectionNote(SHIPMENT, 1);
    const job = await api.job(SHIPMENT);
    await api.saveJob(SHIPMENT, { ...jobPutBody(job), broker_id: null }, job.version);
    expect(await draftCorrectionNote(SHIPMENT, 1)).toMatchObject({ approval_id: first.approval_id, created: false });
    resetCustomsDb();
    await returnV1();
    expect(await draftCorrectionNote(SHIPMENT, 1)).toMatchObject({ created: true });
  });
});
