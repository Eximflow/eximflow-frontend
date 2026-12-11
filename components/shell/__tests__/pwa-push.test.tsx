import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";

const calls: { id: string; init?: { body?: unknown } }[] = [];
let config: { enabled: boolean; public_key: string | null } = { enabled: true, public_key: "AQID" };
vi.mock("@/lib/api/core/ops", async (orig) => {
  const real = await orig<typeof import("@/lib/api/core/ops")>();
  return {
    ...real,
    callOp: vi.fn(async (id: string, init?: { body?: unknown }) => {
      calls.push({ id, init });
      return id === "get_push_config" ? config : undefined;
    }),
  };
});

import { getPushState, subscribeToPush, unsubscribeFromPush } from "../pwa";

const sub = {
  endpoint: "https://push.example/abc",
  toJSON: () => ({ endpoint: "https://push.example/abc", keys: { p256dh: "P256", auth: "AUTH" } }),
  unsubscribe: vi.fn(async () => true),
};
let existing: typeof sub | null;
const subscribe = vi.fn(async (...args: unknown[]) => {
  void args;
  existing = sub;
  return sub;
});
const reg = { pushManager: { subscribe, getSubscription: vi.fn(async () => existing) } };
const requestPermission = vi.fn(async () => "granted");

beforeEach(() => {
  calls.length = 0;
  existing = null;
  config = { enabled: true, public_key: "AQID" };
  sub.unsubscribe.mockClear();
  subscribe.mockClear();
  requestPermission.mockClear();
  setApiMode("http");
  vi.stubEnv("NEXT_PUBLIC_SW", "1");
  vi.stubGlobal("Notification", { permission: "default", requestPermission });
  vi.stubGlobal("PushManager", class {});
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { register: vi.fn(async () => reg), ready: Promise.resolve(reg), getRegistration: vi.fn(async () => reg) },
  });
});
afterEach(() => {
  setApiMode(null);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "serviceWorker");
  window.localStorage.clear();
});

describe("web push on the real API", () => {
  it("AC1: subscribes with the server's key and stores endpoint and keys", async () => {
    expect(await subscribeToPush()).toBe("on");
    expect(Array.from((subscribe.mock.calls[0]![0] as { applicationServerKey: Uint8Array }).applicationServerKey)).toEqual([1, 2, 3]);
    const create = calls.find((c) => c.id === "create_push_subscription");
    expect(create?.init?.body).toEqual({ endpoint: sub.endpoint, keys: { p256dh: "P256", auth: "AUTH" }, user_agent: navigator.userAgent.slice(0, 300) });
  });
  it("AC2: turning off deletes on the server, then in the browser", async () => {
    await subscribeToPush();
    calls.length = 0;
    expect(await getPushState()).toBe("on");
    expect(await unsubscribeFromPush()).toBe("off");
    expect(calls).toEqual([{ id: "delete_push_subscription", init: { body: { endpoint: sub.endpoint } } }]);
    expect(sub.unsubscribe).toHaveBeenCalled();
  });
  it("AC3: push off for the workspace: no permission prompt, no subscription", async () => {
    config = { enabled: false, public_key: null };
    expect(await subscribeToPush()).toBe("unavailable");
    expect(requestPermission).not.toHaveBeenCalled();
    expect(subscribe).not.toHaveBeenCalled();
  });
  it("a refused permission stores nothing", async () => {
    requestPermission.mockResolvedValueOnce("denied");
    expect(await subscribeToPush()).toBe("denied");
    expect(calls.map((c) => c.id)).toEqual(["get_push_config"]);
  });
  it("a failed save does not leave a browser subscription behind", async () => {
    const { callOp } = await import("@/lib/api/core/ops");
    vi.mocked(callOp).mockImplementationOnce(async () => config as never).mockImplementationOnce(async () => {
      throw new Error("boom");
    });
    await expect(subscribeToPush()).rejects.toThrow("boom");
    expect(sub.unsubscribe).toHaveBeenCalled();
  });
  it("AC5: mock mode keeps the local demo switch and never calls the server", async () => {
    setApiMode("mock");
    expect(await getPushState()).toBe("off");
    requestPermission.mockImplementationOnce(async () => {
      (Notification as unknown as { permission: string }).permission = "granted";
      return "granted";
    });
    expect(await subscribeToPush()).toBe("on");
    expect(await getPushState()).toBe("on");
    expect(await unsubscribeFromPush()).toBe("off");
    expect(calls).toEqual([]);
    expect(subscribe).not.toHaveBeenCalled();
  });
});
