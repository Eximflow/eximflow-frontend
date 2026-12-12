/**
 * The key writes of the HTTP smoke (`node scripts/http-smoke.mjs demo_owner out.json --writes`), API only.
 * One record per write, in the shape scripts/smoke-compare.mjs reads (`route`, `failing`, `errText`), plus the
 * request, its status and the list call that proves the record exists:
 *
 *   { route: "write:create-party", step, method, url, status, ok, id, verify: { method, url, status, found },
 *     failing: [{ method, url, status, body }], errText }
 *
 * A write whose input comes from an earlier write that failed is recorded as `skipped`.
 */
import { randomUUID } from "node:crypto";

/** Smallest PDF the backend's content sniffing accepts; the nonce keeps each run's file unique (uploads are deduplicated). */
export function tinyPdf(nonce) {
  return Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%% smoke ${nonce}\n%%EOF\n`);
}

const itemsOf = (body) => (Array.isArray(body) ? body : (body?.items ?? []));
const q = (params) => new URLSearchParams(params).toString();

export async function runWrites({ api, subject = "demo_owner", shipmentId, fetchImpl = fetch, now = () => Date.now() }) {
  const stamp = now().toString(36);
  const base = `${api}/api/v1`;
  const token = `Bearer fake:org_demo_meridian:${subject}`;

  async function call(method, path, { json, form, ifMatch, idempotent } = {}) {
    const headers = { Authorization: token };
    if (json !== undefined) headers["Content-Type"] = "application/json";
    if (ifMatch) headers["If-Match"] = ifMatch;
    if (idempotent) headers["Idempotency-Key"] = randomUUID();
    let res;
    try {
      res = await fetchImpl(base + path, { method, headers, body: form ?? (json !== undefined ? JSON.stringify(json) : undefined), signal: AbortSignal.timeout(30000) });
    } catch (e) {
      return { status: 0, body: null, text: String(e).slice(0, 300) };
    }
    const text = await res.text().catch(() => "");
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
    return { status: res.status, body, text: text.slice(0, 400) };
  }

  const results = [];
  const ctx = {};

  /**
   * @param name       step name, the route key is `write:<name>`
   * @param needs      context keys the step needs; a missing one records `skipped`
   * @param send       () => the write response (call result)
   * @param verifyPath path of the list call that must contain the record (or null)
   * @param expect     statuses that count as success
   */
  async function step(name, { needs = [], send, verifyPath, expect = [200, 201], onOk }) {
    const route = `write:${name}`;
    const missing = needs.filter((k) => !ctx[k]);
    if (missing.length) {
      results.push({ route, step: name, url: null, skipped: `needs ${missing.join(", ")}` });
      console.log(`- ${name} skipped (needs ${missing.join(", ")})`);
      return;
    }
    const { method, path, res } = await send();
    const rec = { route, step: name, method, url: path, status: res.status, ok: false, id: null, verify: null, failing: [], errText: null };
    if (!expect.includes(res.status)) {
      rec.failing.push({ method, url: `/api/v1${path.split("?")[0]}`, status: res.status, body: res.text });
    } else {
      rec.id = res.body?.id ?? null;
      if (onOk) onOk(res.body, rec);
      if (verifyPath) {
        const vp = typeof verifyPath === "function" ? verifyPath(rec) : verifyPath;
        const v = await call("GET", vp);
        const found = v.status < 400 && itemsOf(v.body).some((r) => r.id === rec.id);
        rec.verify = { method: "GET", url: vp, status: v.status, found };
        if (v.status >= 400 || !found) {
          rec.failing.push({ method: "GET", url: `/api/v1${vp.split("?")[0]}`, status: v.status, body: v.status >= 400 ? v.text : "record not in the list after the write" });
        }
      }
    }
    rec.ok = rec.failing.length === 0;
    if (!rec.ok) rec.errText = "write failed";
    results.push(rec);
    console.log(`${rec.ok ? "." : "x"} ${name} ${res.status}${rec.verify ? ` verify ${rec.verify.status} ${rec.verify.found ? "found" : "missing"}` : ""}`);
  }

  await step("create-party", {
    send: async () => ({ method: "POST", path: "/parties", res: await call("POST", "/parties", { idempotent: true, json: { legal_name: `Smoke Buyer ${stamp}`, roles: ["customer"], country: "AE" } }) }),
    onOk: (b) => { ctx.party = b?.id; },
    verifyPath: () => `/parties?${q({ q: `Smoke Buyer ${stamp}`, limit: "50" })}`,
  });

  await step("create-product", {
    send: async () => ({ method: "POST", path: "/products", res: await call("POST", "/products", { idempotent: true, json: { sku: `SMK-${stamp}`.toUpperCase(), name: `Smoke product ${stamp}`, unit: "KG", category: "chemicals" } }) }),
    onOk: (b) => { ctx.product = b?.id; },
    verifyPath: () => `/products?${q({ q: `Smoke product ${stamp}`, limit: "50" })}`,
  });

  await step("create-enquiry", {
    needs: ["party"],
    send: async () => ({ method: "POST", path: "/orders/requirements", res: await call("POST", "/orders/requirements", { idempotent: true, json: { customer_id: ctx.party, trade_direction: "export", source_channel: "manual", currency: "USD", notes: `smoke ${stamp}`, lines: [{ description: `Smoke enquiry line ${stamp}`, quantity: "10", unit: "KG", ...(ctx.product ? { product_id: ctx.product } : {}) }] } }) }),
    verifyPath: () => `/orders/requirements?${q({ customer_id: ctx.party, limit: "50" })}`,
  });

  // Priced below cost on purpose: a margin under the workspace floor is what makes the approval apply.
  await step("create-quotation", {
    needs: ["party"],
    send: async () => ({ method: "POST", path: "/orders/quotations", res: await call("POST", "/orders/quotations", { idempotent: true, json: { customer_id: ctx.party, currency: "USD", incoterm: "FOB", trade_direction: "export", lines: [{ description: `Smoke quote line ${stamp}`, quantity: "10", unit: "KG", unit_price: "10", unit_cost: "12", ...(ctx.product ? { product_id: ctx.product } : {}) }] } }) }),
    onOk: (b) => { ctx.quotation = b?.id; ctx.version = b?.version; },
    verifyPath: () => `/orders/quotations?${q({ customer_id: ctx.party, limit: "50" })}`,
  });

  const decision = (name, wanted, statusWanted) => step(name, {
    needs: ["quotation", "version"],
    send: async () => ({ method: "POST", path: `/orders/quotations/${ctx.quotation}/margin-approval`, res: await call("POST", `/orders/quotations/${ctx.quotation}/margin-approval`, { ifMatch: `"${ctx.version}"`, json: { decision: wanted, note: `smoke ${stamp}` } }) }),
    onOk: (b, rec) => {
      ctx.version = b?.version ?? ctx.version;
      const got = b?.margin_approval?.status ?? b?.margin_approval_status ?? null;
      rec.verify = { method: "POST", url: `/orders/quotations/${ctx.quotation}/margin-approval`, status: 200, found: got === statusWanted, got };
      if (got !== statusWanted) rec.failing.push({ method: "POST", url: "/api/v1/orders/quotations/{id}/margin-approval", status: 200, body: `margin approval is ${got}, expected ${statusWanted}` });
    },
  });
  await decision("request-approval", "requested", "requested");
  await decision("decide-approval", "approved", "approved");

  await step("upload-document", {
    needs: shipmentId ? [] : ["shipment"],
    send: async () => {
      const form = new FormData();
      form.set("file", new Blob([tinyPdf(stamp)], { type: "application/pdf" }), `smoke-${stamp}.pdf`);
      form.set("shipment_id", shipmentId);
      form.set("source", "manual");
      return { method: "POST", path: "/documents", res: await call("POST", "/documents", { form }) };
    },
    verifyPath: () => `/documents?${q({ shipment_id: shipmentId, limit: "200" })}`,
  });

  await step("add-comment", {
    needs: shipmentId ? [] : ["shipment"],
    send: async () => ({ method: "POST", path: "/comments", res: await call("POST", "/comments", { json: { subject_type: "shipment", subject_id: shipmentId, body: `Smoke comment ${stamp}` } }) }),
    verifyPath: () => `/comments?${q({ subject_type: "shipment", subject_id: shipmentId, limit: "200" })}`,
  });

  await step("add-task", {
    needs: shipmentId ? [] : ["shipment"],
    send: async () => ({ method: "POST", path: "/tasks", res: await call("POST", "/tasks", { json: { subject_type: "shipment", subject_id: shipmentId, title: `Smoke task ${stamp}` } }) }),
    verifyPath: () => `/tasks?${q({ subject_type: "shipment", subject_id: shipmentId, limit: "200" })}`,
  });

  return results;
}
