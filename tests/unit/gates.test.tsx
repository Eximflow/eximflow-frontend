import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { callOp } from "@/lib/api/core/ops";
import { setApiMode } from "@/lib/api/core/config";
import { resetMockGates, setMockWorkspaceAi, useAiFeature, useMe, usePreferences } from "@/lib/api/me";
import { act } from "@testing-library/react";
import { vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }) }));
import { setCurrentDemo } from "@/lib/auth/demo";
import { Can, can, canRevealBank, canSeeCosts, PERMISSIONS, ROLE_PERMISSIONS, usePermission } from "@/lib/permissions";
import { packCodeFor, packTerm, registrationFields } from "@/lib/packs";
import { mockRegistrationTypes } from "@/lib/api/me/packs-fixtures";

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  resetMockGates();
  setCurrentDemo(null);
  setApiMode(null);
});

describe("permissions", () => {
  it("mirror the backend's role map", () => {
    expect(ROLE_PERMISSIONS.owner).toHaveLength(PERMISSIONS.length);
    expect(ROLE_PERMISSIONS.admin).not.toContain("finance:write");
    expect(ROLE_PERMISSIONS.admin).not.toContain("bank:reveal");
    expect(ROLE_PERMISSIONS.viewer).toEqual(["tenant:read", "master:read", "trade:read"]);
    expect(ROLE_PERMISSIONS.purchasing).toContain("bank:write");
    expect(ROLE_PERMISSIONS.finance).toContain("bank:verify");
    expect(ROLE_PERMISSIONS.sales).toEqual(ROLE_PERMISSIONS.operations);
  });
  it("answer cost and bank visibility like the backend", () => {
    expect(canSeeCosts(ROLE_PERMISSIONS.viewer)).toBe(false);
    expect(canSeeCosts(ROLE_PERMISSIONS.sales)).toBe(true);
    expect(canSeeCosts(ROLE_PERMISSIONS.finance)).toBe(true);
    expect(canRevealBank(ROLE_PERMISSIONS.admin)).toBe(false);
    expect(canRevealBank(ROLE_PERMISSIONS.finance)).toBe(true);
    expect(can(undefined, "trade:read")).toBe(false);
  });
  it("gate UI with <Can> and usePermission for the signed-in role", async () => {
    setCurrentDemo("demo_viewer");
    render(
      <Can permission="master:write" fallback={<p>Read only</p>}>
        <button type="button">Edit party</button>
      </Can>,
      { wrapper },
    );
    expect(await screen.findByText("Read only")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit party" })).toBeNull();

    const { result } = renderHook(() => usePermission("trade:read"), { wrapper });
    await waitFor(() => expect(result.current).toBe(true));
  });
});

describe("/me in mock mode", () => {
  it("answers as the signed-in demo person", async () => {
    setCurrentDemo("demo_finance");
    const me = await callOp("me");
    expect(me.full_name).toBe("Meera Iyer");
    expect(me.role).toBe("finance");
    expect(me.permissions).toContain("finance:write");
    expect(me.tenant.name).toBe("Meridian Exports");
  });
  it("refuses with 401 when nobody is signed in", async () => {
    setCurrentDemo(null);
    await expect(callOp("me")).rejects.toMatchObject({ status: 401, kind: "unauthenticated" });
  });
  it("saves profile changes", async () => {
    await callOp("update_me", { body: { timezone: "Europe/Berlin", language: "de" } });
    const me = await callOp("me");
    expect(me.timezone).toBe("Europe/Berlin");
    expect(me.language).toBe("de");
  });
  it("lists workspaces with the current one marked", async () => {
    const ws = await callOp("list_my_workspaces");
    expect(ws.map((w) => w.name)).toEqual(["Meridian Exports", "Nordhafen Handel", "Harbourline Trading", "Lakeshore Industrial Supply", "Gulfgate General Trading"]);
    expect(ws[0].is_current).toBe(true);
  });
  it("loads through useMe", async () => {
    const { result } = renderHook(() => useMe(), { wrapper });
    await waitFor(() => expect(result.current.data?.full_name).toBe("Asha Mehta"));
  });
});

describe("AI features", () => {
  it("are on by default and gate per feature", async () => {
    const { result } = renderHook(() => useAiFeature("document_check"), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.enabled).toBe(true);
    expect(result.current.manual).toMatch(/Document review/);
  });
  it("switch off workspace-wide with a reason", async () => {
    setMockWorkspaceAi(false);
    const { result } = renderHook(() => useAiFeature("purser"), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.enabled).toBe(false);
    expect(result.current.reason).toBe("AI is off for this workspace");
  });
  it("switch one feature off (admins only)", async () => {
    const res = await callOp("set_ai_feature", { path: { key: "follow_ups" }, body: { enabled: false } });
    expect(res.features.find((f) => f.key === "follow_ups")?.enabled).toBe(false);
    setCurrentDemo("demo_ops");
    await expect(callOp("set_ai_feature", { path: { key: "follow_ups" }, body: { enabled: true } })).rejects.toMatchObject({ status: 403 });
  });
});

describe("country packs", () => {
  it("list the home and enabled packs", async () => {
    const packs = await callOp("list_country_packs");
    expect(packs.home).toBe("IN");
    expect(packs.enabled).toEqual(expect.arrayContaining(["IN", "US", "EU"]));
    const eu = await callOp("get_country_pack", { path: { code: "EU" } });
    expect(eu.tax_ids.map((t) => t.code)).toContain("EORI");
  });
  it("name things the way each pack does", async () => {
    expect(packTerm("IN", "exportDeclaration")).toBe("Shipping bill");
    expect(packTerm("US", "exportDeclaration")).toBe("EEI");
    expect(packTerm("DE", "exportDeclaration")).toBe("Export declaration (MRN)");
    expect(packTerm("BR", "exportDeclaration")).toBe("DU-E");
    expect(packTerm("GB", "exportDeclaration")).toBe("Export declaration (CDS)");
    expect(packTerm("KE", "taxId")).toBe("KRA PIN");
    expect(packTerm("AR", "exportDeclaration")).toBe("Export declaration");
    expect(packCodeFor("fr")).toBe("EU");
    const india = await callOp("get_country_pack", { path: { code: "IN" } });
    expect(packTerm("IN", "proceedsCertificate", india)).toBe("e-BRC");
  });
  it("turn registration types into PackForm fields", () => {
    const fields = registrationFields(mockRegistrationTypes("IN"), { required: ["IEC"] });
    const iec = fields.find((f) => f.key === "IEC");
    expect(iec).toMatchObject({ required: true, onTradeDocuments: true });
    expect(fields.find((f) => f.key === "AD_CODE")?.multiple).toBe(true);
    expect(fields.some((f) => f.key === "LUT.expires_on" && f.kind === "date")).toBe(true);
    expect(registrationFields(mockRegistrationTypes("DE")).map((f) => f.key)).toContain("EORI");
  });
});

describe("preferences", () => {
  it("combine theme, density, language and zones, and save the time zone to the profile", async () => {
    const { result } = renderHook(() => usePreferences(), { wrapper });
    await waitFor(() => expect(result.current.prefs.formatLocale).toBe("en-IN"));
    expect(result.current.prefs).toMatchObject({ theme: "system", density: "comfortable", locale: "en", timeZone: "Asia/Kolkata", baseCurrency: "INR" });
    act(() => result.current.setTimeZone("America/Sao_Paulo"));
    await waitFor(() => expect(result.current.prefs.timeZone).toBe("America/Sao_Paulo"));
  });
});
