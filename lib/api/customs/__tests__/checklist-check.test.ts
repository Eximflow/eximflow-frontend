import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { ApiError } from "@/lib/api/core/errors";
import { callOp } from "@/lib/api/core/ops";
import { setCurrentDemo } from "@/lib/auth/demo";
import "../adapter";
import { decideChecklistFinding, getChecklistComparison, runChecklistComparison } from "../checklist-check";
import { resetChecklistChecks } from "../checklist-check-mock";
import { sid } from "../directory";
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

const S0412 = sid("sh", 7);
const S0418 = sid("sh", 1);
const FINDING_KEYS = ["checklist_confirmed", "checklist_value", "decided_at", "decided_by", "decision", "decision_note", "document_field_id", "field_key", "id", "label", "our_source", "our_value", "result", "round_status", "row_ref", "rule", "version"];

beforeEach(() => {
  resetCustomsDb();
  resetChecklistChecks();
  setCurrentDemo(null);
  setApiMode("mock");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("checklist check (#228)", () => {
  it("ac1_http_calls_ops", async () => {
    setApiMode("http");
    const json = (body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json", ...headers } });
    const fetchMock = vi.fn(async () => json({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    await getChecklistComparison(S0412, 3);
    await runChecklistComparison(S0412, 3);
    await decideChecklistFinding(S0412, 3, { id: "f1", version: 4 }, { decision: "ask_broker", note: "1,000 KGS per packing list" });
    const calls = (fetchMock.mock.calls as unknown[][]).map(([input, init]) => {
      const i = init as RequestInit | undefined;
      return { url: typeof input === "string" ? input : (input as Request).url, method: (i?.method ?? "GET").toUpperCase(), headers: new Headers(i?.headers), body: i?.body ? JSON.parse(String(i.body)) : undefined };
    });
    const base = `/api/v1/shipments/${S0412}/customs-job/checklists/3`;
    expect(calls[0]!.url).toContain(`${base}/comparison`);
    expect(calls[0]!.method).toBe("GET");
    expect(calls[1]!.url).toContain(`${base}/comparison`);
    expect(calls[1]!.method).toBe("POST");
    expect(calls[1]!.body).toBeUndefined();
    expect(calls[2]!.url).toContain(`${base}/findings/f1/decision`);
    expect(calls[2]!.method).toBe("POST");
    expect(calls[2]!.headers.get("if-match")).toBe('W/"4"');
    expect(calls[2]!.body).toEqual({ decision: "ask_broker", note: "1,000 KGS per packing list" });
  });

  it("ac8_mock_matches_schema", async () => {
    const never = await getChecklistComparison(S0412, 1);
    expect(never).toMatchObject({ version_no: 1, compared_at: null, findings: [], previous_version_no: null });
    const c = await runChecklistComparison(S0412, 1);
    expect(c.compared_at).not.toBeNull();
    expect(c.findings.length).toBeGreaterThan(5);
    for (const f of c.findings) expect(Object.keys(f).sort()).toEqual(FINDING_KEYS);
    expect(Object.keys(c.summary).sort()).toEqual(["blocking", "changed_unasked", "check", "fixed", "match", "no_reference", "not_read", "open_blocking", "still_open"]);
    expect(c.summary).toMatchObject({ blocking: 1, check: 1, not_read: 1, no_reference: 1, open_blocking: 1 });
    expect(c.suggested_corrections).toEqual([]);

    // a decision sticks, moves the counts and fills the suggested corrections; If-Match is the finding's version
    const blocking = c.findings.find((f) => f.result === "blocking")!;
    const decided = await callOp("decide_customs_checklist_finding", { path: { shipment_id: S0412, version_no: 1, finding_id: blocking.id }, body: { decision: "ask_broker", note: "Use 47,000" }, ifMatch: 'W/"1"' });
    expect(decided).toMatchObject({ decision: "ask_broker", decision_note: "Use 47,000", version: 2 });
    const again = await getChecklistComparison(S0412, 1);
    expect(again.summary.open_blocking).toBe(1);
    expect(again.suggested_corrections).toEqual([{ field: blocking.label, found: "45200.00", expected: blocking.our_value, note: "Use 47,000" }]);
    await callOp("decide_customs_checklist_finding", { path: { shipment_id: S0412, version_no: 1, finding_id: blocking.id }, body: { decision: "broker_right" }, ifMatch: 'W/"2"' });
    expect((await getChecklistComparison(S0412, 1)).summary.open_blocking).toBe(0);
  });

  it("ac8_mock_rounds_and_errors", async () => {
    // a new version of EXP-0418 carries the three round statuses
    const v3 = await api.addChecklist(S0418, { file: new Blob(["x"]), fileName: "v3.pdf" });
    const c = await runChecklistComparison(S0418, v3.version_no);
    expect(c.previous_version_no).toBe(v3.version_no - 1);
    expect(c.summary).toMatchObject({ fixed: 1, still_open: 1, changed_unasked: 1 });
    expect(c.findings.find((f) => f.round_status === "still_open")).toMatchObject({ checklist_value: "950 KGS", our_value: "1000 KGS" });
    expect(c.findings.find((f) => f.round_status === "changed_unasked")?.field_key).toBe("port_of_loading");

    // the API's errors
    const f = (await runChecklistComparison(S0412, 1)).findings;
    const match = f.find((x) => x.result === "match")!;
    const blocking = f.find((x) => x.result === "blocking")!;
    const decide = (id: string, ifMatch: string | undefined) => callOp("decide_customs_checklist_finding", { path: { shipment_id: S0412, version_no: 1, finding_id: id }, body: { decision: "dismissed" }, ifMatch });
    expect((await fails(decide(match.id, 'W/"1"'))).code).toBe("finding_not_decidable");
    expect((await fails(decide(blocking.id, undefined))).status).toBe(428);
    expect((await fails(decide(blocking.id, 'W/"9"'))).status).toBe(412);
    expect((await fails(getChecklistComparison(S0412, 9))).status).toBe(404);
    // a decided version cannot be compared again
    await api.decideChecklist(S0412, 1, { decision: "return", corrections: [{ field: "x", expected: "1", found: "2" }] });
    expect((await fails(runChecklistComparison(S0412, 1))).code).toBe("checklist_decided");
    expect((await fails(decide(blocking.id, 'W/"1"'))).code).toBe("checklist_decided");
  });

  it("a viewer cannot compare or decide", async () => {
    setCurrentDemo("demo_viewer");
    expect((await fails(runChecklistComparison(S0412, 1))).status).toBe(403);
    expect((await getChecklistComparison(S0412, 1)).compared_at).toBeNull();
  });
});
