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

import { getPushState, PushStateError, subscribeToPush, syncPushSubscription, unsubscribeFromPush } from "../pwa";

const KEY = new Uint8Array([1, 2, 3]);
const OTHER = new Uint8Array([9, 9, 9]);
function makeSub(key: Uint8Array) {
  return {
    endpoint: "https://push.example/abc",
    options: { applicationServerKey: key.buffer.slice(0) as ArrayBuffer },
    toJSON: () => ({ endpoint: "https://push.example/abc", keys: { p256dh: "P256", auth: "AUTH" } }),
    unsubscribe: vi.fn(async () => true),
  };
}
let sub = makeSub(KEY);
let existing: typeof sub | null;
let subscribeError: unknown = null;
const subscribe = vi.fn(async (o: unknown) => {
  if (subscribeError) throw subscribeError;
  sub = makeSub(new Uint8Array((o as { applicationServerKey: Uint8Array }).applicationServerKey));
  existing = sub;
  return sub;
});
const reg = { pushManager: { subscribe, getSubscription: vi.fn(async () => existing) } };
const requestPermission = vi.fn(async (): Promise<string> => "granted");

beforeEach(() => {
  calls.length = 0;
  sub = makeSub(KEY);
  existing = null;
  subscribeError = null;
  config = { enabled: true, public_key: "AQID" };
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
  it("asks for permission before any network wait when the screen passes the loaded config", async () => {
    let callsAtPrompt = -1;
    requestPermission.mockImplementationOnce(async () => {
      callsAtPrompt = calls.length;
      return "granted";
    });
    expect(await subscribeToPush({ enabled: true, public_key: "AQID" })).toBe("on");
    expect(callsAtPrompt).toBe(0);
    expect(calls.map((c) => c.id)).toEqual(["create_push_subscription"]);
  });
  it("a loaded config that says off never prompts", async () => {
    expect(await subscribeToPush({ enabled: false, public_key: null })).toBe("unavailable");
    expect(requestPermission).not.toHaveBeenCalled();
  });
  it("sync: a subscription made with an old key is removed on both sides and reads off", async () => {
    existing = makeSub(OTHER);
    const old = existing;
    expect(await syncPushSubscription({ enabled: true, public_key: "AQID" })).toBe("off");
    expect(calls).toEqual([{ id: "delete_push_subscription", init: { body: { endpoint: old.endpoint } } }]);
    expect(old.unsubscribe).toHaveBeenCalled();
  });
  it("sync: a subscription with the current key is quietly stored again", async () => {
    existing = makeSub(KEY);
    expect(await syncPushSubscription({ enabled: true, public_key: "AQID" })).toBe("on");
    expect(calls.map((c) => c.id)).toEqual(["create_push_subscription"]);
    expect(existing.unsubscribe).not.toHaveBeenCalled();
  });
  it("turning on with an old-key subscription present replaces it", async () => {
    const old = (existing = makeSub(OTHER));
    expect(await subscribeToPush({ enabled: true, public_key: "AQID" })).toBe("on");
    expect(old.unsubscribe).toHaveBeenCalled();
    expect(calls.map((c) => c.id)).toEqual(["delete_push_subscription", "create_push_subscription"]);
    expect(subscribe).toHaveBeenCalledTimes(1);
  });
  it("turning on with a current-key subscription reuses it", async () => {
    existing = makeSub(KEY);
    expect(await subscribeToPush({ enabled: true, public_key: "AQID" })).toBe("on");
    expect(subscribe).not.toHaveBeenCalled();
  });
  it("a browser InvalidStateError becomes a PushStateError", async () => {
    subscribeError = new DOMException("x", "InvalidStateError");
    await expect(subscribeToPush({ enabled: true, public_key: "AQID" })).rejects.toBeInstanceOf(PushStateError);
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
