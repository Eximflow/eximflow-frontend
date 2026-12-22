/** Report the problem, Contact support and Ask for access on the real API (ticket #31). */
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { ApiError } from "@/lib/api/core";
import { setApiMode } from "@/lib/api/core/config";
import { ERROR_REPORT_MESSAGE, resetSupportMock } from "@/lib/api/support";
import { setCurrentDemo } from "@/lib/auth/demo";

let pathname = "/shipments";
const close = vi.fn();
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));
vi.mock("@/components/shell/shell-context", () => ({
  useShell: () => ({ surface: "support", close, open: vi.fn(), openPalette: vi.fn() }),
}));
vi.mock("@/components/shell/session", () => ({
  useShellSession: () => ({ subject: "me", user: { role: "member", email: "me@example.com", name: "Me" } }),
  adminsFor: () => [],
}));

import { ErrorScreen, NoAccess } from "@/components/shell/states";
import { SupportDrawer } from "@/components/shell/help-menu";

type Call = { url: string; method: string; body: Record<string, unknown> };
let calls: Call[] = [];

function stub(respond: (c: Call) => { status: number; body: unknown }) {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.url;
      const call: Call = { url, method: (init?.method ?? "GET").toUpperCase(), body: init?.body ? JSON.parse(String(init.body)) : {} };
      calls.push(call);
      const r = respond(call);
      return new Response(JSON.stringify(r.body), { status: r.status, headers: { "content-type": r.status >= 400 ? "application/problem+json" : "application/json" } });
    }),
  );
}
const supOk = { status: 201, body: { id: "0193a1b2-0000-7000-8000-000000000001", kind: "error_report", created_at: "2026-12-08T09:14:00Z", reference: "SUP-7Q2K9M1A" } };
const limited = { status: 429, body: { type: "https://eximflow.online/problems/rate-limited", title: "Too many requests", status: 429, traceId: "f00d" } };

beforeEach(() => {
  setApiMode("http");
  setCurrentDemo("demo_owner");
  resetSupportMock();
  pathname = "/shipments";
  close.mockClear();
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("support and access on the shell (#31)", () => {
  it("ac1_report_sends_error_report_with_reference_and_shows_sup", async () => {
    stub(() => supOk);
    const error = new ApiError({ title: "Not found", status: 404, traceId: "abc123", detail: "Shipment not found." });
    renderWithProviders(<ErrorScreen error={error} reset={() => {}} />);
    expect(screen.getByText("Reference abc123")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Report the problem" }));
    await waitFor(() => expect(screen.getAllByText("Request saved. SUP-7Q2K9M1A · Email delivery is unconfirmed. For help, email hello@eximflow.online.").length).toBeGreaterThan(0));
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toMatch(/\/api\/v1\/support\/requests$/);
    expect(calls[0].body).toMatchObject({ kind: "error_report", error_reference: "abc123", page: "/shipments" });
    expect(String(calls[0].body.message).startsWith(ERROR_REPORT_MESSAGE)).toBe(true);
    expect(screen.getByRole("button", { name: "Report the problem" })).toBeDisabled();
  });

  it("ac1_report_falls_back_to_digest_then_null", async () => {
    stub(() => supOk);
    const { unmount } = renderWithProviders(<ErrorScreen error={Object.assign(new Error("boom"), { digest: "4021" })} reset={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Report the problem" }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].body.error_reference).toBe("4021");
    expect(calls[0].body.message).toBe(`${ERROR_REPORT_MESSAGE}\n\nboom`);
    unmount();

    stub(() => supOk);
    renderWithProviders(<ErrorScreen error={new Error("")} reset={() => {}} />);
    expect(screen.queryByText(/^Reference/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Report the problem" }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].body.error_reference).toBeNull();
    expect(calls[0].body.message).toBe(ERROR_REPORT_MESSAGE);
  });

  it("ac2_contact_support_sends_question_and_quotes_reference", async () => {
    pathname = "/payments";
    stub(() => supOk);
    renderWithProviders(<SupportDrawer />);
    const box = await screen.findByRole("textbox");
    fireEvent.change(box, { target: { value: "Where is my invoice?" } });
    fireEvent.click(screen.getByRole("button", { name: "Save request" }));
    await waitFor(() => expect(close).toHaveBeenCalled());
    expect(calls[0].body).toEqual({ kind: "question", message: "Where is my invoice?", page: "/payments" });
    expect(await screen.findByText("Request saved. SUP-7Q2K9M1A · Email delivery is unconfirmed. For help, email hello@eximflow.online.")).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveValue("");
  });

  it("ac3_ask_for_access_shows_people_notified", async () => {
    pathname = "/purchasing/new";
    stub(() => ({ status: 202, body: { requested_at: "2026-12-08T09:15:00Z", notified: 3, already_requested: false } }));
    renderWithProviders(<NoAccess permission="trade:write" what="New purchase order" />);
    fireEvent.click(screen.getByRole("button", { name: "Ask for access" }));
    expect(await screen.findByText("Sent to 3 people")).toBeInTheDocument();
    expect(calls[0].url).toMatch(/\/api\/v1\/access-requests$/);
    expect(calls[0].body).toEqual({ path: "/purchasing/new", what: "New purchase order" });
    const done = screen.getByRole("button", { name: "Access requested" });
    expect(done).toBeDisabled();
  });

  it("ac3_repeat_request_says_already_asked", async () => {
    stub(() => ({ status: 202, body: { requested_at: "2026-12-08T09:15:00Z", notified: 0, already_requested: true } }));
    renderWithProviders(<NoAccess permission="trade:write" />);
    fireEvent.click(screen.getByRole("button", { name: "Ask for access" }));
    expect(await screen.findByText("You already asked for this page today. The owners and admins have it.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Access requested" })).toBeDisabled();
  });

  it("ac4_rate_limited_says_try_later", async () => {
    stub(() => limited);
    renderWithProviders(<NoAccess permission="trade:write" />);
    fireEvent.click(screen.getByRole("button", { name: "Ask for access" }));
    expect(await screen.findByText("You’ve sent several requests. Try again later.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ask for access" })).toBeEnabled();
  });

  it("ac4_rate_limited_drawer_keeps_text_and_says_try_later", async () => {
    stub(() => limited);
    renderWithProviders(<SupportDrawer />);
    fireEvent.change(await screen.findByRole("textbox"), { target: { value: "Help" } });
    fireEvent.click(screen.getByRole("button", { name: "Save request" }));
    expect(await screen.findByText("You’ve sent several requests. Try again later.")).toBeInTheDocument();
    expect(close).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox")).toHaveValue("Help");
  });

  it("ac4_other_error_keeps_the_drawer_text", async () => {
    stub(() => ({ status: 409, body: { title: "Conflict", status: 409, detail: "Support is closed right now." } }));
    renderWithProviders(<SupportDrawer />);
    const box = await screen.findByRole("textbox");
    fireEvent.change(box, { target: { value: "Where is my invoice?" } });
    fireEvent.click(screen.getByRole("button", { name: "Save request" }));
    await waitFor(() => expect(calls).toHaveLength(1));
    await waitFor(() => expect(screen.getByRole("button", { name: "Save request" })).toBeEnabled());
    expect(close).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox")).toHaveValue("Where is my invoice?");
  });
});
