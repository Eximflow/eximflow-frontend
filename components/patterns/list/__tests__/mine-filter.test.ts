import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";

const person = vi.hoisted(() => ({ current: null as { id: string; name: string; initials: string; timeZone: string } | null }));
vi.mock("@/lib/auth/use-current-person", () => ({ useCurrentPerson: () => person.current }));
vi.mock("next/navigation", () => ({ usePathname: () => "/x", useSearchParams: () => new URLSearchParams("qf=mine") }));

import { useListState, type QuickFilter } from "../url-state";
import type { FilterField } from "../filters";

interface Row {
  id: string;
  owner: string;
}
const rows: Row[] = [
  { id: "a", owner: "u_123" },
  { id: "b", owner: "usr_demo_priya" },
  { id: "c", owner: "u_999" },
];
const fields: FilterField<Row>[] = [{ id: "owner", label: "Owner", type: "user", value: (r) => r.owner }];
const quickFilters: QuickFilter[] = [{ id: "mine", label: "Mine", clauses: [{ field: "owner", op: "in", values: ["me"] }] }];

const run = () => renderHook(() => useListState<Row>({ page: "t", fields, quickFilters })).result.current.apply(rows).map((r) => r.id);

describe("Mine filter uses the signed-in person", () => {
  beforeEach(() => {
    person.current = null;
  });

  it("ac2_me_matches_rows_owned_by_the_signed_in_person_only", () => {
    person.current = { id: "u_123", name: "Ana Souza", initials: "AS", timeZone: "America/Sao_Paulo" };
    expect(run()).toEqual(["a"]);
  });

  it("ac5_while_me_is_loading_mine_matches_nothing", () => {
    expect(run()).toEqual([]);
  });
});
