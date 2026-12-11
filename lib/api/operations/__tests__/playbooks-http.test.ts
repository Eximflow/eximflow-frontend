import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, ConflictError, etagFor, setApiMode } from "@/lib/api/core";
import { operationsApi } from "..";

interface Call {
  url: string;
  method: string;
  headers: Headers;
  body: unknown;
}

type Reply = { status?: number; body?: unknown; problem?: boolean };

function stubFetch(respond: (c: Call) => Reply) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const call: Call = { url, method: init.method ?? "GET", headers: new Headers(init.headers), body: init.body ? JSON.parse(String(init.body)) : undefined };
      calls.push(call);
      const r = respond(call);
      const status = r.status ?? (r.body === undefined ? 204 : 200);
      return new Response(r.body === undefined ? null : JSON.stringify(r.body), { status, headers: { "Content-Type": r.problem ? "application/problem+json" : "application/json" } });
    }),
  );
  return calls;
}

const route = (c: Call) => {
  const u = new URL(c.url);
  return `${c.method} ${u.pathname.replace(/^\/api\/v1/, "")}`;
};

const pb = (id: string, name: string) => ({ id, name, description: null, applies_to: null, steps: [], version: 3, archived_at: null, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" });

beforeEach(() => setApiMode("http"));
afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
});

describe("playbooks on the real API", () => {
  it("ac1_lists_all_pages", async () => {
    const calls = stubFetch((c) => {
      const cursor = new URL(c.url).searchParams.get("cursor");
      if (!cursor) return { body: { items: [pb("p1", "A"), pb("p2", "B")], next_cursor: "c2" } };
      if (cursor === "c2") return { body: { items: [pb("p3", "C")], next_cursor: null } };
      return { status: 500 };
    });
    const r = await operationsApi.listPlaybooks({ include_archived: true });
    expect(r.items.map((p) => p.id)).toEqual(["p1", "p2", "p3"]);
    expect(Object.keys(r)).toEqual(["items"]);
    expect(calls.map(route)).toEqual(["GET /playbooks", "GET /playbooks"]);
    expect(new URL(calls[0].url).searchParams.get("include_archived")).toBe("true");
    expect(new URL(calls[1].url).searchParams.get("cursor")).toBe("c2");
  });

  it("ac1_stops_when_the_server_repeats_a_cursor", async () => {
    const calls = stubFetch(() => ({ body: { items: [pb("p1", "A")], next_cursor: "same" } }));
    const r = await operationsApi.listPlaybooks();
    expect(calls.length).toBeLessThanOrEqual(3);
    expect(r.items.length).toBeGreaterThan(0);
  });

  it("ac2_writes_send_if_match_and_idempotency", async () => {
    const calls = stubFetch((c) => (c.method === "DELETE" ? {} : { body: pb("p1", "A") }));
    const step = { title: "VGM", anchor: "vgm_cutoff" as const, offset_days: -1, at_hour: 10, priority: "normal" as const, assignee: "owner", checklist: [] };
    await operationsApi.createPlaybook({ name: "A", steps: [step] }, { idempotencyKey: "k-create" });
    await operationsApi.updatePlaybook("p1", { name: "B", steps: [{ ...step, id: "s1" }] }, etagFor(3));
    await operationsApi.archivePlaybook("p1", etagFor(4));
    expect(calls.map(route)).toEqual(["POST /playbooks", "PATCH /playbooks/p1", "DELETE /playbooks/p1"]);
    expect(calls[0].headers.get("Idempotency-Key")).toBe("k-create");
    expect(calls[1].headers.get("If-Match")).toBe('W/"3"');
    expect(calls[2].headers.get("If-Match")).toBe('W/"4"');
    expect((calls[1].body as { steps: { id: string }[] }).steps[0].id).toBe("s1");
  });

  it("ac3_maps_409_and_412", async () => {
    stubFetch((c) =>
      c.method === "POST"
        ? { status: 409, problem: true, body: { title: "Conflict", status: 409, details: { code: "playbook_name_taken" }, detail: "A playbook with this name exists." } }
        : { status: 412, problem: true, body: { title: "Precondition Failed", status: 412, details: { current_version: 5 } } },
    );
    const dup = await operationsApi.createPlaybook({ name: "A", steps: [] }, { idempotencyKey: "k" }).catch((e) => e);
    expect(dup).toBeInstanceOf(ApiError);
    expect(dup.status).toBe(409);
    expect(dup.code).toBe("playbook_name_taken");
    const stale = await operationsApi.updatePlaybook("p1", { name: "B" }, etagFor(3)).catch((e) => e);
    expect(stale).toBeInstanceOf(ConflictError);
    expect(stale.serverVersion).toBe(5);
  });

  it("ac4_apply_result", async () => {
    const calls = stubFetch(() => ({ body: { created: [], skipped: [{ step_id: "s2", reason: "anchor_unknown" }, { step_id: "s3", reason: "already_applied" }] } }));
    const r = await operationsApi.applyPlaybook("sh1", "p1", { idempotencyKey: "k-apply" });
    expect(route(calls[0])).toBe("POST /shipments/sh1/playbooks/p1/apply");
    expect(calls[0].headers.get("Idempotency-Key")).toBe("k-apply");
    expect(r.skipped.map((s) => s.reason)).toEqual(["anchor_unknown", "already_applied"]);
  });
});
