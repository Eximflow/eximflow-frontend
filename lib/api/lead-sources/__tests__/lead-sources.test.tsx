import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { etagOf } from "@/lib/api/core/etag";
import { ApiError } from "@/lib/api/core/errors";
import { callOp, hasMockOp } from "@/lib/api/core/ops";
import { DEMO_IDENTITIES, setCurrentDemo } from "@/lib/auth/demo";
import { mockAuditRows, resetSetupMocks, setMockActor } from "@/lib/api/setup/mock-kit";
import { apiMap, createBodyOf, editorMap, emptyForm, formOf, intakeUrl, leadEntries, leadSourcesApi, leadSourcesHttp, leadSourcesMock, presetFieldMap, splitSecret, stateOf, updateOf, validateForm, type LeadSource } from "@/lib/api/lead-sources";
import { leadSourcesTable } from "@/lib/api/lead-sources/mock";

const OPS = ["list_lead_sources", "get_lead_source", "create_lead_source", "update_lead_source", "archive_lead_source", "rotate_lead_source_secret"] as const;
const WEBSITE = "00000061-0000-4000-8000-000000000001";
const INDIAMART = "00000061-0000-4000-8000-000000000002";
const ARCHIVED = "00000061-0000-4000-8000-000000000004";

/** The API's defaults (`auth_mode` hmac, `enabled` true) written out, as the generated request type requires. */
const body = (b: Omit<Parameters<typeof leadSourcesMock.create>[0], "auth_mode" | "enabled"> & { auth_mode?: "hmac" | "token"; enabled?: boolean }): Parameters<typeof leadSourcesMock.create>[0] => ({ auth_mode: "hmac", enabled: true, ...b });

async function status(p: Promise<unknown>): Promise<number> {
  try {
    await p;
    return 200;
  } catch (e) {
    return (e as ApiError).status;
  }
}
async function code(p: Promise<unknown>): Promise<string | undefined> {
  try {
    await p;
    return undefined;
  } catch (e) {
    return (e as ApiError).problem.details?.code as string | undefined;
  }
}

beforeEach(() => {
  resetSetupMocks();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setCurrentDemo(null);
  setApiMode(null);
  vi.unstubAllGlobals();
});

describe("lead sources logic", () => {
  it("splits the secret from the source", () => {
    const { source, secret } = splitSecret({ ...({} as LeadSource), id: "s", secret: "lss_x" });
    expect(secret).toBe("lss_x");
    expect(source).not.toHaveProperty("secret");
  });

  it("ac2_presets_fill_the_mapping", () => {
    expect(presetFieldMap("generic")).toMatchObject({ contact_name: "name", company: "company", source_ref: "id" });
    expect(presetFieldMap("indiamart")).toMatchObject({ contact_name: "RESPONSE.SENDER_NAME", source_ref: "RESPONSE.UNIQUE_QUERY_ID", quantity: "" });
    // The API map keeps mapped fields only, trimmed; the editor map shows every field.
    expect(apiMap({ ...presetFieldMap("indiamart"), email: "  RESPONSE.SENDER_EMAIL " })).not.toHaveProperty("quantity");
    expect(apiMap({ ...presetFieldMap("indiamart"), email: "  RESPONSE.SENDER_EMAIL " }).email).toBe("RESPONSE.SENDER_EMAIL");
    expect(Object.keys(editorMap({ email: "e" }))).toHaveLength(9);
  });

  it("validates like the server and builds the create body", () => {
    expect(validateForm(emptyForm())).toEqual({ name: "name_required" });
    const f = { ...emptyForm(), name: "Site", map: editorMap({}) };
    expect(validateForm(f)).toEqual({ map: "map_empty" });
    expect(validateForm({ ...emptyForm(), name: "Site", kind: "marketplace", marketplace: "Bad Name!" })).toEqual({ marketplace: "marketplace_format" });
    const ok = { ...emptyForm(), name: " Alibaba ", kind: "marketplace" as const, marketplace: "Alibaba", auth_mode: "token" as const, default_owner_id: "u1" };
    expect(validateForm(ok)).toEqual({});
    const body = createBodyOf(ok);
    expect(body).toMatchObject({ name: "Alibaba", kind: "marketplace", marketplace: "alibaba", auth_mode: "token", default_owner_id: "u1", enabled: true });
    expect(body.field_map).toMatchObject({ contact_name: "name" });
    // The marketplace name only goes with the marketplace kind.
    expect(createBodyOf({ ...ok, kind: "website" })).not.toHaveProperty("marketplace");
  });

  it("sends only what changed", async () => {
    const w = await leadSourcesMock.get(WEBSITE);
    expect(updateOf(w, formOf(w))).toBeNull();
    expect(updateOf(w, { ...formOf(w), name: "Site 2", enabled: false })).toEqual({ name: "Site 2", enabled: false });
    expect(updateOf(w, { ...formOf(w), map: { ...formOf(w).map, phone: "tel" } })).toEqual({ field_map: { ...w.field_map, phone: "tel" } });
    expect(updateOf(w, { ...formOf(w), kind: "marketplace", marketplace: "Alibaba" })).toEqual({ kind: "marketplace", marketplace: "alibaba" });
  });

  it("shows the state, builds the intake URL and lists only the fields a lead has, as strings", () => {
    expect(stateOf({ enabled: true, archived_at: null })).toBe("active");
    expect(stateOf({ enabled: false, archived_at: null })).toBe("disabled");
    expect(stateOf({ enabled: true, archived_at: "2026-01-01T00:00:00Z" })).toBe("archived");
    expect(intakeUrl({ intake_path: "/lead-intake/lsk_abc" })).toMatch(/\/lead-intake\/lsk_abc$/);
    expect(leadEntries({ contact_name: "Omar", company: " ", email: null, message: "Need 2 FCL", verified: false, via: "intake" })).toEqual([
      { field: "contact_name", value: "Omar" },
      { field: "message", value: "Need 2 FCL" },
    ]);
  });
});

describe("lead sources http adapter", () => {
  it("calls each operation's contract path, If-Match on edit and no Idempotency-Key on create or rotate", async () => {
    setApiMode("http");
    const calls: { url: string; method: string; headers: Headers; body?: unknown }[] = [];
    const src = { id: "s1", version: 4 };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit = {}) => {
        const u = new URL(url, "http://x");
        calls.push({ url: u.pathname + u.search, method: init.method ?? "GET", headers: new Headers(init.headers), body: init.body ? JSON.parse(String(init.body)) : undefined });
        const isList = u.pathname.endsWith("/lead-sources") && (init.method ?? "GET") === "GET";
        const body = isList ? { items: [], next_cursor: null } : u.pathname.endsWith("/rotate-secret") ? { secret: "lss_new" } : { ...src, secret: "lss_test" };
        return new Response(JSON.stringify(body), { status: init.method === "POST" ? 201 : 200, headers: { "content-type": "application/json" } });
      }),
    );
    await leadSourcesHttp.list({ include_archived: true });
    await leadSourcesHttp.get("s1");
    await leadSourcesHttp.create(body({ name: "Site", kind: "website", field_map: { email: "email" } }));
    await leadSourcesHttp.update("s1", { enabled: false }, etagOf(src));
    await leadSourcesHttp.archive("s1");
    const rotated = await leadSourcesHttp.rotateSecret("s1");
    expect(calls.map((c) => `${c.method} ${c.url.replace(/^\/api\/v1/, "")}`)).toEqual([
      "GET /lead-sources?include_archived=true",
      "GET /lead-sources/s1",
      "POST /lead-sources",
      "PATCH /lead-sources/s1",
      "DELETE /lead-sources/s1",
      "POST /lead-sources/s1/rotate-secret",
    ]);
    expect(calls[2].headers.has("Idempotency-Key")).toBe(false);
    expect(calls[5].headers.has("Idempotency-Key")).toBe(false);
    expect(calls[3].headers.get("If-Match")).toBe(etagOf(src));
    expect(calls[3].body).toEqual({ enabled: false });
    expect(rotated).toEqual({ secret: "lss_new" });
  });
});

describe("lead sources mock adapter (ac5)", () => {
  it("registers all 6 operations", () => {
    for (const op of OPS) expect(hasMockOp(op), op).toBe(true);
    expect(leadSourcesApi).toBe(leadSourcesHttp);
  });

  it("lists synthetic sources, archived only when asked, never with a secret", async () => {
    const page = await callOp("list_lead_sources", { query: {} });
    expect(page.items.map((s) => s.name)).toEqual(expect.arrayContaining(["Website form", "IndiaMART", "Alibaba inquiries"]));
    expect(page.items.some((s) => s.archived_at)).toBe(false);
    const all = await callOp("list_lead_sources", { query: { include_archived: true } });
    expect(all.items.some((s) => s.archived_at)).toBe(true);
    for (const s of all.items) expect(s).not.toHaveProperty("secret");
  });

  it("returns the secret once and never stores it", async () => {
    const created = await leadSourcesMock.create(body({ name: "Trade show form", kind: "other", field_map: { email: "mail" } }));
    expect(created.secret).toMatch(/^lss_/);
    expect(created.intake_path).toMatch(/^\/lead-intake\/lsk_/);
    const again = await callOp("get_lead_source", { path: { source_id: created.id } });
    expect(again).not.toHaveProperty("secret");
    expect(JSON.stringify(leadSourcesTable.all())).not.toContain(created.secret);
    expect(JSON.stringify(mockAuditRows())).not.toContain(created.secret);
    const rotated = await leadSourcesMock.rotateSecret(created.id);
    expect(rotated.secret).not.toBe(created.secret);
    expect(JSON.stringify(leadSourcesTable.all())).not.toContain(rotated.secret);
  });

  it("applies the backend's rules: unique name, marketplace only on its kind, a mapped field, If-Match, archived is read-only", async () => {
    expect(await code(leadSourcesMock.create(body({ name: "website form", kind: "website", field_map: { email: "e" } })))).toBe("lead_source_name_taken");
    expect(await code(leadSourcesMock.create(body({ name: "X", kind: "website", marketplace: "alibaba", field_map: { email: "e" } })))).toBe("lead_marketplace_kind");
    expect(await status(leadSourcesMock.create(body({ name: "Y", kind: "website", field_map: {} })))).toBe(422);
    const w = await leadSourcesMock.get(WEBSITE);
    expect(await status(leadSourcesMock.update(WEBSITE, { enabled: false }, ""))).toBe(428);
    expect(await status(leadSourcesMock.update(WEBSITE, { enabled: false }, etagOf({ version: w.version + 5 })))).toBe(412);
    const saved = await leadSourcesMock.update(WEBSITE, { enabled: false }, etagOf(w));
    expect(saved).toMatchObject({ enabled: false, version: w.version + 1 });
    expect(await status(leadSourcesMock.update(ARCHIVED, { enabled: true }, etagOf(await leadSourcesMock.get(ARCHIVED))))).toBe(409);
    expect(await status(leadSourcesMock.rotateSecret(ARCHIVED))).toBe(409);
    const ar = await leadSourcesMock.archive(INDIAMART);
    expect(ar.archived_at).toBeTruthy();
  });

  it("lowercases and checks the marketplace code, and the default owner must be a member", async () => {
    const ok = await leadSourcesMock.create(body({ name: "Alibaba 2", kind: "marketplace", marketplace: " Alibaba ", field_map: { email: "e" } }));
    expect(ok.marketplace).toBe("alibaba");
    expect(await status(leadSourcesMock.create(body({ name: "Bad code", kind: "marketplace", marketplace: "Bad Code!", field_map: { email: "e" } })))).toBe(422);
    expect(await code(leadSourcesMock.create(body({ name: "Ghost owner", kind: "website", default_owner_id: "00000000-0000-4000-8000-00000000dead", field_map: { email: "e" } })))).toBe("lead_owner_not_member");
    const w = await leadSourcesMock.get(WEBSITE);
    expect(await code(leadSourcesMock.update(WEBSITE, { default_owner_id: "00000000-0000-4000-8000-00000000dead" }, etagOf(w)))).toBe("lead_owner_not_member");
    const member = DEMO_IDENTITIES.demo_sales.userId;
    expect((await leadSourcesMock.update(WEBSITE, { default_owner_id: member }, etagOf(w))).default_owner_id).toBe(member);
  });

  it("audits archiving as an archive and lists archived sources only with records:archived", async () => {
    await leadSourcesMock.archive(WEBSITE);
    expect(mockAuditRows().some((r) => r.action === "archive" && r.summary?.includes("Website form"))).toBe(true);
    setMockActor({ role: "operations" });
    expect(await status(leadSourcesMock.list({ include_archived: true }))).toBe(403);
    setMockActor(null);
  });

  it("needs settings:manage for everything, reads included", async () => {
    setCurrentDemo("demo_viewer");
    expect(await status(leadSourcesMock.list({}))).toBe(403);
    expect(await status(leadSourcesMock.get(WEBSITE))).toBe(403);
    expect(await status(leadSourcesMock.create(body({ name: "Z", kind: "website", field_map: { email: "e" } })))).toBe(403);
  });
});
