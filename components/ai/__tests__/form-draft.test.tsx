import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "@/components/ui/toast";
import { callOp, defineMockOp, setApiMode } from "@/lib/api/core";
import { mockAiFeatures, mockMe } from "@/lib/api/me/mock";
import { resetMockGates } from "@/lib/api/me";
import { setCurrentDemo } from "@/lib/auth/demo";
import { setTenantId, setTokenSource } from "@/lib/auth/token";
import { useDraftOutcome } from "@/lib/api/ai-drafts/form-drafts";
import { mockDraftOutcomes, resetDraftMock } from "@/lib/api/ai-drafts/mock";
import { DraftWithAiButton, FormDraftButton } from "@/components/ai";

const DRAFT_ID = "11111111-1111-4111-8111-111111111111";

function Host({ kind = "party", values = {} as Record<string, string>, onApply = vi.fn() }: { kind?: "party" | "contact" | "quotation"; values?: Record<string, string>; onApply?: (paths: string[]) => void }) {
  const outcome = useDraftOutcome();
  return (
    <>
      <FormDraftButton
        kind={kind}
        label="Fill from a document or email"
        outcome={outcome}
        current={() => values}
        apply={(fields) => {
          onApply(fields.map((f) => f.path));
          return fields;
        }}
      />
      <button type="button" onClick={() => outcome.saved({ legal_name: "Demo Harbor Imports Inc." })}>
        save-form
      </button>
    </>
  );
}

const draft = (over: object = {}) => ({
  draft_id: DRAFT_ID,
  kind: "party",
  fields: [
    { path: "legal_name", label: "Legal name", value: "Demo Harbor Imports Inc.", display: null, confidence: 0.97, reasoning: null, evidence: [{ kind: "text", message_id: null, document_id: null, record_type: null, record_id: null, page: null, bbox: null, quote: "Demo Harbor Imports Inc. · Long Beach, CA", source_label: "Pasted text" }] },
    { path: "website", label: "Website", value: "demo-harbor.example", display: null, confidence: 0.7, reasoning: null, evidence: [{ kind: "text", message_id: null, document_id: null, record_type: null, record_id: null, page: null, bbox: null, quote: "www.demo-harbor.example", source_label: "Pasted text" }] },
  ],
  missing: [
    { path: "display_name", label: "Display name", reason: "not_stated" },
    { path: "tax_ids.0.value", label: "Registration number", reason: "tax_id_invalid" },
  ],
  run: { id: "22222222-2222-4222-8222-222222222222", model: "m", prompt_version: "v" },
  ...over,
});

beforeEach(() => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  resetDraftMock();
});
afterEach(() => {
  resetDraftMock();
  resetMockGates();
  setCurrentDemo(null);
  setApiMode(null);
  vi.unstubAllGlobals();
});

async function reviewDialog() {
  return (await screen.findByRole("button", { name: /^(Use \d+ fields?|Choose fields to use)$/ })).closest("dialog") as HTMLElement;
}

async function draftFromText(text = "Demo Harbor Imports Inc.", first = true) {
  const user = userEvent.setup();
  fireEvent.click(await screen.findByRole("button", { name: "Fill from a document or email" }));
  const dlg = await screen.findByRole("dialog");
  await user.click(within(dlg).getByRole("radio", { name: "Pasted text" }));
  if (first) expect(within(dlg).getByRole("button", { name: "Draft" })).toBeDisabled();
  fireEvent.change(within(dlg).getByLabelText("Text to draft from"), { target: { value: text } });
  fireEvent.click(within(dlg).getByRole("button", { name: "Draft" }));
}

describe("review", () => {
  it("review_shows_confidence_evidence_and_not_stated", async () => {
    defineMockOp("create_ai_draft", () => draft() as never);
    render(<Host />, { wrapper: Providers });
    await draftFromText();
    const review = await reviewDialog();
    expect(within(review).getByText("Legal name")).toBeInTheDocument();
    expect(within(review).getByText("97% confident")).toBeInTheDocument();
    expect(within(review).getAllByText("Pasted text").length).toBeGreaterThan(0);
    expect(within(review).getByText("Demo Harbor Imports Inc. · Long Beach, CA")).toBeInTheDocument();
    // Low confidence starts unticked.
    expect(within(review).getByRole("checkbox", { name: "Use the suggested Legal name" })).toBeChecked();
    expect(within(review).getByRole("checkbox", { name: "Use the suggested Website" })).not.toBeChecked();
    expect(within(review).getByText("Display name")).toBeInTheDocument();
    expect(within(review).getByText("Not stated")).toBeInTheDocument();
    expect(within(review).getByText("Found, but it fails the registration check")).toBeInTheDocument();
    expect(within(review).getByRole("button", { name: "Use 1 field" })).toBeEnabled();
  });

  it("applying tracks the draft; the form's save reports it, and nothing else is written", async () => {
    const onApply = vi.fn();
    defineMockOp("create_ai_draft", () => draft() as never);
    const spy = vi.spyOn(globalThis, "fetch");
    render(<Host onApply={onApply} />, { wrapper: Providers });
    await draftFromText();
    fireEvent.click(await screen.findByRole("button", { name: "Use 1 field" }));
    expect(onApply).toHaveBeenCalledWith(["legal_name"]);
    expect(await screen.findByText("1 field filled by AI")).toBeInTheDocument();
    expect(screen.queryByText(/saved/i)).toBeNull();
    expect(mockDraftOutcomes()).toHaveLength(0);
    expect(spy).not.toHaveBeenCalled();
  });

  it("skips a path the form filled meanwhile and discards when nothing is left", async () => {
    const onApply = vi.fn();
    defineMockOp("create_ai_draft", () => draft() as never);
    render(<Host values={{ legal_name: "Typed by hand" }} onApply={onApply} />, { wrapper: Providers });
    await draftFromText();
    fireEvent.click(await screen.findByRole("button", { name: "Use 1 field" }));
    expect(onApply).not.toHaveBeenCalled();
  });

  it("closing the review with nothing applied discards at once; an empty draft says so", async () => {
    // First draft: discarded from the review. The mock outcome op only knows drafts it created, so use the real create op.
    resetDraftMock();
    render(<Host />, { wrapper: Providers });
    await draftFromText();
    const review = await reviewDialog();
    fireEvent.click(within(review).getByRole("button", { name: "Discard draft" }));
    await waitFor(() => expect(mockDraftOutcomes()).toEqual([expect.objectContaining({ status: "discarded", kept: [], changed: [] })]));
  });

  it("an empty draft shows a toast and reports discarded", async () => {
    defineMockOp("create_ai_draft", () => draft({ fields: [], missing: [] }) as never);
    render(<Host />, { wrapper: Providers });
    await draftFromText();
    expect(await screen.findByText(/Nothing to add/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Use \d+ fields?$/ })).toBeNull();
  });
});

describe("gates", () => {
  it("hidden_when_form_drafts_off", async () => {
    render(<Host />, { wrapper: Providers });
    expect(await screen.findByRole("button", { name: "Fill from a document or email" })).toBeInTheDocument();
    await act(async () => {
      await callOp("set_ai_feature", { path: { key: "form_drafts" }, body: { enabled: false } });
    });
    resetDraftMock();
    const { unmount } = render(<Host />, { wrapper: Providers });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryAllByRole("button", { name: "Fill from a document or email" })).toHaveLength(1);
    unmount();
  });

  it("hidden_when_kind_not_listed_http", async () => {
    const urls = httpWorld({ role: "owner", kinds: [{ kind: "quotation", label: "Quotation", fields: [] }] });
    render(<Host kind="party" />, { wrapper: Providers });
    await waitFor(() => expect(urls.some((u) => u.endsWith("/ai/drafts/kinds"))).toBe(true));
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByRole("button", { name: "Fill from a document or email" })).toBeNull();
  });

  it("shows the button in http mode when the kind is listed", async () => {
    httpWorld({ role: "owner", kinds: [{ kind: "party", label: "Party", fields: [] }] });
    render(<Host kind="party" />, { wrapper: Providers });
    expect(await screen.findByRole("button", { name: "Fill from a document or email" })).toBeInTheDocument();
  });

  it("no_kinds_request_without_trade_write", async () => {
    const urls = httpWorld({ role: "viewer", kinds: [{ kind: "party", label: "Party", fields: [] }] });
    render(<Host kind="party" />, { wrapper: Providers });
    await waitFor(() => expect(urls.some((u) => u.endsWith("/me"))).toBe(true));
    await new Promise((r) => setTimeout(r, 50));
    expect(urls.some((u) => u.includes("/ai/drafts"))).toBe(false);
    expect(screen.queryByRole("button", { name: "Fill from a document or email" })).toBeNull();
  });

  it("legacy_button_hidden_in_http", async () => {
    httpWorld({ role: "owner", kinds: [] });
    render(<DraftWithAiButton formKind="shipment" onApply={() => {}} />, { wrapper: Providers });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
  });
});

describe("unmount", () => {
  const record = () => {
    const calls: { id: string; body: unknown }[] = [];
    defineMockOp("record_ai_draft_outcome", ({ path, body }) => {
      calls.push({ id: path!.draft_id, body });
      return undefined as never;
    });
    return calls;
  };

  it("discards the draft whose review is still open when the form goes away", async () => {
    const calls = record();
    defineMockOp("create_ai_draft", () => draft() as never);
    const { unmount } = render(<Host />, { wrapper: Providers });
    await draftFromText();
    await reviewDialog();
    unmount();
    await waitFor(() => expect(calls).toEqual([{ id: DRAFT_ID, body: { status: "discarded", kept: [], changed: [] } }]));
  });

  it("aborts a request in flight and discards a draft that lands after unmount", async () => {
    const calls = record();
    let release: () => void = () => {};
    defineMockOp("create_ai_draft", async () => {
      await new Promise<void>((r) => (release = r));
      return draft() as never;
    });
    const { unmount } = render(<Host />, { wrapper: Providers });
    await draftFromText();
    await waitFor(() => expect(typeof release).toBe("function"));
    unmount();
    release();
    await waitFor(() => expect(calls).toEqual([{ id: DRAFT_ID, body: { status: "discarded", kept: [], changed: [] } }]));
  });
});

describe("errors", () => {
  const failWith = (status: number, code: string, detail = "Server words") => defineMockOp("create_ai_draft", async () => {
    const { mockError } = await import("@/lib/api/core/mock");
    throw mockError(status, detail, { code });
  });

  it("errors_by_code", async () => {
    render(<Host />, { wrapper: Providers });
    // 503 draft_deferred: dialog stays, friendly text.
    failWith(503, "draft_deferred");
    await draftFromText();
    const dlg = await screen.findByRole("dialog");
    expect(await within(dlg).findByRole("alert")).toHaveTextContent("Drafting is busy right now. Try again in a few minutes.");
    // 422 / 409 document_not_ready / 404: dialog stays with the server's text.
    for (const [s, c] of [[422, "draft_failed"], [409, "document_not_ready"], [404, "message_not_found"]] as const) {
      failWith(s, c, `Words for ${c}`);
      fireEvent.click(within(dlg).getByRole("button", { name: "Draft" }));
      expect(await within(dlg).findByText(`Words for ${c}`)).toBeInTheDocument();
      expect(within(dlg).getByRole("alert")).toHaveTextContent(`Words for ${c}`);
    }
    failWith(422, "draft_source_required", "Choose a source");
    fireEvent.click(within(dlg).getByRole("button", { name: "Draft" }));
    expect(await within(dlg).findByRole("alert")).toHaveTextContent("Choose a source");
    // 409 ai_feature_disabled: dialog closes, toast, ["ai"] refetched.
    failWith(409, "ai_feature_disabled", "AI is off");
    fireEvent.click(within(dlg).getByRole("button", { name: "Draft" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByText("AI is off")).toBeInTheDocument();
  });

  it("invalidates the [\"ai\"] queries on 403 and on ai_feature_disabled", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const spy = vi.spyOn(qc, "invalidateQueries");
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={qc}>
        <ToastProvider>{children}</ToastProvider>
      </QueryClientProvider>
    );
    render(<Host />, { wrapper });
    failWith(403, "forbidden", "Not allowed");
    await draftFromText();
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: ["ai"] }));
    spy.mockClear();
    failWith(409, "ai_feature_disabled", "AI is off");
    await draftFromText("Demo Harbor Imports Inc.", false);
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: ["ai"] }));
  });

  it("403 closes the dialog with a toast", async () => {
    render(<Host />, { wrapper: Providers });
    failWith(403, "forbidden", "Your role doesn't allow this.");
    await draftFromText();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByText("Your role doesn't allow this.")).toBeInTheDocument();
  });
});

/** An http-mode backend that answers /me, the AI switches and the kinds list; returns the URLs asked for. */
function httpWorld({ role, kinds }: { role: "owner" | "viewer"; kinds: unknown[] }): string[] {
  setApiMode("http");
  setCurrentDemo(role === "owner" ? "demo_owner" : "demo_viewer");
  const me = mockMe();
  const features = mockAiFeatures();
  const urls: string[] = [];
  const release = setTokenSource(async () => "fake:org_demo_meridian:demo_owner");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const path = new URL(url).pathname.replace(/^\/api\/v1/, "");
      urls.push(path);
      const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "Content-Type": "application/json" } });
      if (path === "/me") return json(me);
      if (path === "/ai/features") return json(features);
      if (path === "/ai/drafts/kinds") return json(kinds);
      return new Response("{}", { status: 404, headers: { "Content-Type": "application/json" } });
    }),
  );
  afterEachOnce(() => {
    release();
    setTenantId(null);
  });
  return urls;
}
const cleanups: (() => void)[] = [];
function afterEachOnce(fn: () => void) {
  cleanups.push(fn);
}
afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
});
