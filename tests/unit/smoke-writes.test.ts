import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { baselineFrom, compare } from "../../scripts/smoke-compare.mjs";
import { runWrites } from "../../scripts/http-smoke-writes.mjs";

type Req = { method: string; path: string; headers: Record<string, string>; body: unknown };

/** An in-memory stand-in for the backend's write endpoints: creates what it is sent and lists it back. */
function fakeApi(opts: { fail?: string; hide?: string } = {}) {
  const calls: Req[] = [];
  const rows: Record<string, { id: string; [k: string]: unknown }[]> = {};
  let n = 0;
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const fetchImpl = async (url: string, init: RequestInit) => {
    const u = new URL(url);
    const path = u.pathname.replace("/api/v1", "");
    const headers = init.headers as Record<string, string>;
    const body = typeof init.body === "string" ? JSON.parse(init.body) : init.body;
    calls.push({ method: init.method ?? "GET", path: path + u.search, headers, body });
    if (init.method === "GET") return json(200, { items: rows[path] ?? [] });
    if (path === opts.fail) return json(403, { detail: "no" });
    if (path.endsWith("/margin-approval")) {
      const q = rows["/orders/quotations"][0] as { version: number; id: string };
      if (headers["If-Match"] !== `"${q.version}"`) return json(412, {});
      q.version += 1;
      return json(200, { id: q.id, version: q.version, margin_approval: { status: (body as { decision: string }).decision } });
    }
    const row = { id: `id-${++n}`, version: 1, ...(body instanceof FormData ? { form: true } : (body as object)) };
    if (path !== opts.hide) (rows[path] ??= []).push(row);
    return json(201, row);
  };
  return { fetchImpl: fetchImpl as unknown as typeof fetch, calls, rows };
}

describe("AC2 --writes", () => {
  it("performs every listed write and records each as ok with its verifying list call", async () => {
    const api = fakeApi();
    const out = await runWrites({ api: "http://x", shipmentId: "ship-1", fetchImpl: api.fetchImpl, now: () => 1 });
    expect(out.map((r: { step: string }) => r.step)).toEqual(["create-party", "create-product", "create-enquiry", "create-quotation", "request-approval", "decide-approval", "upload-document", "add-comment", "add-task"]);
    for (const r of out) {
      expect(r.ok, r.step).toBe(true);
      expect(r.route).toBe(`write:${r.step}`);
      expect(r.failing).toEqual([]);
    }
    const byStep: Record<string, any> = Object.fromEntries(out.map((r: { step: string }) => [r.step, r])); // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(byStep["create-party"]).toMatchObject({ method: "POST", status: 201, verify: { method: "GET", status: 200, found: true } });
    expect(byStep["create-party"].verify.url).toContain("/parties?");
    expect(byStep["upload-document"].verify.url).toContain("/documents?shipment_id=ship-1");
    expect(byStep["add-task"].verify.url).toContain("/tasks?subject_type=shipment");
    expect(byStep["decide-approval"].verify).toMatchObject({ found: true, got: "approved" });
  });

  it("sends Idempotency-Key on creates, If-Match on the approval, and a PDF as multipart", async () => {
    const api = fakeApi();
    await runWrites({ api: "http://x", shipmentId: "ship-1", fetchImpl: api.fetchImpl, now: () => 1 });
    for (const p of ["/parties", "/products", "/orders/requirements", "/orders/quotations"]) {
      expect(api.calls.find((c) => c.method === "POST" && c.path === p)?.headers["Idempotency-Key"], p).toMatch(/^[0-9a-f-]{36}$/);
    }
    const approvals = api.calls.filter((c) => c.path.endsWith("/margin-approval"));
    expect(approvals.map((c) => [c.headers["If-Match"], (c.body as { decision: string }).decision])).toEqual([['"1"', "requested"], ['"2"', "approved"]]);
    const upload = api.calls.find((c) => c.path === "/documents" && c.method === "POST");
    expect(upload?.body).toBeInstanceOf(FormData);
    const file = (upload?.body as FormData).get("file") as File;
    expect(file.type).toBe("application/pdf");
    expect(file.name).toBe("smoke-1.pdf");
    expect(file.size).toBeGreaterThan(50);
    expect(api.calls.every((c) => c.headers.Authorization === "Bearer fake:org_demo_meridian:demo_owner")).toBe(true);
  });

  it("records a failed write with its status, skips what depends on it, and the compare flags it", async () => {
    const api = fakeApi({ fail: "/parties" });
    const out = await runWrites({ api: "http://x", shipmentId: "ship-1", fetchImpl: api.fetchImpl, now: () => 1 });
    const party = out.find((r: { step: string }) => r.step === "create-party");
    expect(party).toMatchObject({ ok: false, status: 403, errText: "write failed", failing: [{ method: "POST", url: "/api/v1/parties", status: 403 }] });
    expect(out.find((r: { step: string }) => r.step === "create-enquiry")).toMatchObject({ skipped: "needs party" });
    expect(out.find((r: { step: string }) => r.step === "add-task").ok).toBe(true);
    const { regressions } = compare(out, { demo_owner: {} });
    expect(regressions).toContain("write:create-party: new failing call POST /api/v1/parties 403");
    // the dependants' skips are regressions too; once the whole outcome is baselined (--init), it passes
    expect(regressions).toContain("write:create-enquiry: skipped (needs party) but the baseline expects it to run");
    expect(compare(out, { demo_owner: baselineFrom(out) }).regressions).toEqual([]);
  });

  it("fails a write whose record is not in its list afterwards", async () => {
    const api = fakeApi({ hide: "/tasks" });
    const out = await runWrites({ api: "http://x", shipmentId: "ship-1", fetchImpl: api.fetchImpl, now: () => 1 });
    const task = out.find((r: { step: string }) => r.step === "add-task");
    expect(task).toMatchObject({ ok: false, status: 201, verify: { found: false } });
  });

  it("skips the shipment writes when the demo has no shipment", async () => {
    const out = await runWrites({ api: "http://x", shipmentId: undefined, fetchImpl: fakeApi().fetchImpl, now: () => 1 });
    expect(out.filter((r: { skipped?: string }) => r.skipped).map((r: { step: string }) => r.step)).toEqual(["upload-document", "add-comment", "add-task"]);
  });

  it("the script routes --writes to this module before it opens a browser", () => {
    const src = readFileSync(join(process.cwd(), "scripts/http-smoke.mjs"), "utf8");
    expect(src.indexOf('process.argv.includes("--writes")')).toBeGreaterThan(-1);
    expect(src.indexOf("runWrites")).toBeLessThan(src.indexOf("chromium.launch"));
  });
});
