import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { callOp } from "@/lib/api/core/ops";
import { subscriptionBody, urlBase64ToUint8Array } from "@/lib/api/push/push";

afterEach(() => setApiMode(null));
beforeEach(() => setApiMode("mock"));

describe("push api", () => {
  it("builds the subscription body from toJSON, capping the user agent", () => {
    expect(subscriptionBody({ endpoint: "https://push/x", keys: { p256dh: "P", auth: "A" } }, "UA")).toEqual({ endpoint: "https://push/x", keys: { p256dh: "P", auth: "A" }, user_agent: "UA" });
    expect(subscriptionBody({ endpoint: "https://push/x", keys: { p256dh: "P", auth: "A" } }, "u".repeat(400))!.user_agent).toHaveLength(300);
    expect(subscriptionBody({ endpoint: "https://push/x", keys: { p256dh: "P" } }, "UA")).toBeNull();
    expect(subscriptionBody({}, "UA")).toBeNull();
  });
  it("decodes URL-safe base64", () => {
    expect(Array.from(urlBase64ToUint8Array("AQID"))).toEqual([1, 2, 3]);
    expect(Array.from(urlBase64ToUint8Array("-_8"))).toEqual([251, 255]);
  });
  it("mock mode answers all three operations", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    expect(await callOp("get_push_config")).toEqual({ enabled: true, public_key: expect.any(String) });
    expect(await callOp("create_push_subscription", { body: { endpoint: "e", keys: { p256dh: "p", auth: "a" } } })).toHaveProperty("id");
    await callOp("delete_push_subscription", { body: { endpoint: "e" } });
    vi.useRealTimers();
  });
});
