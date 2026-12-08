import "@/components/ui/__tests__/helpers";
import { fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { mockAiFeatures } from "@/lib/api/me/mock";
import { toCatalogue } from "@/lib/api/reports/adapt";
import { searchParamsToViewState } from "@/lib/api/reports/logic";
import { setCurrentDemo } from "@/lib/auth/demo";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/reports",
  useSearchParams: () => new URLSearchParams(),
}));

const { AskReportDialog, useAskAvailable } = await import("../ai");

const col = (key: string, type: string, extra: Record<string, unknown> = {}) => ({ key, label: key, type, sortable: true, summable: false, ...extra });
const flt = (key: string, label: string, type: string, extra: Record<string, unknown> = {}) => ({ key, label, type, multiple: false, parameter: false, ...extra });

const AGEING = {
  key: "receivables-ageing",
  title: "Receivables ageing",
  description: "",
  screen: "RPT-06",
  columns: [col("invoice_ref", "ref", { link_type: "invoice" }), col("currency", "text"), col("days_overdue", "integer"), col("bucket", "text")],
  filters: [
    flt("currency", "Currency", "currency"),
    flt("overdue_only", "Overdue only", "flag"),
    flt("rate_source", "Rate source", "enum", { parameter: true, options: [{ code: "reference", label: "Reference" }] }),
  ],
  group_by: [
    { key: "customer", label: "Customer" },
    { key: "bucket", label: "Bucket" },
  ],
  default_sort: "due_date",
  formats: ["csv"],
};
const CATALOGUE = { base_currency: "INR", time_zone: "Asia/Kolkata", items: [AGEING] };

const base = {
  id: "01938a00-0000-7000-8000-000000000001",
  question: "q",
  status: "answered",
  report_key: "receivables-ageing",
  title: "Receivables ageing",
  query: { filters: { currency: "USD", overdue_only: true, rate_source: "reference" }, group_by: "bucket", sort: "-days_overdue" },
  explanation: "Overdue invoices in USD, by bucket.",
  confidence: 0.9,
  alternatives: [] as unknown[],
  dropped: [] as unknown[],
};
const alt = (report_key: string, title: string) => ({ report_key, title, explanation: `${title} explained` });
const none = { filters: {}, group_by: null, sort: null };

let askResponse: () => Response = () => json(base);
let permissions = ["trade:read"];
let reportQuestions = true;
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

function stub() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | Request) => {
      const url = new URL(typeof input === "string" ? input : input.url, "http://x");
      if (url.pathname.endsWith("/reports/ask")) return askResponse();
      if (url.pathname.endsWith("/reports")) return json(CATALOGUE);
      if (url.pathname.endsWith("/ai/features")) {
        const f = mockAiFeatures();
        return json({ ...f, features: f.features.map((x) => (x.key === "report_questions" ? { ...x, enabled: reportQuestions } : x)) });
      }
      if (url.pathname.endsWith("/me")) return json({ permissions, role: "owner" });
      return json({}, 404);
    }),
  );
}

beforeEach(() => {
  setApiMode("http");
  setCurrentDemo("demo_owner");
  askResponse = () => json(base);
  permissions = ["trade:read"];
  reportQuestions = true;
  push.mockReset();
  stub();
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

async function ask(text = "overdue invoices in USD") {
  render(
    <Providers>
      <AskReportDialog open onClose={vi.fn()} titleOf={(k) => k} />
    </Providers>,
  );
  fireEvent.change(await screen.findByRole("textbox", { name: "Your question" }), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Find the report" }));
}

describe("ask in words dialog (#55)", () => {
  it("ac2_open_applies_filters_group_sort", async () => {
    await ask();
    fireEvent.click(await screen.findByRole("button", { name: "Open this report" }));
    expect(push).toHaveBeenCalledTimes(1);
    const href = String(push.mock.calls[0][0]);
    expect(href.startsWith("/reports/ageing?")).toBe(true);
    const entry = toCatalogue(CATALOGUE as never).items[0];
    const { state } = searchParamsToViewState(entry, new URL(href, "http://x").searchParams);
    expect(state.filters).toEqual({ currency: "USD", overdue_only: true });
    expect(state.group_by).toBe("bucket");
    expect(state.sort).toBe("-days_overdue");
    expect(new URL(href, "http://x").searchParams.get("rate")).toBe("reference");
  });

  it("ac2_alternatives_as_chips_and_dropped_line", async () => {
    askResponse = () =>
      json({
        ...base,
        alternatives: [alt("order-book", "Order book"), alt("sales", "Sales"), alt("lc", "LC")],
        dropped: [{ key: "sort", reason: "unknown_sort" }],
      });
    await ask();
    expect(await screen.findByText("Not applied: Sort")).toBeInTheDocument();
    const chips = document.querySelectorAll("[data-ask-alternative]");
    expect(chips).toHaveLength(3);
    expect(chips[0]).toHaveAttribute("href", "/reports/order-book");
    expect(chips[0]).toHaveAttribute("title", "Order book explained");
    expect(chips[0].className).toContain("max-md:min-h-9");
  });

  it("ac3_unsupported_shows_closest_link_and_chips", async () => {
    askResponse = () =>
      json({ ...base, status: "unsupported", report_key: null, title: null, query: none, confidence: 0, explanation: "No report forecasts exchange rates.", alternatives: [alt("receivables-ageing", "Receivables ageing"), alt("sales", "Sales")] });
    await ask("what will the rupee do");
    expect(await screen.findByText("No report answers that question yet.")).toBeInTheDocument();
    expect(screen.getByText("No report forecasts exchange rates.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Closest report: ageing" })).toHaveAttribute("href", "/reports/ageing");
    expect(screen.getByText("Other reports to try")).toBeInTheDocument();
    const chips = document.querySelectorAll("[data-ask-alternative]");
    expect(chips).toHaveLength(1);
    expect(chips[0]).toHaveAttribute("href", "/reports/sales");
    expect(screen.queryByRole("button", { name: "Open this report" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Find the report" })).toBeInTheDocument();
  });

  it("ac3_failed_shows_manual_path", async () => {
    const sentence = "We couldn't match your question to a report. Open the report and set its filters yourself.";
    askResponse = () => json({ ...base, status: "failed", report_key: null, title: null, query: none, confidence: 0, explanation: sentence });
    await ask("anything at all");
    const box = await screen.findByRole("status");
    expect(box).toHaveTextContent(sentence);
    expect(screen.getByRole("button", { name: "Find the report" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open this report" })).not.toBeInTheDocument();
  });

  it("ac4_hidden_without_feature_or_permission", async () => {
    const wrapper = ({ children }: { children: ReactNode }) => <Providers>{children}</Providers>;
    const on = renderHook(() => useAskAvailable(), { wrapper });
    await waitFor(() => expect(on.result.current).toBe(true));
    on.unmount();

    reportQuestions = false;
    const off = renderHook(() => useAskAvailable(), { wrapper });
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(off.result.current).toBe(false);
    off.unmount();

    reportQuestions = true;
    permissions = ["tenant:read"];
    const noPerm = renderHook(() => useAskAvailable(), { wrapper });
    await new Promise((r) => setTimeout(r, 50));
    expect(noPerm.result.current).toBe(false);
  });

  it("ac4_409_shows_ai_off", async () => {
    askResponse = () => json({ type: "about:blank", title: "Conflict", status: 409, details: { code: "ai_feature_disabled", feature: "report_questions" } }, 409);
    await ask();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("AI is off for this workspace. Pick a report from the list instead.");
  });

  it("ac4_other_errors_and_min_length", async () => {
    render(
      <Providers>
        <AskReportDialog open onClose={vi.fn()} titleOf={(k) => k} />
      </Providers>,
    );
    const box = await screen.findByRole("textbox", { name: "Your question" });
    const button = screen.getByRole("button", { name: "Find the report" });
    expect(button).toBeDisabled();
    fireEvent.change(box, { target: { value: "  ab " } });
    expect(button).toBeDisabled();
    expect(box).toHaveAttribute("maxlength", "500");
    askResponse = () => json({ type: "about:blank", title: "Server error", status: 500 }, 500);
    fireEvent.change(box, { target: { value: "abc" } });
    expect(button).toBeEnabled();
    fireEvent.click(button);
    const alert = await screen.findByRole("alert");
    expect(alert).not.toHaveTextContent("AI is off for this workspace");
    expect(alert.textContent?.length).toBeGreaterThan(0);
  });
});
