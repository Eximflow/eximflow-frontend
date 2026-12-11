/** The Push column of Settings > Profile > notifications (ticket #27). */
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";

vi.mock("next/navigation", () => ({ usePathname: () => "/settings/profile", useRouter: () => ({ push: vi.fn() }) }));

import { NotificationsSection } from "../profile-screen";

type Call = { url: string; method: string; body: { channels?: Record<string, Record<string, unknown>> } | undefined };
let calls: Call[] = [];

function prefs(pushAvailable: boolean) {
  const kind = (k: string, label: string) => ({ kind: k, label, in_app: true, email: false, push: false });
  return { version: 3, daily_digest: false, digest_hour: 8, email_available: true, push_available: pushAvailable, kinds: [kind("shipment_alert", "Shipment alerts"), kind("mention", "Mentions")] };
}

function stub(pushAvailable: boolean) {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.url;
      const method = (init?.method ?? "GET").toUpperCase();
      calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return new Response(JSON.stringify(prefs(pushAvailable)), { status: 200, headers: { "content-type": "application/json", etag: 'W/"4"' } });
    }),
  );
}

beforeEach(() => {
  setApiMode("http");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("notification preferences, push column (#27)", () => {
  it("shows a Push column and per-kind switches when the server can push", async () => {
    stub(true);
    renderWithProviders(<NotificationsSection />);
    expect(await screen.findByRole("columnheader", { name: "Push" })).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Push: Shipment alerts" })).toBeInTheDocument();
  });
  it("has no Push column when the server cannot push", async () => {
    stub(false);
    renderWithProviders(<NotificationsSection />);
    await screen.findByRole("switch", { name: "In app: Shipment alerts" });
    expect(screen.queryByRole("columnheader", { name: "Push" })).toBeNull();
    expect(screen.queryByRole("switch", { name: /^Push:/ })).toBeNull();
  });
  it("saves the push choice per kind", async () => {
    stub(true);
    renderWithProviders(<NotificationsSection />);
    fireEvent.click(await screen.findByRole("switch", { name: "Push: Shipment alerts" }));
    fireEvent.click(screen.getByRole("button", { name: "Save notification settings" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    const channels = calls.find((c) => c.method === "PUT")!.body!.channels!;
    expect(channels.shipment_alert).toEqual({ in_app: true, email: false, push: true });
    expect(channels.mention).toEqual({ in_app: true, email: false, push: false });
  });
  it("leaves push out of the save when the server cannot push", async () => {
    stub(false);
    renderWithProviders(<NotificationsSection />);
    fireEvent.click(await screen.findByRole("switch", { name: "In app: Mentions" }));
    fireEvent.click(screen.getByRole("button", { name: "Save notification settings" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    const channels = calls.find((c) => c.method === "PUT")!.body!.channels!;
    expect(channels.mention).toEqual({ in_app: false, email: false });
    expect(channels.shipment_alert).not.toHaveProperty("push");
  });
});
