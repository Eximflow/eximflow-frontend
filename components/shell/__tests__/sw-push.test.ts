import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

/** Loads public/sw.js with a fake worker scope and returns its event handlers. */
function loadWorker() {
  const handlers: Record<string, (e: unknown) => void> = {};
  const shown: { title: string; opts: { body?: string; data: { url: string } } }[] = [];
  const navigated: string[] = [];
  const self = {
    addEventListener: (n: string, h: (e: unknown) => void) => (handlers[n] = h),
    registration: { showNotification: async (title: string, opts: never) => void shown.push({ title, opts }) },
    clients: {
      matchAll: async () => [{ focus: async () => undefined, navigate: (u: string) => void navigated.push(u) }],
      openWindow: async () => undefined,
    },
    location: { origin: "https://app.example" },
  };
  runInNewContext(readFileSync(join(process.cwd(), "public/sw.js"), "utf8"), { self, caches: {}, URL, fetch: vi.fn() });
  return { handlers, shown, navigated };
}

async function pushed(payload: unknown) {
  const w = loadWorker();
  let p: Promise<unknown> = Promise.resolve();
  w.handlers.push!({ data: { json: () => payload, text: () => "" }, waitUntil: (x: Promise<unknown>) => (p = x) });
  await p;
  return w.shown[0]!;
}

async function clicked(url: unknown) {
  const w = loadWorker();
  let p: Promise<unknown> = Promise.resolve();
  w.handlers.notificationclick!({ notification: { close: () => undefined, data: { url } }, waitUntil: (x: Promise<unknown>) => (p = x) });
  await p;
  return w.navigated;
}

describe("service worker push", () => {
  it("shows the title and body it is sent", async () => {
    const n = await pushed({ title: "Approval waiting", body: "Invoice INV-7", url: "/approvals/42" });
    expect(n.title).toBe("Approval waiting");
    expect(n.opts.body).toBe("Invoice INV-7");
    expect(n.opts.data.url).toBe("/approvals/42");
  });
  it("only keeps in-app paths", async () => {
    for (const bad of ["https://evil.example/x", "//evil", "//evil.example", "/\\evil", "/\\evil.example", "/\t/evil.example/x", "/\n/evil.example", "/\r\\evil.example", "javascript:alert(1)", "data:text/html,x", 5, undefined, null]) {
      expect((await pushed({ title: "t", url: bad })).opts.data.url).toBe("/");
    }
  });
  it("keeps same-origin absolute urls as paths and refuses other origins", async () => {
    expect((await pushed({ title: "t", url: "https://app.example/approvals/42?tab=a#x" })).opts.data.url).toBe("/approvals/42?tab=a#x");
    expect((await pushed({ title: "t", url: "https://app.example.evil.example/x" })).opts.data.url).toBe("/");
    expect((await pushed({ title: "t", url: "http://app.example/x" })).opts.data.url).toBe("/");
  });
  it("a click opens the notification's url in the app, and never one outside it", async () => {
    expect(await clicked("/approvals/42")).toEqual(["/approvals/42"]);
    expect(await clicked("https://evil.example")).toEqual(["/"]);
    expect(await clicked("/\t/evil.example/x")).toEqual(["/"]);
  });
});
