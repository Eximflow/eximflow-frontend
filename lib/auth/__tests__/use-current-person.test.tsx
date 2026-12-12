import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { setApiMode } from "@/lib/api/core";
import { callOp } from "@/lib/api/core/ops";
import "@/lib/api/comments";
import "@/lib/api/tasks";
import { DEMO_IDENTITIES } from "@/lib/auth/demo";
import { resetShipmentsMock, shipmentsApi } from "@/lib/api/shipments/legacy";
import { setCurrentDemo } from "@/lib/auth/demo";
import { demoPerson, initialsOf } from "@/lib/auth/demo-person";
import { useCurrentPerson } from "../use-current-person";
import { dayKey, timeLabel } from "@/lib/api/shipments/legacy/logic";
import { resetLocaleContext, setLocaleContext } from "@/lib/locale-context";

function wrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return Wrapper;
}

afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  resetLocaleContext();
  vi.unstubAllGlobals();
});

describe("useCurrentPerson", () => {
  it("derives initials from the name", () => {
    expect(initialsOf("Ana Souza")).toBe("AS");
    expect(initialsOf("Cher")).toBe("C");
    expect(initialsOf("  maria de la cruz ")).toBe("MC");
  });

  it("ac5_null_while_me_is_loading", () => {
    setApiMode("http");
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    const { result } = renderHook(() => useCurrentPerson(), { wrapper: wrapper() });
    expect(result.current).toBeNull();
  });

  it("ac2_http_mode_reads_id_name_initials_and_zone_from_me", async () => {
    setApiMode("http");
    const me = {
      user_id: "u_123",
      full_name: "Ana Souza",
      email: "ana@example.test",
      role: "owner",
      permissions: [],
      has_signature: false,
      tenant: { timezone: "America/Sao_Paulo" },
    };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(me), { status: 200, headers: { "content-type": "application/json" } })));
    const { result } = renderHook(() => useCurrentPerson(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current).toEqual({ id: "u_123", name: "Ana Souza", initials: "AS", timeZone: "America/Sao_Paulo" });
  });

  it("ac6_mock_mode_me_is_the_demo_sessions_person", async () => {
    setCurrentDemo("demo_finance");
    const { result } = renderHook(() => useCurrentPerson(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current?.name).toBe("Meera Iyer");
    expect(result.current?.initials).toBe("MI");
    expect(demoPerson()).toMatchObject({ id: result.current?.id, name: "Meera Iyer", initials: "MI" });
  });

  it("ac4_legacy_shipments_calendar_uses_the_tenant_zone", () => {
    // 2026-12-01 17:30 UTC is 01:30 on 2 Dec in Hong Kong (UTC+8) but 23:00 on 1 Dec in Kolkata (UTC+5:30).
    const at = "2026-12-01T17:30:00Z";
    setLocaleContext({ timeZone: "Asia/Hong_Kong", workspaceTimeZone: "Asia/Hong_Kong" });
    expect(dayKey(at)).toBe("2026-12-02");
    expect(timeLabel(at)).toBe("01:30");
    setLocaleContext({ timeZone: "Asia/Kolkata", workspaceTimeZone: "Asia/Kolkata" });
    expect(dayKey(at)).toBe("2026-12-01");
    expect(timeLabel(at)).toBe("23:00");
  });

  it("ac6_mock_writes_name_the_demo_person", async () => {
    setApiMode("mock");
    setCurrentDemo("demo_finance");
    const id = DEMO_IDENTITIES.demo_finance.userId;
    const comment = await callOp("create_comment", { body: { subject_type: "shipment", subject_id: "EXP-0418", body: "Checked" } } as never);
    expect((comment as { author_id: string }).author_id).toBe(id);
    const task = await callOp("create_task", { body: { subject_type: "shipment", subject_id: "EXP-0418", title: "Chase the bank" } } as never);
    expect(task).toMatchObject({ created_by: id, assignee_user_id: id });
  });

  it("ac6_legacy_board_mine_and_create_follow_the_demo_person", async () => {
    setApiMode("mock");
    resetShipmentsMock();
    // Asha Mehta ("AM") must not inherit Anita Mehta's shipments; Rahul Desai ("RD") is not a fixed fallback person.
    for (const subject of ["demo_owner", "demo_ops2"] as const) {
      setCurrentDemo(subject);
      const before = await shipmentsApi.list({ view: "mine" }, "stage");
      expect(before.total).toBe(0);
      const input = { customer: "Test Buyer", cargo: "Tea", cargo_class: "Food", pol: "INNSA", pod: "DEHAM", incoterm: "FOB", payment_terms: "CAD" };
      const created = await shipmentsApi.create(input as never);
      expect(created.owner.name).toBe(DEMO_IDENTITIES[subject].name);
      const after = await shipmentsApi.list({ view: "mine" }, "stage");
      expect(after.total).toBe(1);
    }
  });
});
