/** #60: demo sign-in works for every demo workspace (per-workspace subject prefixes). */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, useContext } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { SessionContext, type SessionValue } from "../session-context";
import { DemoSession } from "../demo-session";
import { subjectOfToken } from "../demo";
import { getAccessToken } from "../token";
import { readCookie } from "@/lib/theme/config";
import { mockMe } from "@/lib/api/me/mock";
import { DEMO_WORKSPACES, currentDemo, setCurrentDemo } from "../demo";
import { DEMO_SUBJECTS, fakeSubject, resolveDemoSubject } from "../demo-subjects";
import { demoToken } from "../token";

afterEach(() => {
  setCurrentDemo(null);
  document.cookie.split(";").forEach((c) => (document.cookie = `${c.split("=")[0]!.trim()}=; path=/; max-age=0`));
});

function mount(initial?: { subject: null; org: string | null }) {
  let ctx: SessionValue | null = null;
  const Probe = () => ((ctx = useContext(SessionContext)), null);
  render(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(DemoSession, { initial } as { initial: undefined; children: never }, createElement(Probe))));
  return () => ctx!;
}

describe("demo workspaces (#60)", () => {
  it("ac1_eu_prefix: Nordhafen owner signs in as demo_eu_owner", () => {
    expect(demoToken("demo_owner", "org_demo_nordhafen")).toBe("fake:org_demo_nordhafen:demo_eu_owner");
    expect(demoToken("demo_ops", "org_demo_nordhafen")).toBe("fake:org_demo_nordhafen:demo_eu_ops");
    // Meridian keeps its plain prefix.
    expect(demoToken("demo_ops2")).toBe("fake:org_demo_meridian:demo_ops2");
    setCurrentDemo("demo_owner", "org_demo_nordhafen");
    expect(currentDemo()?.token).toBe("fake:org_demo_nordhafen:demo_eu_owner");
  });

  it("ac2_fallback_to_owner: a person absent from the workspace becomes its owner", () => {
    expect(resolveDemoSubject("demo_sales", "org_demo_lakeshore")).toEqual({ subject: "demo_owner", fellBack: true });
    expect(resolveDemoSubject("demo_finance", "org_demo_lakeshore")).toEqual({ subject: "demo_finance", fellBack: false });
    expect(demoToken("demo_sales", "org_demo_lakeshore")).toBe("fake:org_demo_lakeshore:demo_us_owner");
    expect(demoToken("demo_finance", "org_demo_gulfgate")).toBe("fake:org_demo_gulfgate:demo_ae_finance");
    expect(demoToken("demo_ops", "org_demo_harbourline")).toBe("fake:org_demo_harbourline:demo_hk_ops");
    expect(fakeSubject("demo_viewer", "org_demo_nordhafen")).toBe("demo_eu_owner");
  });

  it("ac3_five_workspaces: five workspaces, each with a prefix and people", () => {
    expect(DEMO_WORKSPACES.map((w) => w.org)).toEqual(["org_demo_meridian", "org_demo_nordhafen", "org_demo_harbourline", "org_demo_lakeshore", "org_demo_gulfgate"]);
    expect(DEMO_WORKSPACES.map((w) => w.prefix)).toEqual(["demo_", "demo_eu_", "demo_hk_", "demo_us_", "demo_ae_"]);
    expect(DEMO_WORKSPACES[0].people).toEqual(["owner", "admin", "ops", "ops2", "sales", "purchasing", "finance", "viewer"]);
    expect(DEMO_WORKSPACES[1].people).toEqual(["owner", "ops"]);
    for (const w of DEMO_WORKSPACES.slice(2)) expect(w.people).toEqual(["owner", "ops", "finance"]);
    expect(new Set(DEMO_WORKSPACES.map((w) => w.tenantId)).size).toBe(5);
    const [, , hk, us, ae] = DEMO_WORKSPACES;
    expect([hk.timezone, hk.currency, hk.locale, hk.country]).toEqual(["Asia/Hong_Kong", "HKD", "en-HK", "HK"]);
    expect([us.timezone, us.currency, us.locale, us.country]).toEqual(["America/Chicago", "USD", "en-US", "US"]);
    expect([ae.timezone, ae.currency, ae.locale, ae.country]).toEqual(["Asia/Dubai", "AED", "en-AE", "AE"]);
  });

  it("ac4_mock_each_workspace: /me answers with that workspace's name and currency", () => {
    for (const w of DEMO_WORKSPACES) {
      setCurrentDemo("demo_owner", w.org);
      const me = mockMe();
      expect(me.tenant.name).toBe(w.name);
      expect(me.tenant.base_currency).toBe(w.currency);
    }
  });

  it("ac5_subjects_module_is_dependency_free: demo-subjects.ts imports nothing", () => {
    const src = readFileSync(join(process.cwd(), "lib/auth/demo-subjects.ts"), "utf8");
    expect(src).not.toMatch(/^\s*import\s|\brequire\(|\bimport\(/m);
    expect(DEMO_SUBJECTS).toContain("demo_owner");
    const proxy = readFileSync(join(process.cwd(), "proxy.ts"), "utf8");
    expect(proxy).not.toMatch(/from "react"/);
  });

  it("signInDemo_resolves_absent_person: cookie, identity and token all agree on the owner", async () => {
    const session = mount();
    act(() => session().signInDemo("demo_sales", "org_demo_lakeshore"));
    expect(readCookie("ef_demo_subject")).toBe("demo_owner");
    expect(currentDemo()?.identity.subject).toBe("demo_owner");
    expect(await getAccessToken()).toBe("fake:org_demo_lakeshore:demo_us_owner");
    expect(session().subject).toBe("demo_owner");
  });

  it("initial_normalises_cookies: a viewer cookie in Nordhafen becomes the owner everywhere", async () => {
    document.cookie = "ef_demo_subject=demo_viewer; path=/";
    document.cookie = "ef_demo_org=org_demo_nordhafen; path=/";
    const session = mount();
    expect(session().subject).toBe("demo_owner");
    expect(readCookie("ef_demo_subject")).toBe("demo_owner");
    expect(currentDemo()?.identity.subject).toBe("demo_owner");
    expect(await getAccessToken()).toBe("fake:org_demo_nordhafen:demo_eu_owner");
  });

  it("mock_me_legal_names: each workspace has its own legal name and fiscal year", () => {
    const got = DEMO_WORKSPACES.map((w) => {
      setCurrentDemo("demo_owner", w.org);
      const t = mockMe().tenant;
      return [t.legal_name, t.fiscal_year_start_month];
    });
    expect(got).toEqual([
      ["Meridian Exports Private Limited", 4],
      ["Nordhafen Handel GmbH", 1],
      ["Harbourline Trading Ltd", 4],
      ["Lakeshore Industrial Supply Inc.", 1],
      ["Gulfgate General Trading LLC", 1],
    ]);
  });

  it("subjectOfToken is prefix-aware", () => {
    expect(subjectOfToken("fake:org_demo_nordhafen:demo_eu_ops")).toBe("demo_ops");
    expect(subjectOfToken("fake:org_demo_meridian:demo_owner")).toBe("demo_owner");
    expect(subjectOfToken("fake:org_demo_lakeshore:demo_owner")).toBeNull();
  });
});
