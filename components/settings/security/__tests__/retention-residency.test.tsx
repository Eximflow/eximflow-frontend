import "@/components/ui/__tests__/helpers";
import { render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { setCurrentDemo } from "@/lib/auth/demo";
import { workspaceMock } from "@/lib/api/workspace/mock";
import { tenantFixture } from "@/lib/api/workspace/fixtures";
import { mockMe } from "@/lib/api/me/mock";
import { mockResidency, mockRetentionSummary, residencyKeys } from "@/lib/api/workspace/residency";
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
    expect(rows[0]!.textContent).toMatch(/Accounting vouchers \(DE\)/);
    expect(rows[1]!.textContent).toMatch(/EximFlow default: 10 years/);
    expect(rows[1]!.textContent).toMatch(/start date assumed/);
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
  it("the banner shows the rows once a deletion is scheduled (mock serves the same shape)", async () => {
    await workspaceMock.requestDeletion(tenantFixture().name);
    render(
      <Providers>
        <DeletionBanner />
      </Providers>,
    );
    expect(await screen.findByText("Kept after deletion")).toBeTruthy();
    expect(mockRetentionSummary().length).toBeGreaterThan(0);
    expect((await workspaceMock.deletionRequest())?.retention_summary).toHaveLength(mockRetentionSummary().length);
  });
});

describe("residency card (AC2, AC3, AC4)", () => {
  it("shows each entity with suggested regions, rules, a warn note on mismatch and the to-verify tag", async () => {
    render(
      <Providers>
        <ResidencyCard />
      </Providers>,
    );
    const de = await screen.findByRole("region", { name: "Legal entity in DE" });
    expect(de.textContent).toMatch(/Suggested regions: European Union \(Frankfurt\)/);
    expect(de.textContent).toMatch(/not in a suggested region/);
    expect(de.textContent).toMatch(/Rule to verify/);
    expect(de.textContent).toMatch(/Your duty as data controller:/);
    const link = within(de).getByRole("link", { name: "Source 1" });
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toMatch(/noopener/);
    const inn = screen.getByRole("region", { name: "Legal entity in IN" });
    expect(inn.textContent).not.toMatch(/not in a suggested region/);
    expect(inn.textContent).not.toMatch(/Rule to verify/);
  });
  it("shows an error state with retry when the API fails (http)", async () => {
    setApiMode("http");
    const me = mockMe();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const path = new URL(url, "http://x").pathname.replace(/^\/api\/v1/, "");
        if (path === "/me") return json(me);
        if (path === "/workspace") return json(tenantFixture());
        if (path === "/workspace/residency") return json({ title: "Server error", status: 500, detail: "Boom" }, 500);
        return json({ title: "Not found", status: 404, detail: "Not found" }, 404);
      }),
    );
    render(
      <Providers>
        <ResidencyCard />
      </Providers>,
    );
    await waitFor(() => expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy(), { timeout: 5000 });
  });
  it("shows the empty state when there are no entities", async () => {
    setApiMode("http");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const path = new URL(url, "http://x").pathname.replace(/^\/api\/v1/, "");
        if (path === "/workspace/residency") return json({ home_cell: "in-west-1", entities: [] });
        if (path === "/workspace") return json(tenantFixture());
        return json(mockMe());
      }),
    );
    render(
      <Providers>
        <ResidencyCard />
      </Providers>,
    );
    expect(await screen.findByText("No legal entities yet.")).toBeTruthy();
    expect(residencyKeys.detail()).toBeTruthy();
    expect(mockResidency().entities.length).toBe(2);
  });
});
