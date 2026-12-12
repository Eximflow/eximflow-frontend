import { afterEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { setTenantId } from "@/lib/auth/token";
import { previewHtml } from "../documents/data";

afterEach(() => {
  setApiMode(null);
  setTenantId(null);
  vi.unstubAllGlobals();
});

describe("previewHtml on the real API (FE #432)", () => {
  it("sends the headers the backend's CORS allows: no X-Tenant-Id, which failed the preflight and blocked the call", async () => {
    setApiMode("http");
    setTenantId("11111111-1111-4111-8111-111111111111");
    const seen: Headers[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        seen.push(new Headers(init.headers));
        return new Response("<html></html>", { status: 200, headers: { "content-type": "text/html" } });
      }),
    );
    const html = await previewHtml({ type: "SUPPLIER_PO", purchase_order_id: "po-1", doc_date: "2026-12-12", template_id: null, ai_assist: false });
    expect(html).toBe("<html></html>");
    expect(seen).toHaveLength(1);
    expect(seen[0].get("x-tenant-id")).toBeNull();
    expect(seen[0].get("content-type")).toBe("application/json");
    expect(seen[0].get("accept")).toBe("text/html");
  });
});
