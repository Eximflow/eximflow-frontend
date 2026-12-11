import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/core/errors";
import { setApiMode } from "@/lib/api/core/config";
import { setTokenSource } from "@/lib/auth/token";
import { DEMO_IDENTITIES, setCurrentDemo } from "@/lib/auth/demo";
import { sid } from "@/lib/api/sales/fixtures/directory";
import { resetSalesMock } from "@/lib/api/sales/mock/db";
import { defineMockOp } from "@/lib/api/core/ops";
import { memberFixtures } from "@/lib/api/members/fixtures";
import { PICKER_MEMBERS } from "@/lib/api/reference/fixtures";
import { canChangeOwner, ownerState } from "../logic";
import { enquiriesApi } from "../mock";

const ME = DEMO_IDENTITIES.demo_owner.userId;
const KIRAN = DEMO_IDENTITIES.demo_sales.userId;

async function fails(p: Promise<unknown>): Promise<ApiError> {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ApiError);
  return err as ApiError;
}

beforeEach(() => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  resetSalesMock();
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
});

describe("enquiries mock: owner", () => {
  it("mock_filters_by_owner", async () => {
    const all = await enquiriesApi.list({});
    const mine = await enquiriesApi.list({ owner: "me" });
    expect(mine.items.length).toBeGreaterThan(0);
    expect(mine.items.length).toBeLessThan(all.items.length);
    expect(mine.items.every((r) => r.owner_user_id === ME && r.owner_name === "Asha Mehta")).toBe(true);

    const none = await enquiriesApi.list({ owner: "none" });
    expect(none.items.length).toBeGreaterThan(0);
    expect(none.items.every((r) => r.owner_user_id === null && r.owner_name === null)).toBe(true);

    const kiran = await enquiriesApi.list({ owner: KIRAN });
    expect(kiran.items.length).toBeGreaterThan(0);
    expect(kiran.items.every((r) => r.owner_user_id === KIRAN)).toBe(true);
    expect(mine.items.length + none.items.length + kiran.items.length).toBeLessThan(all.items.length + 1);

    // The board counts only matching rows.
    const board = await enquiriesApi.board({ group_by: "stage", owner: "none" });
    expect(board.groups.reduce((n, g) => n + g.count, 0)).toBe(none.items.length);
    const mineBoard = await enquiriesApi.board({ group_by: "stage", owner: "me" });
    expect(mineBoard.groups.reduce((n, g) => n + g.count, 0)).toBe(mine.items.length);

    // Malformed → 422.
    expect((await fails(enquiriesApi.list({ owner: "nobody" }))).status).toBe(422);
  });

  it("'me' follows who is signed in", async () => {
    setCurrentDemo("demo_sales");
    resetSalesMock();
    const mine = await enquiriesApi.list({ owner: "me" });
    expect(mine.items.length).toBeGreaterThan(0);
    expect(mine.items.every((r) => r.owner_user_id === KIRAN)).toBe(true);
  });

  it("creates owned by the creating person unless told otherwise", async () => {
    const base = { customer_id: sid("c", 1), lines: [{ description: "Bowls", quantity: "10", unit: "pcs" }] };
    const def = await enquiriesApi.create(base as never);
    expect([def.owner_user_id, def.owner_name]).toEqual([ME, "Asha Mehta"]);
    const other = await enquiriesApi.create({ ...base, owner_user_id: KIRAN } as never);
    expect(other.owner_name).toBe("Kiran Shah");
    const none = await enquiriesApi.create({ ...base, owner_user_id: null } as never);
    expect([none.owner_user_id, none.owner_name]).toEqual([null, null]);
    const err = await fails(enquiriesApi.create({ ...base, owner_user_id: sid("u", 99) } as never));
    expect([err.status, err.code]).toEqual([422, "owner_not_member"]);
  });

  it("changes the owner with If-Match, in every status but archived", async () => {
    const won = (await enquiriesApi.list({})).items.find((r) => r.status === "won")!;
    // A won enquiry is closed to other edits, but its owner can change.
    const wonSaved = await enquiriesApi.update(won.id, { owner_user_id: KIRAN }, won.version);
    expect(wonSaved.owner_name).toBe("Kiran Shah");
    expect((await fails(enquiriesApi.update(won.id, { notes: "x" }, wonSaved.version))).status).toBe(409);
    const lost = (await enquiriesApi.list({})).items.find((r) => r.status === "lost")!;
    const saved = await enquiriesApi.update(lost.id, { owner_user_id: KIRAN }, lost.version);
    expect([saved.owner_user_id, saved.owner_name, saved.version]).toEqual([KIRAN, "Kiran Shah", lost.version + 1]);
    // Clearing sends null.
    const cleared = await enquiriesApi.update(lost.id, { owner_user_id: null }, saved.version);
    expect([cleared.owner_user_id, cleared.owner_name]).toEqual([null, null]);
    // A stale version is a 412; a non-member a 422.
    expect((await fails(enquiriesApi.update(lost.id, { owner_user_id: ME }, lost.version))).status).toBe(412);
    const notMember = await fails(enquiriesApi.update(lost.id, { owner_user_id: sid("u", 99) }, cleared.version));
    expect([notMember.status, notMember.code]).toEqual([422, "owner_not_member"]);
  });

  it("refuses an owner change on an archived enquiry", async () => {
    const r = (await enquiriesApi.list({})).items.find((x) => x.status === "new")!;
    await enquiriesApi.archive(r.id, r.version);
    const err = await fails(enquiriesApi.update(r.id, { owner_user_id: KIRAN }, r.version + 1));
    expect(err.kind).toBe("archived");
  });
});

describe("enquiries mock: owner roster", () => {
  it("filters by any member id the pickers use, and refuses ids that are no member", async () => {
    const picker = PICKER_MEMBERS[1].user_id; // a picker id (not a uuid)
    const r = (await enquiriesApi.list({})).items[0];
    await enquiriesApi.update(r.id, { owner_user_id: picker }, r.version);
    const mine = await enquiriesApi.list({ owner: picker });
    expect(mine.items.map((x) => x.id)).toEqual([r.id]);
    expect((await enquiriesApi.board({ group_by: "stage", owner: picker })).groups.reduce((n, g) => n + g.count, 0)).toBe(1);
    const err = await fails(enquiriesApi.list({ owner: "usr_nobody" }));
    expect(err.status).toBe(422);
  });

  it("refuses a disabled member as owner", async () => {
    const disabled = memberFixtures().find((m) => m.status === "disabled")!;
    const r = (await enquiriesApi.list({})).items[0];
    const err = await fails(enquiriesApi.update(r.id, { owner_user_id: disabled.user_id }, r.version));
    expect([err.status, err.code]).toEqual([422, "owner_not_member"]);
  });
});

describe("enquiries owner logic", () => {
  it("reads a row's owner as member, unassigned or former", () => {
    expect(ownerState({ owner_user_id: ME, owner_name: "Asha Mehta" })).toEqual({ kind: "member", name: "Asha Mehta" });
    expect(ownerState({ owner_user_id: null, owner_name: null })).toEqual({ kind: "unassigned", name: null });
    expect(ownerState({})).toEqual({ kind: "unassigned", name: null });
    expect(ownerState({ owner_user_id: ME, owner_name: null })).toEqual({ kind: "former", name: null });
  });

  it("lets the owner change unless archived or read-only", () => {
    expect(canChangeOwner({ archived_at: null }, true)).toBe(true);
    expect(canChangeOwner({ archived_at: "2026-12-01T00:00:00Z" }, true)).toBe(false);
    expect(canChangeOwner({}, false)).toBe(false);
  });
});

describe("enquiries http adapter: owner", () => {
  let release: () => void;
  beforeEach(() => {
    setApiMode("http");
    release = setTokenSource(async () => "test-token");
  });
  afterEach(() => {
    release();
    vi.unstubAllGlobals();
  });

  it("sends owner on the list and the board, and an owner-only PATCH with If-Match", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(JSON.stringify({ items: [], groups: [], next_cursor: null }), { status: 200, headers: { "Content-Type": "application/json" } });
      }),
    );
    await enquiriesApi.list({ owner: "me", status: ["new"], limit: 50 });
    await enquiriesApi.list({ owner: "none" });
    await enquiriesApi.list({ owner: KIRAN });
    await enquiriesApi.board({ group_by: "stage", owner: "me" });
    const q = (i: number) => new URL(calls[i].url).searchParams;
    expect(q(0).get("owner")).toBe("me");
    expect(q(1).get("owner")).toBe("none");
    expect(q(2).get("owner")).toBe(KIRAN);
    expect([q(3).get("owner"), q(3).get("group_by")]).toEqual(["me", "stage"]);

    await enquiriesApi.update("req-1", { owner_user_id: null }, 4);
    const patch = calls[4];
    expect(patch.init.method).toBe("PATCH");
    expect(new Headers(patch.init.headers).get("If-Match")).toBe('W/"4"');
    expect(JSON.parse(patch.init.body as string)).toEqual({ owner_user_id: null });
  });
});

describe("enquiries mock: the live members list wins", () => {
  it("uses list_members when a mock is loaded: a member it lists as disabled, or doesn't list, is refused", async () => {
    const live = [
      { user_id: KIRAN, full_name: "Kiran Shah", status: "active" },
      { user_id: DEMO_IDENTITIES.demo_ops.userId, full_name: "Priya Nair", status: "disabled" },
    ];
    defineMockOp("list_members", () => Promise.resolve(live as never));
    const r = (await enquiriesApi.list({})).items[0];
    const ok = await enquiriesApi.update(r.id, { owner_user_id: KIRAN }, r.version);
    expect(ok.owner_name).toBe("Kiran Shah");
    const disabled = await fails(enquiriesApi.update(r.id, { owner_user_id: DEMO_IDENTITIES.demo_ops.userId }, ok.version));
    expect(disabled.code).toBe("owner_not_member");
    // In the static lists, but not in the live one.
    const notListed = await fails(enquiriesApi.update(r.id, { owner_user_id: PICKER_MEMBERS[0].user_id }, ok.version));
    expect(notListed.code).toBe("owner_not_member");
  });
});
