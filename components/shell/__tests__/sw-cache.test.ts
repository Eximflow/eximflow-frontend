import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";

function worker() {
  const origin = "https://example.test";
  const handlers: Record<string, (event: unknown) => void> = {};
  const self = {
    location: { origin },
    addEventListener: (name: string, callback: (event: unknown) => void) => (handlers[name] = callback),
    clients: { claim: vi.fn() },
    skipWaiting: vi.fn(),
  };
  const names = ["ef-shell-v1-static", "ef-shell-v1-pages", "ef-shell-v2-static", "other-app", "ef-shell-v1-notes", "ef-shell-v3-static"];
  const offline = new Response("offline");
  const bucket = { addAll: vi.fn<(requests: Request[]) => Promise<void>>().mockResolvedValue(undefined), put: vi.fn(), match: vi.fn(async (key: string) => key === "/offline.html" ? offline : undefined) };
  const caches = {
    delete: vi.fn(),
    keys: async () => names,
    open: vi.fn(async () => bucket),
    match: vi.fn(async () => new Response("previous account")),
  };
  const fetch = vi.fn(async () => new Response("private workspace"));
  runInNewContext(readFileSync("public/sw.js", "utf8"), { self, caches, URL, Request, fetch });
  const dispatch = (name: string, path = "/", mode = "navigate") => {
    let result: Promise<Response> | undefined;
    const record = (promise: Promise<Response>) => { result = promise; };
    handlers[name]({ waitUntil: record, respondWith: record, request: { method: "GET", url: origin + path, mode } });
    return result;
  };
  return { dispatch, self, bucket, caches, fetch, offline };
}

it("refreshes the fallback with redirects rejected and only retires the two v1 caches", async () => {
  const { dispatch, caches, self, bucket } = worker();
  await dispatch("install");
  expect(caches.open).toHaveBeenCalledWith("ef-shell-v2-static");
  const requests = bucket.addAll.mock.calls[0][0];
  expect(requests.map((r) => new URL(r.url).pathname)).toContain("/offline.html");
  expect(requests.every((r) => r.redirect === "error" && r.cache === "reload")).toBe(true);
  await dispatch("activate");
  expect(caches.delete.mock.calls).toEqual([["ef-shell-v1-static"], ["ef-shell-v1-pages"]]);
  expect(self.clients.claim).toHaveBeenCalledOnce();
});

it("does not store private navigations or replay another session's response when offline", async () => {
  const { dispatch, fetch, caches, bucket, offline } = worker();
  expect(await (await dispatch("fetch", "/shipments"))?.text()).toBe("private workspace");
  expect(bucket.put).not.toHaveBeenCalled();
  fetch.mockRejectedValueOnce(new Error("offline"));
  expect(await dispatch("fetch", "/shipments")).toBe(offline);
  expect(caches.match).not.toHaveBeenCalled();
  expect(bucket.match).toHaveBeenCalledWith("/offline.html");
  expect(dispatch("fetch", "/api/v1/me")).toBeUndefined();
});

it("never stores an HTML response masquerading as a static asset", async () => {
  const { dispatch, fetch, bucket } = worker();
  fetch.mockResolvedValue(new Response("private", { headers: { "Content-Type": "text/html" } }));
  await dispatch("fetch", "/icons/private.png", "no-cors");
  expect(fetch).toHaveBeenCalledOnce();
  expect(bucket.put).not.toHaveBeenCalled();
});
