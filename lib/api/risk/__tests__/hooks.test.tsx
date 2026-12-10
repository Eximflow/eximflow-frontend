import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { ApiError, setApiMode } from "@/lib/api/core";
import { keysForEvent } from "@/lib/api/stream";
import { PARTIES } from "../mock/world";
import { resetRiskMock, riskEventKeys, riskKeys, setRiskMockActor, useDecideMatch, usePartyScreenings, useDeclaration, usePolicies, useRunScreening, useScreening, useScreenings, useTransitionDeclaration } from "../index";
import { declarationsSeed, policiesSeed } from "../mock/fixtures";
import type { InsuranceDeclaration, ScreeningDetail } from "../types";

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { client, wrapper };
}

beforeEach(() => {
  resetRiskMock();
  setRiskMockActor(null);
  setApiMode("mock");
});
afterEach(() => {
  setApiMode(null);
  setRiskMockActor(null);
});

describe("risk hooks", () => {
  it("deciding a match updates the open screening and the log's counts", async () => {
    const { wrapper } = setup();
    const { result } = renderHook(() => useScreenings({ unresolved: true, party_id: PARTIES.noor.id }), { wrapper });
    await waitFor(() => expect(result.current.items).toHaveLength(1));
    const sid = result.current.items[0].id;
    const view = renderHook(() => ({ s: useScreening(sid), decide: useDecideMatch(sid) }), { wrapper });
    await waitFor(() => expect(view.result.current.s.data).toBeDefined());
    const m = view.result.current.s.data!.matches.find((x) => x.status === "pending")!;
    await act(async () => {
      await view.result.current.decide.mutateAsync({ matchId: m.id, version: m.version, body: { decision: "cleared", reason: "Different free-zone licence and owners." } });
    });
    await waitFor(() => expect(view.result.current.s.data?.pending_count).toBe(0));
    await waitFor(() => expect(result.current.items).toHaveLength(0));
  });

  it("a refused decision rolls back", async () => {
    setRiskMockActor("demo_ops");
    const { wrapper, client } = setup();
    const list = renderHook(() => useScreenings({ unresolved: true, party_id: PARTIES.baltic.id }), { wrapper });
    await waitFor(() => expect(list.result.current.items).toHaveLength(1));
    const sid = list.result.current.items[0].id;
    const view = renderHook(() => ({ s: useScreening(sid), decide: useDecideMatch(sid) }), { wrapper });
    await waitFor(() => expect(view.result.current.s.data).toBeDefined());
    const m = view.result.current.s.data!.matches[0];
    let err: unknown;
    await act(async () => {
      err = await view.result.current.decide.mutateAsync({ matchId: m.id, version: m.version, body: { decision: "confirmed", reason: "Same former name." } }).catch((e: unknown) => e);
    });
    expect((err as ApiError).kind).toBe("forbidden");
    expect(client.getQueryData<ScreeningDetail>(riskKeys.screening(sid))?.matches[0].status).toBe("pending");
  });

  it("AC4: screen now caches the result and the party's tab lists it first; declarations move optimistically", async () => {
    const { wrapper, client } = setup();
    const tab = renderHook(() => usePartyScreenings(PARTIES.caspian.id), { wrapper });
    await waitFor(() => expect(tab.result.current.items.length).toBeGreaterThan(0));
    const run = renderHook(() => useRunScreening(), { wrapper });
    let id = "";
    await act(async () => {
      id = (await run.result.current.mutateAsync({ partyId: PARTIES.caspian.id })).id;
    });
    expect(client.getQueryData<ScreeningDetail>(riskKeys.screening(id))?.party_id).toBe(PARTIES.caspian.id);
    await waitFor(() => expect(tab.result.current.items[0]?.id).toBe(id));

    const draft = declarationsSeed(policiesSeed()).find((d) => d.status === "draft")!;
    const d = renderHook(() => ({ d: useDeclaration(draft.id), move: useTransitionDeclaration(draft.id), p: usePolicies() }), { wrapper });
    await waitFor(() => expect(d.result.current.d.data).toBeDefined());
    await act(async () => {
      await d.result.current.move.mutateAsync({ body: { to: "declared" }, version: d.result.current.d.data!.version });
    });
    expect(client.getQueryData<InsuranceDeclaration>(riskKeys.declaration(draft.id))?.status).toBe("declared");
  });

  it("live events reach the log, the party and the policy", () => {
    expect(riskEventKeys({ type: "screening_match.decided", subject_id: "m", payload: { party_id: "p1" } })).toEqual([["screenings"], ["parties", "detail", "p1", "screenings"], ["parties", "detail", "p1"]]);
    expect(riskEventKeys({ type: "insurance_declaration.declared", subject_id: "d", payload: { policy_id: "pol", shipment_id: "s" } })).toEqual([["insurance-declarations"], ["insurance-policies", "detail", "pol"], ["shipments", "detail", "s"]]);
    expect(keysForEvent({ id: "1", type: "screening.completed", subject_type: "screening", subject_id: "x", payload: { party_id: "p2" } })).toContainEqual(["parties", "detail", "p2", "screenings"]);
  });
});
