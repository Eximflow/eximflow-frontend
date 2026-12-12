import "@/components/ui/__tests__/helpers";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { resetMockGates } from "@/lib/api/me";
import { mockAiFeatures, mockMe } from "@/lib/api/me/mock";
import { resetAiAdminMock } from "@/lib/api/ai-admin";
import { mockAutonomyApi, resetAutonomyMock } from "@/lib/api/autonomy";
import { putSettings } from "@/lib/api/autonomy/mock/state";
import { rolesMock } from "@/lib/api/roles/mock";
import { resetPurserMock } from "@/lib/api/purser";
import { setCurrentDemo } from "@/lib/auth/demo";
import { AiFeaturesScreen } from "../ai-settings/ai-features-screen";
import { PurserScreen } from "@/components/purser/purser-screen";
import { PurserTab } from "../purser-tab";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/settings/ai",
}));

const NOTE = "Purser isn't switched on for your role. An admin can switch it on in Settings > AI.";
const ARCHIVED_ID = "0193d2a4-5b1e-7c00-8000-00000000a0a0";
const ARCHIVED_LABEL = "Archived crew";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json" } });

interface Put {
  body: Record<string, unknown>;
  ifMatch: string | undefined;
}

/** The real API, stubbed: AI features, settings (GET/PUT), roles and me. `put` decides the PUT's answer. */
async function stubApi(opts: {
  settings: Record<string, unknown>;
  put?: (p: Put) => Response;
  permissionsOf?: string[];
  settingsStatus?: number;
  me?: Record<string, unknown>;
  /** Answers first (Purser routes, a slow settings read…); return undefined to fall through. */
  extra?: (u: string, init?: RequestInit) => Response | undefined | Promise<Response | undefined>;
}) {
  const live = await rolesMock.list();
  const template = live.find((r) => r.kind === "custom" && !r.archived_at)!;
  // A dead (archived) custom role is always in the list: it must never be offered.
  const roles = [...live, { ...template, id: ARCHIVED_ID, label: ARCHIVED_LABEL, name: ARCHIVED_LABEL, archived_at: "2026-11-01T00:00:00Z" }];
  const me = { ...mockMe(), ...(opts.permissionsOf ? { permissions: opts.permissionsOf } : {}), ...(opts.me ?? {}) };
  const puts: Put[] = [];
  const base = { daily_auto_cap: 100, anomaly_hold: true, digest: "daily", desk_case_budget_usd: "0.5000", version: 3, updated_at: "2026-12-01T00:00:00Z", updated_by: null, ...opts.settings };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (u: string, init?: RequestInit) => {
      const early = await opts.extra?.(u, init);
      if (early) return early;
      const method = init?.method ?? "GET";
      if (u.includes("/ai/settings")) {
        if (method === "PUT") {
          const headers = (init?.headers ?? {}) as Record<string, string>;
          const p = { body: JSON.parse(String(init?.body)), ifMatch: headers["If-Match"] ?? headers["if-match"] };
          puts.push(p);
          return opts.put ? opts.put(p) : json({ ...base, ...p.body, version: 4 });
        }
        return opts.settingsStatus ? json({ title: "Boom", status: opts.settingsStatus }, opts.settingsStatus) : json(base);
      }
      if (u.includes("/ai/usage")) return json({ title: "No", status: 403 }, 403);
      if (u.includes("/ai/features")) return json(mockAiFeatures());
      if (u.includes("/roles")) return json(roles);
      if (u.endsWith("/me") || u.includes("/me?")) return json(me);
      return json({ title: "Not found", status: 404 }, 404);
    }),
  );
  return { puts, roles };
}

function screenUi() {
  return render(
    <Providers>
      <AiFeaturesScreen />
    </Providers>,
  );
}

beforeEach(() => {
  setApiMode("mock");
  resetAiAdminMock();
  resetAutonomyMock();
  resetPurserMock();
  resetMockGates();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("Who can use Purser (AIA-06)", () => {
  it("ac1_shows_current_roles", async () => {
    const { roles } = await stubApi({ settings: { purser_roles: ["owner", "sales"], purser_custom_role_ids: [] } });
    const custom = roles.find((r) => r.kind === "custom" && !r.archived_at)!;
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const live = await stubApi({
      settings: { purser_roles: ["owner", "sales"], purser_custom_role_ids: [custom.id!] },
      extra: async (u) => {
        if (u.includes("/ai/settings")) await gate; // hold the settings read: the skeleton shows meanwhile
        return undefined;
      },
    });
    setApiMode("http");
    screenUi();
    await screen.findByTestId("purser-roles-loading");
    release();
    const block = await screen.findByTestId("purser-roles");
    expect(screen.queryByTestId("purser-roles-loading")).toBeNull();
    await waitFor(() => expect(within(block).getByRole("radio", { name: /Only these roles/ }).getAttribute("aria-checked")).toBe("true"));
    const owner = within(block).getByRole("checkbox", { name: /Owner/ });
    expect(owner.getAttribute("aria-checked")).toBe("true");
    expect((owner as HTMLButtonElement).disabled).toBe(true);
    expect(within(block).getByRole("checkbox", { name: "Sales" }).getAttribute("aria-checked")).toBe("true");
    expect(within(block).getByRole("checkbox", { name: "Operations" }).getAttribute("aria-checked")).toBe("false");
    expect(within(block).getByRole("checkbox", { name: custom.label }).getAttribute("aria-checked")).toBe("true");
    expect(within(block).queryByRole("checkbox", { name: ARCHIVED_LABEL })).toBeNull();
    expect(live.puts).toHaveLength(0);
  });

  it("ac1_everyone_when_null_and_error_retry", async () => {
    await stubApi({ settings: { purser_roles: null, purser_custom_role_ids: [] } });
    setApiMode("http");
    const first = screenUi();
    const block = await screen.findByTestId("purser-roles");
    await waitFor(() => expect(within(block).getByRole("radio", { name: /Everyone/ }).getAttribute("aria-checked")).toBe("true"));
    expect(within(block).queryByRole("checkbox")).toBeNull();
    first.unmount();

    await stubApi({ settings: {}, settingsStatus: 500 });
    screenUi();
    await waitFor(() => expect(screen.getAllByRole("button", { name: /Try again|Retry/i }).length).toBeGreaterThan(0));
  });

  it("ac2_save_sends_all_fields_with_if_match", async () => {
    const { roles } = await stubApi({ settings: { purser_roles: null, purser_custom_role_ids: [] } });
    const custom = roles.find((r) => r.kind === "custom" && !r.archived_at)!;
    const api = await stubApi({ settings: { purser_roles: null, purser_custom_role_ids: [] }, put: (p) => json({ daily_auto_cap: 100, anomaly_hold: true, digest: "daily", desk_case_budget_usd: "0.5000", ...p.body, purser_roles: ["owner", "sales", "operations"], version: 4, updated_at: "2026-12-02T00:00:00Z", updated_by: null }) });
    setApiMode("http");
    screenUi();
    const block = await screen.findByTestId("purser-roles");
    await waitFor(() => expect(within(block).getByRole("radio", { name: /Everyone/ }).getAttribute("aria-checked")).toBe("true"));
    fireEvent.click(within(block).getByRole("radio", { name: /Only these roles/ }));
    fireEvent.click(await within(block).findByRole("checkbox", { name: "Sales" }));
    fireEvent.click(within(block).getByRole("checkbox", { name: "Operations" }));
    fireEvent.click(within(block).getByRole("checkbox", { name: custom.label }));
    fireEvent.click(within(block).getByRole("button", { name: "Save who can use Purser" }));
    await waitFor(() => expect(api.puts).toHaveLength(1));
    expect(api.puts[0].ifMatch).toBe('W/"3"');
    expect(api.puts[0].body).toMatchObject({ daily_auto_cap: 100, anomaly_hold: true, digest: "daily", desk_case_budget_usd: "0.5000", purser_custom_role_ids: [custom.id] });
    expect(api.puts[0].body.purser_roles).toEqual(expect.arrayContaining(["sales", "operations"]));
    await screen.findByText("Saved");
    expect(within(block).getByRole("checkbox", { name: "Sales" }).getAttribute("aria-checked")).toBe("true");

    // "Everyone" sends null and keeps the custom role ids as they are.
    fireEvent.click(within(block).getByRole("radio", { name: /Everyone/ }));
    fireEvent.click(within(block).getByRole("button", { name: "Save who can use Purser" }));
    await waitFor(() => expect(api.puts).toHaveLength(2));
    expect(api.puts[1].ifMatch).toBe('W/"4"');
    expect(api.puts[1].body.purser_roles).toBeNull();
  });

  it("ac3_errors_and_read_only", async () => {
    const { roles } = await stubApi({ settings: { purser_roles: ["owner"], purser_custom_role_ids: [] } });
    const custom = roles.find((r) => r.kind === "custom" && !r.archived_at)!;
    await stubApi({ settings: { purser_roles: ["owner"], purser_custom_role_ids: [] }, put: () => json({ title: "Unprocessable", status: 422, detail: "One or more custom roles don't exist or are archived.", details: { code: "custom_role_not_found", ids: [custom.id] } }, 422) });
    setApiMode("http");
    const first = screenUi();
    const block = await screen.findByTestId("purser-roles");
    fireEvent.click(await within(block).findByRole("radio", { name: /Only these roles/ }));
    fireEvent.click(await within(block).findByRole("checkbox", { name: custom.label }));
    fireEvent.click(within(block).getByRole("button", { name: "Save who can use Purser" }));
    await within(block).findByText("This role no longer exists");
    expect(screen.queryByText("Saved")).toBeNull();
    first.unmount();

    // 412: the reload prompt.
    await stubApi({ settings: { purser_roles: ["owner"], purser_custom_role_ids: [] }, put: () => json({ title: "Precondition failed", status: 412, details: { current_version: 9 } }, 412) });
    const second = screenUi();
    const block2 = await screen.findByTestId("purser-roles");
    fireEvent.click(await within(block2).findByRole("radio", { name: /Only these roles/ }));
    fireEvent.click(within(block2).getByRole("button", { name: "Save who can use Purser" }));
    await screen.findByText("Someone changed this");
    expect(screen.queryByText("Saved")).toBeNull();
    second.unmount();

    // A member without settings:manage: read-only, no Save button.
    await stubApi({ settings: { purser_roles: ["owner", "sales"], purser_custom_role_ids: [] }, permissionsOf: ["trade:read"] });
    screenUi();
    const block3 = await screen.findByTestId("purser-roles");
    await within(block3).findByText("Only admins can change this");
    expect(within(block3).queryByRole("button", { name: "Save who can use Purser" })).toBeNull();
    expect((within(block3).getByRole("radio", { name: /Everyone/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("ac4_composer_gated_for_role", async () => {
    // Switch Purser to Sales only (as the owner), then open the drawer tab as purchasing, sales and the owner.
    setApiMode("mock");
    putSettings({ daily_auto_cap: 100, anomaly_hold: true, digest: "daily", desk_case_budget_usd: "0.50", purser_roles: ["sales"], purser_custom_role_ids: [] }, null);

    setCurrentDemo("demo_purchasing");
    const blocked = render(
      <Providers>
        <PurserTab />
      </Providers>,
    );
    await screen.findByText(NOTE);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("link", { name: "AI settings" })).toBeNull(); // not an admin
    blocked.unmount();

    setCurrentDemo("demo_sales");
    const listed = render(
      <Providers>
        <PurserTab />
      </Providers>,
    );
    await screen.findByRole("textbox");
    expect(screen.queryByText(NOTE)).toBeNull();
    listed.unmount();

    setCurrentDemo("demo_owner");
    render(
      <Providers>
        <PurserTab />
      </Providers>,
    );
    await screen.findByRole("textbox");
    expect(screen.queryByText(NOTE)).toBeNull();
  });

  it("ac4_admin_sees_settings_link_in_gate", async () => {
    putSettings({ daily_auto_cap: 100, anomaly_hold: true, digest: "daily", desk_case_budget_usd: "0.50", purser_roles: ["sales"], purser_custom_role_ids: [] }, null);
    setCurrentDemo("demo_admin");
    render(
      <Providers>
        <PurserTab />
      </Providers>,
    );
    await screen.findByText(NOTE);
    expect(screen.getByRole("link", { name: "AI settings" }).getAttribute("href")).toBe("/settings/ai");
  });

  it("ac5_phone_and_mock", async () => {
    // Mock mode stores and returns both fields, puts the owner in, and refuses an unknown custom role.
    const base = { daily_auto_cap: 100, anomaly_hold: true, digest: "daily" as const, desk_case_budget_usd: "0.50" };
    const saved = putSettings({ ...base, purser_roles: ["operations", "sales"], purser_custom_role_ids: [] }, null);
    expect(saved.purser_roles).toEqual(["owner", "sales", "operations"]);
    expect(putSettings({ ...base, purser_roles: null }, null).purser_roles).toBeNull();
    const refused = await mockAutonomyApi.saveSettings({ ...base, purser_custom_role_ids: ["0193d2a4-5b1e-7c00-8000-00000000dead"] }, { ifMatch: undefined }).catch((e) => e);
    expect(refused).toMatchObject({ status: 422, code: "custom_role_not_found" });
    expect(refused.problem.details.ids).toEqual(["0193d2a4-5b1e-7c00-8000-00000000dead"]);

    // One column, rows at least 44 px (min-h-11) at 390 px.
    screenUi();
    const block = await screen.findByTestId("purser-roles");
    fireEvent.click(await within(block).findByRole("radio", { name: /Only these roles/ }));
    const list = await within(block).findByRole("list", { name: "Roles" });
    expect(list.className).toContain("grid-cols-1");
    expect(list.className).not.toMatch(/(^|\s)(sm|md|lg|wide):grid-cols-[2-9]/);
    // Each row's checkbox wrapper fills the row and is at least 44 px (min-h-11) tall.
    for (const box of within(list).getAllByRole("checkbox")) expect(box.closest("span.inline-flex")!.className).toMatch(/min-h-11[^]*flex-1|flex-1[^]*min-h-11/);
    await act(async () => {});
  });
});

const DEAD = "0193d2a4-5b1e-7c00-8000-00000000dead";
const deadIdRefused = (p: Put) =>
  Array.isArray(p.body.purser_custom_role_ids) && (p.body.purser_custom_role_ids as string[]).includes(DEAD)
    ? json({ title: "Unprocessable", status: 422, detail: "One or more custom roles don't exist or are archived.", details: { code: "custom_role_not_found", ids: [DEAD] } }, 422)
    : undefined;

describe("a stored dead custom role id", () => {
  it("ac3_everyone_save_omits_custom_role_ids_so_a_dead_id_cannot_block_it", async () => {
    const api = await stubApi({
      settings: { purser_roles: null, purser_custom_role_ids: [DEAD] },
      put: (p) => deadIdRefused(p) ?? json({ daily_auto_cap: 100, anomaly_hold: true, digest: "daily", desk_case_budget_usd: "0.5000", purser_roles: null, purser_custom_role_ids: [DEAD], version: 4, updated_at: "2026-12-02T00:00:00Z", updated_by: null }),
    });
    setApiMode("http");
    screenUi();
    const block = await screen.findByTestId("purser-roles");
    const save = await within(block).findByRole("button", { name: "Save who can use Purser" });
    fireEvent.click(save);
    await screen.findByText("Saved");
    expect(api.puts).toHaveLength(1);
    expect(api.puts[0].body).not.toHaveProperty("purser_custom_role_ids");
    expect(api.puts[0].body.purser_roles).toBeNull();
  });

  it("ac3_chosen_save_shows_the_dead_role_with_remove_and_then_saves", async () => {
    const api = await stubApi({
      settings: { purser_roles: ["owner", "sales"], purser_custom_role_ids: [DEAD] },
      put: (p) => deadIdRefused(p) ?? json({ daily_auto_cap: 100, anomaly_hold: true, digest: "daily", desk_case_budget_usd: "0.5000", ...p.body, version: 4, updated_at: "2026-12-02T00:00:00Z", updated_by: null }),
    });
    setApiMode("http");
    screenUi();
    const block = await screen.findByTestId("purser-roles");
    fireEvent.click(await within(block).findByRole("button", { name: "Save who can use Purser" }));
    await within(block).findByRole("alert");
    expect(within(block).getByText("This role no longer exists")).toBeTruthy();
    expect(screen.queryByText("Saved")).toBeNull();
    fireEvent.click(within(block).getByRole("button", { name: "Remove" }));
    expect(within(block).queryByText("This role no longer exists")).toBeNull();
    fireEvent.click(within(block).getByRole("button", { name: "Save who can use Purser" }));
    await screen.findByText("Saved");
    expect(api.puts.at(-1)!.body.purser_custom_role_ids).toEqual([]);
  });

  it("ac3_the_alert_shows_for_an_id_that_is_not_in_the_custom_list", async () => {
    // The dead id is not among the listed custom roles, so only the orphan row can show the refusal.
    await stubApi({ settings: { purser_roles: ["owner"], purser_custom_role_ids: [DEAD] }, put: (p) => deadIdRefused(p) ?? json({}) });
    setApiMode("http");
    screenUi();
    const block = await screen.findByTestId("purser-roles");
    fireEvent.click(await within(block).findByRole("button", { name: "Save who can use Purser" }));
    expect(await within(block).findByText("This role no longer exists")).toBeTruthy();
  });
});

describe("Purser page gate (AC4, http)", () => {
  const purserRoutes = (post: () => Response) => (u: string, init?: RequestInit) => {
    if (u.includes("/purser/conversations") && init?.method === "POST") return post();
    if (u.includes("/purser/conversations")) return json({ items: [], next_cursor: null });
    return undefined;
  };

  beforeEach(() => {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  });

  it("ac4_server_403_purser_not_enabled_for_role_gates_the_composer_with_no_retry", async () => {
    await stubApi({
      settings: { purser_roles: null, purser_custom_role_ids: [] }, // the client thinks it may ask; the server says no
      extra: purserRoutes(() => json({ title: "Forbidden", status: 403, detail: "No.", details: { code: "purser_not_enabled_for_role" } }, 403)),
    });
    setApiMode("http");
    render(
      <Providers>
        <PurserScreen />
      </Providers>,
    );
    const box = await screen.findByRole("textbox");
    fireEvent.change(box, { target: { value: "Which shipments are late?" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await screen.findByText(NOTE);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Ask again" })).toBeNull();
    expect(screen.queryByRole("button", { name: /try again/i })).toBeNull();
    // The suggested prompts are gone too.
    expect(screen.queryByText(/Which invoices are overdue/)).toBeNull();
  });

  it("ac4_custom_role_member_not_listed_sees_the_notice_on_the_page", async () => {
    const { roles } = await stubApi({ settings: { purser_roles: ["owner", "sales"], purser_custom_role_ids: [] } });
    const custom = roles.find((r) => r.kind === "custom" && !r.archived_at)!;
    // Fixed role sales is listed, but the member's custom role is not: the custom role decides.
    await stubApi({
      settings: { purser_roles: ["owner", "sales"], purser_custom_role_ids: [] },
      me: { role: "sales", permissions: ["trade:read"], custom_role: { id: custom.id, name: custom.label } },
      extra: purserRoutes(() => json({}, 500)),
    });
    setApiMode("http");
    render(
      <Providers>
        <PurserScreen />
      </Providers>,
    );
    await screen.findByText(NOTE);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("link", { name: "AI settings" })).toBeNull(); // not an admin
  });
});
