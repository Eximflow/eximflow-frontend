import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, apiErrorFrom, etagFor, setApiMode } from "@/lib/api/core";
import { codeConflictMessage, masterListsApi } from "../index";

interface Call {
  url: URL;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

/** Answers the queued responses in order (the last one repeats). */
function stub(...answers: { status?: number; body?: unknown }[]) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url: new URL(url), method: init.method ?? "GET", headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(init.body as string) : undefined });
      const a = answers[Math.min(calls.length - 1, answers.length - 1)] ?? {};
      const status = a.status ?? 200;
      return new Response(status === 204 ? null : JSON.stringify(a.body ?? {}), { status, headers: { "Content-Type": "application/json" } });
    }),
  );
  return calls;
}

const STANDARD = "That code is in the standard list already. Pick it there, or choose another code.";
const taken = { title: "Conflict", status: 409, detail: "Another unit in your list already uses the code BG50.", details: { code: "code_taken" } };
const standard = { title: "Conflict", status: 409, detail: "KGM is a standard unit code. Pick a code of your own.", details: { code: "code_is_standard" } };

beforeEach(() => setApiMode("http"));
afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
});

describe("master lists http adapter", () => {
  it("lists every page of a kind", async () => {
    const calls = stub({ body: { items: [{ id: "a" }], next_cursor: "c1" } }, { body: { items: [{ id: "b" }], next_cursor: null } });
    const page = await masterListsApi().list("ports");
    expect(page.items.map((i) => i.id)).toEqual(["a", "b"]);
    expect(page.next_cursor).toBeNull();
    expect(calls).toHaveLength(2);
    expect(calls[0].url.pathname).toBe("/api/v1/master-lists/ports");
    expect(Object.fromEntries(calls[0].url.searchParams)).toEqual({ limit: "200" });
    expect(Object.fromEntries(calls[1].url.searchParams)).toEqual({ limit: "200", cursor: "c1" });
    await masterListsApi().list("units", { include_archived: true });
    expect(Object.fromEntries(calls[2].url.searchParams)).toEqual({ limit: "200", include_archived: "true" });
  });

  it("sends Idempotency-Key on create and If-Match on edit and archive", async () => {
    const calls = stub({ status: 201, body: { id: "e1" } }, { body: { id: "e1" } }, { status: 204 });
    await masterListsApi().create("ports", { code: "INZAK", name: "Siding", country_code: "IN", place_kind: "terminal", nearest_port: "INHZA" }, { idempotencyKey: "idem-1" });
    expect(calls[0]).toMatchObject({ method: "POST", body: { code: "INZAK", nearest_port: "INHZA" } });
    expect(calls[0].url.pathname).toBe("/api/v1/master-lists/ports");
    expect(calls[0].headers["Idempotency-Key"]).toBe("idem-1");
    await masterListsApi().update("units", "e1", { name: "Bag" }, etagFor(3));
    expect(calls[1]).toMatchObject({ method: "PATCH", body: { name: "Bag" } });
    expect(calls[1].url.pathname).toBe("/api/v1/master-lists/units/e1");
    expect(calls[1].headers["If-Match"]).toBe('W/"3"');
    await expect(masterListsApi().archive("units", "e1", etagFor(4))).resolves.toBeUndefined();
    expect(calls[2]).toMatchObject({ method: "DELETE" });
    expect(calls[2].headers["If-Match"]).toBe('W/"4"');
  });

  it("restores", async () => {
    const calls = stub({ body: { id: "e1", archived_at: null } });
    await masterListsApi().restore("package_types", "e1");
    expect(calls[0].method).toBe("POST");
    expect(calls[0].url.pathname).toBe("/api/v1/master-lists/package_types/e1/restore");
  });

  it("maps code conflicts to the code field", () => {
    expect(codeConflictMessage(apiErrorFrom(standard), STANDARD)).toBe(STANDARD);
    expect(codeConflictMessage(apiErrorFrom(taken), STANDARD)).toBe(taken.detail);
    expect(codeConflictMessage(apiErrorFrom({ title: "Unprocessable", status: 422, errors: [{ loc: ["body", "code"], msg: "bad" }] }), STANDARD)).toBeUndefined();
    expect(codeConflictMessage(new Error("x"), STANDARD)).toBeUndefined();
  });

  it("surfaces 403 and 404 as their kinds", async () => {
    stub({ status: 403, body: { title: "Forbidden", status: 403 } });
    const forbidden = await masterListsApi().create("units", { code: "AB", name: "x" }).catch((e) => e);
    expect(forbidden).toBeInstanceOf(ApiError);
    expect(forbidden.kind).toBe("forbidden");
    stub({ status: 404, body: { title: "Not Found", status: 404 } });
    const missing = await masterListsApi().restore("units", "nope").catch((e) => e);
    expect(missing.kind).toBe("not_found");
  });
});
