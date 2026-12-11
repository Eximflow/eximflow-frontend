/** The push switch on Settings > Profile reads the server's push config (ticket #27). */
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";

vi.mock("next/navigation", () => ({ usePathname: () => "/settings/profile", useRouter: () => ({ push: vi.fn() }) }));

import { PushRow } from "../profile-screen";

type Call = { url: string; method: string; body: unknown };
let calls: Call[] = [];
let config = { enabled: true, public_key: "AQID" as string | null };
const requestPermission = vi.fn(async () => "granted");
const sub = { options: { applicationServerKey: new Uint8Array([1, 2, 3]).buffer }, endpoint: "https://push.example/abc", toJSON: () => ({ endpoint: "https://push.example/abc", keys: { p256dh: "P", auth: "A" } }), unsubscribe: vi.fn(async () => true) };
let existing: typeof sub | null = null;
const reg = { pushManager: { subscribe: vi.fn(async () => (existing = sub)), getSubscription: vi.fn(async () => existing) } };

beforeEach(() => {
  calls = [];
  existing = null;
  config = { enabled: true, public_key: "AQID" };
  requestPermission.mockClear();
  sub.unsubscribe.mockClear();
  setApiMode("http");
  setCurrentDemo("demo_owner");
  vi.stubEnv("NEXT_PUBLIC_SW", "1");
  vi.stubGlobal("Notification", { permission: "default", requestPermission });
  vi.stubGlobal("PushManager", class {});
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: { register: vi.fn(async () => reg), ready: Promise.resolve(reg), getRegistration: vi.fn(async () => reg) } });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.url;
      const method = (init?.method ?? "GET").toUpperCase();
      calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (url.endsWith("/me/push-config")) return new Response(JSON.stringify(config), { status: 200, headers: { "content-type": "application/json" } });
      if (method === "DELETE") return new Response(null, { status: 204 });
      return new Response(JSON.stringify({ id: "0193a1b2-0000-7000-8000-000000000001" }), { status: 201, headers: { "content-type": "application/json" } });
    }),
  );
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "serviceWorker");
});

describe("push switch (#27)", () => {
  it("ac1_ac2_turning_on_stores_the_subscription_and_turning_off_removes_it", async () => {
    renderWithProviders(<PushRow />);
    const toggle = await screen.findByRole("switch", { name: "Push notifications on this device" });
    await waitFor(() => expect(toggle).toBeEnabled());
    fireEvent.click(toggle);
    await waitFor(() => expect(calls.some((c) => c.method === "POST" && c.url.endsWith("/me/push-subscriptions"))).toBe(true));
    expect(calls.find((c) => c.method === "POST")!.body).toMatchObject({ endpoint: sub.endpoint, keys: { p256dh: "P", auth: "A" } });
    await waitFor(() => expect(toggle).toHaveAttribute("aria-checked", "true"));
    fireEvent.click(toggle);
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE")).toBe(true));
    expect(calls.find((c) => c.method === "DELETE")!.body).toEqual({ endpoint: sub.endpoint });
    await waitFor(() => expect(sub.unsubscribe).toHaveBeenCalled());
  });
  it("ac3_push_off_for_the_workspace_disables_the_switch_with_the_reason", async () => {
    config = { enabled: false, public_key: null };
    renderWithProviders(<PushRow />);
    expect(await screen.findByText("Push isn’t available for this workspace yet.")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Push notifications on this device" })).toBeDisabled();
    expect(requestPermission).not.toHaveBeenCalled();
  });
  it("a config that cannot be read counts as unavailable", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ title: "Server error", status: 500 }), { status: 500, headers: { "content-type": "application/problem+json" } })));
    renderWithProviders(<PushRow />);
    expect(await screen.findByText("Push isn’t available for this workspace yet.")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Push notifications on this device" })).toBeDisabled();
  });
  it("a subscription made with an old key reads off once the config is known", async () => {
    existing = { ...sub, options: { applicationServerKey: new Uint8Array([7, 7]).buffer } };
    renderWithProviders(<PushRow />);
    const toggle = await screen.findByRole("switch", { name: "Push notifications on this device" });
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE")).toBe(true));
    await waitFor(() => expect(toggle).toHaveAttribute("aria-checked", "false"));
  });
});
