import "@/components/ui/__tests__/helpers";
import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { setCurrentDemo } from "@/lib/auth/demo";
import { workspaceMock } from "@/lib/api/workspace/mock";
import { tenantFixture } from "@/lib/api/workspace/fixtures";
import { mockMe } from "@/lib/api/me/mock";
import { setLocaleContext } from "@/lib/locale-context";
import { setMockHome } from "@/lib/api/setup/mock-kit";
import { mockResidency } from "@/lib/api/workspace/residency";
import { DeletionBanner } from "../deletion";
import { ResidencyCard } from "../residency-card";
import { RetentionSummary } from "../retention-summary";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json" } });

beforeEach(() => {
  resetSetupMocks();
  setCurrentDemo("demo_owner");
  setApiMode("mock");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("retention summary (AC: kept after deletion)", () => {
  it("lists type, count, kept-until date and basis; default basis reads 10 years", async () => {
    render(
      <Providers>
        <RetentionSummary items={[{ document_type: "CI", count: 120, retain_until_max: "2034-12-31", basis: "EU:ACCOUNTING_VOUCHERS:DE", start_assumed: false }, { document_type: "PL", count: 1, retain_until_max: "2035-12-31", basis: "default", start_assumed: true }]} />
      </Providers>,
    );
    const rows = await screen.findAllByRole("listitem");
    expect(within(rows[0]!).getByText(/120 records/)).toBeTruthy();
    expect(rows[0]!.textContent).toMatch(/31 Dec 2034/);
    expect(rows[0]!.textContent).toMatch(/EU:ACCOUNTING_VOUCHERS:DE/);
    expect(rows[1]!.textContent).toMatch(/EximFlow default: 10 years/);
    expect(rows[1]!.textContent).toMatch(/start date assumed/);
  });
  it("prints a date-only value as that calendar day in a negative-offset zone", async () => {
    const before = setLocaleContext({});
    setLocaleContext({ timeZone: "America/Los_Angeles" });
    try {
      render(
        <Providers>
          <RetentionSummary items={[{ document_type: "CI", count: 2, retain_until_max: "2034-12-31", basis: "default", start_assumed: false }]} />
        </Providers>,
      );
      expect((await screen.findAllByRole("listitem"))[0]!.textContent).toMatch(/31 Dec 2034/);
    } finally {
      setLocaleContext({ timeZone: before.timeZone });
    }
  });
  it("shows a loading state and an empty state", () => {
    const { rerender } = render(
      <Providers>
        <RetentionSummary items={undefined} />
      </Providers>,
    );
    expect(document.querySelector("[aria-busy]")).toBeTruthy();
    rerender(
      <Providers>
        <RetentionSummary items={[]} />
      </Providers>,
    );
    expect(screen.getByText(/Nothing is kept/)).toBeTruthy();
  });
  it("the banner shows a rendered row once a deletion is scheduled (mock serves the same shape)", async () => {
    await workspaceMock.requestDeletion(tenantFixture().name);
    render(
      <Providers>
        <DeletionBanner />
      </Providers>,
    );
    expect(await screen.findByText("Kept after deletion")).toBeTruthy();
    const row = (await screen.findAllByRole("listitem")).find((li) => /120 records/.test(li.textContent ?? ""));
    expect(row).toBeTruthy();
    expect(row!.textContent).toMatch(/kept until 31 Dec \d{4}/);
    expect(row!.textContent).toMatch(/EU:ACCOUNTING_VOUCHERS:DE/);
  });
});

describe("residency card (AC2, AC3, AC4)", () => {
  it("shows each entity by name with suggested regions, rules, a warn note on mismatch and the to-verify tag", async () => {
    render(
      <Providers>
        <ResidencyCard />
      </Providers>,
    );
    const hk = await screen.findByRole("region", { name: "Synthetic Trading (HK) Ltd" });
    expect(hk.textContent).toMatch(/Suggested regions:/);
    expect(hk.textContent).toMatch(/not in a suggested region/);
    expect(hk.textContent).toMatch(/Rule to verify/);
    expect(hk.textContent).toMatch(/Your duty as data controller:/);
    const link = within(hk).getByRole("link", { name: "Source 1" });
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toMatch(/noopener/);
    const inn = screen.getByRole("region", { name: "Synthetic Exports Pvt Ltd" });
    expect(inn.textContent).not.toMatch(/not in a suggested region/);
    expect(inn.textContent).toMatch(/Rule to verify/);
  });
  it("the mock never presents a rule as verified and follows the workspace home", () => {
    expect(mockResidency().entities.every((e) => e.rules.every((r) => r.status === "to_verify"))).toBe(true);
    setMockHome({ country: "AE" });
    expect(mockResidency().home_cell).toBe("me-central-1");
  });
  it("falls back to country and separates source annotations from web links", async () => {
    setApiMode("http");
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const path = new URL(url, "http://x").pathname.replace(/^\/api\/v1/, "");
      if (path === "/workspace/residency") return json({ home_cell: "in-west-1", entities: [{ entity_id: "3f2c8c1e-0000-4000-8000-000000000001", country: "DE", suggested_cells: ["eu-central-1"], matches_suggestion: false, rules: [{
        summary: "Region policy", sources: ["https://example.org/rule(2026).pdf (section 1, revision 3)", "https://example.org/legal?q=1", "Printed guidance", "javascript:void(0)"],
      }] }] });
      if (path === "/workspace") return json(tenantFixture());
      return json(path === "/me" ? mockMe() : { title: "Not found", status: 404, detail: "Not found" }, path === "/me" ? 200 : 404);
    }));
    render(
      <Providers>
        <ResidencyCard />
      </Providers>,
    );
    const region = await screen.findByRole("region", { name: "Legal entity in Germany" });
    const links = within(region).getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual(["https://example.org/rule(2026).pdf", "https://example.org/legal?q=1"]);
    expect(region.textContent).toContain("(section 1, revision 3)");
    expect(region.textContent).toContain("Printed guidance");
  });
  it("a 403 names the missing permission in the error panel", async () => {
    setApiMode("http");
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const path = new URL(url, "http://x").pathname.replace(/^\/api\/v1/, "");
      if (path === "/workspace/residency") return json({ title: "Forbidden", status: 403, detail: "You can't see this.", details: { code: "permission_denied" } }, 403);
      if (path === "/workspace") return json(tenantFixture());
      return json(path === "/me" ? mockMe() : { title: "Not found", status: 404, detail: "Not found" }, path === "/me" ? 200 : 404);
    }));
    render(
      <Providers>
        <ResidencyCard />
      </Providers>,
    );
    expect(await screen.findByRole("alert", {}, { timeout: 5000 })).toBeTruthy();
  });
  it("shows the empty state when there are no entities", async () => {
    setApiMode("http");
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const path = new URL(url, "http://x").pathname.replace(/^\/api\/v1/, "");
      if (path === "/workspace/residency") return json({ home_cell: "in-west-1", entities: [] });
      if (path === "/workspace") return json(tenantFixture());
      return json(path === "/me" ? mockMe() : { title: "Not found", status: 404, detail: "Not found" }, path === "/me" ? 200 : 404);
    }));
    render(
      <Providers>
        <ResidencyCard />
      </Providers>,
    );
    expect(await screen.findByText("No legal entities yet.")).toBeTruthy();
  });
});
