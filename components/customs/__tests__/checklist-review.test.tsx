import "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import type { ChecklistComparison, ChecklistFinding, Checklist, CustomsJob } from "@/lib/api/customs";
import { ChecklistReview } from "../checklist-review";

const gate = vi.hoisted(() => ({ perms: ["trade:write"] as string[], ai: true }));
vi.mock("@/lib/permissions", async (orig) => ({ ...(await orig<typeof import("@/lib/permissions")>()), usePermission: (p: string) => gate.perms.includes(p) }));
vi.mock("@/lib/api/me", async (orig) => ({ ...(await orig<typeof import("@/lib/api/me")>()), useAiFeature: () => ({ enabled: gate.ai, loading: false, reason: null, manual: null, feature: null }) }));
vi.mock("@/components/patterns", () => ({ useDocumentFileUrl: () => ({ data: null }) }));
vi.mock("@/components/ui/documents", () => ({ PdfViewer: () => <div data-testid="pdf" /> }));
const corrected = vi.hoisted(() => ({ calls: [] as unknown[], release: null as null | (() => void), fields: undefined as unknown }));
vi.mock("@/lib/api/documents/hooks", () => ({
  useDocumentFields: () => ({ data: corrected.fields }),
  useCorrectField: (documentId: string) => ({
    mutateAsync: (arg: unknown) => {
      corrected.calls.push({ documentId, ...(arg as object) });
      return new Promise<void>((resolve) => {
        corrected.release = resolve;
      });
    },
  }),
}));

const SHIPMENT = "sh000000-0000-4000-8000-000000000007";
const shipment = { id: SHIPMENT, ref: "EXP-0412", direction: "export", originCountry: "IN", destinationCountry: "AE", counterparty: "Demo Noor", currency: "USD", value: "47000.00", shippedOn: null, closed: false, salesOrderId: null, portOfLoading: "INNSA", cargo: "Rice" } as const;

const finding = (n: number, o: Partial<ChecklistFinding> = {}): ChecklistFinding => ({
  id: `f${n}`,
  field_key: `k${n}`,
  label: `Field ${n}`,
  row_ref: null,
  result: "match",
  rule: "equal",
  checklist_value: `C${n}`,
  our_value: `O${n}`,
  our_source: "CI",
  document_field_id: null,
  checklist_confirmed: true,
  round_status: null,
  decision: null,
  decision_note: null,
  decided_by: null,
  decided_at: null,
  version: 1,
  ...o,
});

function summarise(findings: ChecklistFinding[]): ChecklistComparison["summary"] {
  const n = (f: (x: ChecklistFinding) => boolean) => findings.filter(f).length;
  return {
    match: n((f) => f.result === "match"),
    blocking: n((f) => f.result === "blocking"),
    check: n((f) => f.result === "check"),
    not_read: n((f) => f.result === "not_read"),
    no_reference: n((f) => f.result === "no_reference"),
    open_blocking: n((f) => f.result === "blocking" && (f.decision === null || f.decision === "ask_broker")),
    fixed: n((f) => f.round_status === "fixed"),
    still_open: n((f) => f.round_status === "still_open"),
    changed_unasked: n((f) => f.round_status === "changed_unasked"),
  };
}

function comparison(findings: ChecklistFinding[], o: Partial<ChecklistComparison> = {}): ChecklistComparison {
  return { checklist_id: "cl1", version_no: 1, document_id: "doc1", status: "pending", compared_at: "2026-12-09T11:02:00Z", previous_version_no: null, summary: summarise(findings), findings, suggested_corrections: [], ...o };
}

const checklistOf = (versionNo = 1, status: Checklist["status"] = "pending"): Checklist => ({ id: "cl1", version_no: versionNo, document_id: "doc1", file_name: "checklist.pdf", note: null, status, corrections: [], decided_at: null, decided_by: null, decision_note: null, created_at: "2026-12-01T00:00:00Z", created_by: null });
const jobOf = (checklists: Checklist[]) => ({ id: "j1", checklists }) as unknown as CustomsJob;

interface Call {
  method: string;
  path: string;
  body: unknown;
  ifMatch: string | null;
}
const calls: Call[] = [];
type Route = (call: Call) => Response | Promise<Response> | undefined;
let routes: Route[] = [];
let current: ChecklistComparison;

const ok = (body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json", ...headers } });
const problem = (status: number, code: string, detail: string, details: Record<string, unknown> = {}) => new Response(JSON.stringify({ title: detail, status, detail, code, details: { code, ...details } }), { status, headers: { "content-type": "application/problem+json" } });
const compareCalls = () => calls.filter((c) => c.method === "POST" && c.path.endsWith("/comparison")).length;
const getCalls = () => calls.filter((c) => c.method === "GET" && c.path.endsWith("/comparison")).length;

function serve() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | Request, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input.url, "http://localhost");
      const call: Call = { method: (init?.method ?? "GET").toUpperCase(), path: url.pathname.replace("/api/v1", ""), body: init?.body ? JSON.parse(String(init.body)) : undefined, ifMatch: new Headers(init?.headers).get("if-match") };
      calls.push(call);
      for (const r of routes) {
        const res = r(call);
        if (res) return res;
      }
      if (call.path.endsWith("/comparison")) {
        if (call.method === "POST") current = { ...current, compared_at: current.compared_at ?? "2026-12-09T11:05:00Z" };
        return ok(current);
      }
      if (call.path.endsWith("/decision")) return ok({ id: "cl1", version_no: 1, status: "approved", corrections: [], file_name: null });
      return problem(404, "not_found", `unexpected ${call.method} ${call.path}`);
    }),
  );
}

function show(c: ChecklistComparison, opts: { checklist?: Checklist; checklists?: Checklist[]; onClose?: () => void } = {}) {
  current = c;
  const checklist = opts.checklist ?? checklistOf(c.version_no);
  return render(
    <Providers>
      <ChecklistReview open onClose={opts.onClose ?? (() => {})} checklist={checklist} job={jobOf(opts.checklists ?? [checklist])} shipment={shipment} />
    </Providers>,
  );
}

beforeEach(() => {
  calls.length = 0;
  routes = [];
  corrected.calls = [];
  corrected.release = null;
  corrected.fields = undefined;
  gate.perms = ["trade:write"];
  gate.ai = true;
  setApiMode("http");
  setCurrentDemo(null);
  serve();
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

const approveBtn = () => screen.getByRole("button", { name: "Approve checklist" }) as HTMLButtonElement;

describe("checklist review (#228)", () => {
  it("ac1_loads_and_compares_once", async () => {
    routes.push((c) => {
      if (c.method === "POST" && c.path.endsWith("/comparison")) {
        current = comparison([finding(1, { result: "blocking" }), finding(2)], { compared_at: "2026-12-09T11:05:00Z" });
        return ok(current);
      }
      return undefined;
    });
    show(comparison([], { compared_at: null }));
    expect(screen.getAllByLabelText("Checking the checklist").length).toBeGreaterThan(0);
    // never compared: it compares once and shows what the compare answered
    expect(await screen.findByText("Field 1")).toBeTruthy();
    await new Promise((r) => setTimeout(r, 50));
    expect(compareCalls()).toBe(1);
    expect(getCalls()).toBe(1);
  });

  it("ac1_loads_and_compares_once: the findings and counts", async () => {
    const compared = comparison([finding(1, { result: "blocking" }), finding(2), finding(3)]);
    routes.push((c) => (c.method === "GET" ? ok(compared) : undefined));
    show(compared);
    expect(await screen.findByText("Field 1")).toBeTruthy();
    expect(compareCalls()).toBe(0);
    expect(getCalls()).toBe(1);
    expect(screen.getByRole("button", { name: /^Match\s*2$/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Blocking\s*1$/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Compare again" }));
    await waitFor(() => expect(compareCalls()).toBe(1));
  });

  it("ac1_reading_in_progress_state", async () => {
    let first = true;
    routes.push((c) => {
      if (c.method === "POST" && c.path.endsWith("/comparison") && first) {
        first = false;
        return problem(409, "checklist_reading", "Still reading", { status: "reading" });
      }
      return undefined;
    });
    show(comparison([], { compared_at: null }));
    expect(await screen.findByText("Still reading the checklist")).toBeTruthy();
    current = comparison([finding(1)]);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Field 1")).toBeTruthy();
    expect(screen.queryByText("Still reading the checklist")).toBeNull();
    expect(compareCalls()).toBe(2);
  });

  it("ac2_rows_and_filters", async () => {
    const all = [
      finding(1, { result: "blocking", checklist_value: "<b>950</b> KGS", our_value: "1000 KGS", our_source: "MASTER", checklist_confirmed: false }),
      finding(2, { result: "check", our_source: "PL" }),
      finding(3, { result: "match", our_source: "declaration" }),
      finding(4, { result: "not_read", checklist_value: null, our_source: "registration:IEC" }),
      finding(5, { result: "no_reference", our_value: null, our_source: null }),
      finding(6, { result: "check", decision: "dismissed" }),
    ];
    show(comparison(all));
    expect(await screen.findByText("Field 1")).toBeTruthy();
    // default: blocking + check not yet decided
    expect(screen.getByRole("button", { name: /^Needs a decision\s*2$/ }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("Field 2")).toBeTruthy();
    expect(screen.queryByText("Field 3")).toBeNull();
    expect(screen.queryByText("Field 6")).toBeNull();
    // both values with their source; the outside value is plain text, never markup
    expect(screen.getByText("<b>950</b> KGS")).toBeTruthy();
    expect(document.querySelector("li b")).toBeNull();
    expect(screen.getByText("1000 KGS")).toBeTruthy();
    expect(screen.getByText("Shipment")).toBeTruthy();
    expect(screen.getByText("Packing list")).toBeTruthy();
    expect(screen.getByText("Read by AI, not checked yet")).toBeTruthy();
    expect(screen.getByText("Blocking", { selector: "span" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^All\s*6$/ }));
    expect(screen.getByText("Declaration")).toBeTruthy();
    expect(screen.getByText("Registration: IEC")).toBeTruthy();
    expect(screen.getByText("Nothing to compare with", { selector: "span:not(.inline-flex)" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Match\s*1$/ }));
    expect(screen.getByText("Field 3")).toBeTruthy();
    expect(screen.queryByText("Field 1")).toBeNull();
  });

  it("ac2_empty_state", async () => {
    show(comparison([]));
    expect(await screen.findByText("Nothing to compare yet")).toBeTruthy();
    expect(compareCalls()).toBe(0);
  });

  it("ac3_typed_value_resolves_not_read", async () => {
    corrected.fields = { groups: [{ fields: [{ key: "shipper.bank_code", row_index: null, version: 3 }] }] };
    let open!: () => void;
    const gateCompare = new Promise<void>((r) => (open = r));
    routes.push((c) => {
      if (c.method === "POST" && c.path.endsWith("/comparison")) {
        return gateCompare.then(() => {
          current = comparison([finding(1, { result: "match", field_key: "shipper.bank_code", label: "AD code", checklist_value: "0510005", our_value: "0510005" })]);
          return ok(current);
        });
      }
      return undefined;
    });
    show(comparison([finding(1, { result: "not_read", field_key: "shipper.bank_code", label: "AD code", checklist_value: null, our_value: "0510005" })]));
    const input = await screen.findByLabelText("What the checklist says for AD code");
    fireEvent.change(input, { target: { value: "0510005" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(corrected.calls).toHaveLength(1));
    // the existing field row is versioned: its version goes with the correction (no 428)
    expect(corrected.calls[0]).toMatchObject({ documentId: "doc1", field: { key: "shipper.bank_code", row_index: null, version: 3 }, value: "0510005" });
    // nothing says "Saved" before the API answers 200, and the check has not run again
    expect(screen.queryByText("Saved")).toBeNull();
    expect(compareCalls()).toBe(0);
    corrected.release?.();
    expect(await screen.findByText("Saved")).toBeTruthy();
    await waitFor(() => expect(compareCalls()).toBe(1));
    // the check runs again and the row updates: the value now reads as the checklist's own, with no input
    open();
    await waitFor(() => expect(screen.queryByLabelText("What the checklist says for AD code")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: /^All/ }));
    expect(await screen.findByText("Match", { selector: "span" })).toBeTruthy();
  });

  it("ac4_decide_with_if_match", async () => {
    const user = userEvent.setup();
    const f = finding(1, { result: "blocking", label: "Item 1: Quantity", version: 3 });
    show(comparison([f]));
    await user.click(await screen.findByRole("button", { name: "Decide Item 1: Quantity" }));
    await user.click(await screen.findByRole("button", { name: "Ask the broker to correct" }));
    await user.type(within(screen.getByRole("group", { name: "Ask the broker to correct" })).getByRole("textbox"), "1,000 KGS per packing list");
    routes.push((c) => {
      if (c.path.endsWith("/findings/f1/decision")) {
        current = comparison([{ ...f, decision: "ask_broker", decision_note: "1,000 KGS per packing list", version: 4 }], { suggested_corrections: [{ field: "Item 1: Quantity", found: "C1", expected: "O1", note: "1,000 KGS per packing list" }] });
        return ok(current.findings[0]);
      }
      return undefined;
    });
    await user.click(screen.getByRole("button", { name: "Save decision" }));
    const post = await waitFor(() => {
      const c = calls.find((x) => x.path.endsWith("/findings/f1/decision"));
      expect(c).toBeTruthy();
      return c!;
    });
    expect(post.method).toBe("POST");
    expect(post.path).toBe(`/shipments/${SHIPMENT}/customs-job/checklists/1/findings/f1/decision`);
    expect(post.ifMatch).toBe('W/"3"');
    expect(post.body).toEqual({ decision: "ask_broker", note: "1,000 KGS per packing list" });
    // the comparison is read again: the row shows the decision and the correction count follows
    await screen.findByRole("button", { name: "Return with 1 correction" });
    fireEvent.click(screen.getByRole("button", { name: /^All\s*1$/ }));
    expect(await screen.findByText("Asked of the broker")).toBeTruthy();
  });

  it("ac4_conflict_reloads", async () => {
    const user = userEvent.setup();
    show(comparison([finding(1, { result: "check", label: "Consignee" })]));
    routes.push((c) => (c.path.endsWith("/findings/f1/decision") ? problem(412, "precondition_failed", "stale", { current_version: 2 }) : undefined));
    await user.click(await screen.findByRole("button", { name: "Decide Consignee" }));
    await user.click(await screen.findByRole("button", { name: "Not important" }));
    const before = getCalls();
    await user.click(screen.getByRole("button", { name: "Save decision" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Changed by someone else; review again");
    await waitFor(() => expect(getCalls()).toBeGreaterThan(before));
  });

  it("ac4_conflict_reloads: a decided version", async () => {
    const user = userEvent.setup();
    show(comparison([finding(1, { result: "check", label: "Consignee" })]));
    routes.push((c) => (c.path.endsWith("/findings/f1/decision") ? problem(409, "finding_not_decidable", "no") : undefined));
    await user.click(await screen.findByRole("button", { name: "Decide Consignee" }));
    await user.click(await screen.findByRole("button", { name: "Broker is right" }));
    await user.click(screen.getByRole("button", { name: "Save decision" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Only a blocking difference or a value worth a check can be decided.");
  });

  it("ac5_approve_disabled_while_blocking_open", async () => {
    show(comparison([finding(1, { result: "blocking" }), finding(2, { result: "blocking", decision: "ask_broker", version: 2 }), finding(3)]));
    await screen.findByText("Field 1");
    expect(approveBtn().disabled).toBe(true);
    expect(screen.getAllByText("2 blocking differences still open: decide each one first").length).toBeGreaterThan(0);
    expect(approveBtn().title).toBe("2 blocking differences still open: decide each one first");
    expect(calls.some((c) => c.path.endsWith("/decision") && !c.path.includes("findings"))).toBe(false);
  });

  it("ac5_approve_disabled_while_blocking_open: the API still refuses", async () => {
    show(comparison([finding(1, { result: "blocking", decision: "broker_right", version: 2 }), finding(2, { result: "blocking", decision: "dismissed", version: 2 }), finding(3)]));
    await screen.findByText("Field 1");
    expect(approveBtn().disabled).toBe(false);
    routes.push((c) => (c.method === "POST" && c.path.endsWith("/checklists/1/decision") ? problem(409, "checklist_blocking_differences", "blocked", { count: 1, finding_ids: ["f2"] }) : undefined));
    fireEvent.click(approveBtn());
    expect((await screen.findAllByText("1 blocking difference still open: decide each one first")).length).toBeGreaterThan(0);
    // the named row is the one highlighted (the filter moves to the blocking ones)
    await waitFor(() => expect(screen.getByRole("button", { name: /^Blocking/ }).getAttribute("aria-pressed")).toBe("true"));
    expect(screen.getByText("Field 2").closest("li")!.className).toContain("ring-block");
    expect(screen.getByText("Field 1").closest("li")!.className).not.toContain("ring-block");
  });

  it("ac5_return_sends_suggested_corrections", async () => {
    const onClose = vi.fn();
    const suggested = [{ field: "Item 1: Quantity", found: "950 KGS", expected: "1000 KGS", note: "Per packing list" }];
    const f = finding(1, { result: "blocking", decision: "ask_broker", label: "Item 1: Quantity", version: 2 });
    show(comparison([f], { suggested_corrections: suggested }), { onClose });
    const ret = (await screen.findByRole("button", { name: "Return with 1 correction" })) as HTMLButtonElement;
    expect(ret.disabled).toBe(false);
    fireEvent.change(screen.getByLabelText(/Note to the broker/), { target: { value: "Please resend" } });
    fireEvent.click(ret);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const post = calls.find((c) => c.method === "POST" && c.path.endsWith("/checklists/1/decision"))!;
    expect(post.body).toEqual({ decision: "return", corrections: [{ field: "Item 1: Quantity", found: "950 KGS", expected: "1000 KGS", note: "Per packing list" }], note: "Please resend" });
  });

  it("ac5_return_sends_suggested_corrections: nothing asked of the broker", async () => {
    show(comparison([finding(1, { result: "blocking", decision: "broker_right" })]));
    const ret = (await screen.findByRole("button", { name: "Return with 0 corrections" })) as HTMLButtonElement;
    expect(ret.disabled).toBe(true);
    expect(ret.title).toBe("Ask the broker to correct at least one difference first");
  });

  it("ac6_round_statuses", async () => {
    const all = [
      finding(1, { result: "blocking", round_status: "still_open", label: "Item 1: Quantity" }),
      finding(2, { result: "match", round_status: "fixed", label: "Invoice value" }),
      finding(3, { result: "blocking", round_status: "changed_unasked", label: "Port of loading" }),
      finding(4, { result: "match", label: "Currency" }),
    ];
    show(comparison(all, { version_no: 2, previous_version_no: 1 }), { checklist: checklistOf(2) });
    await screen.findByText("Item 1: Quantity");
    const strip = screen.getByRole("group", { name: "Since version 1" });
    expect(within(strip).getByText("Fixed · 1")).toBeTruthy();
    expect(within(strip).getByText("Asked for, still open · 1")).toBeTruthy();
    expect(within(strip).getByText("Changed without being asked · 1")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Changes since version 1\s*3$/ }));
    expect(screen.getByText("Invoice value")).toBeTruthy();
    expect(screen.getByText("Port of loading")).toBeTruthy();
    expect(screen.queryByText("Currency")).toBeNull();
    // the round chip sits on its row
    const row = screen.getByText("Port of loading").closest("li")!;
    expect(within(row).getByText("Changed without being asked")).toBeTruthy();
  });

  it("ac6_round_statuses: version 1 has no round strip", async () => {
    show(comparison([finding(1)]));
    await screen.findByText("Field 1");
    expect(screen.queryByRole("group", { name: /Since version/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Changes since/ })).toBeNull();
  });

  it("ac7_viewer_read_only", async () => {
    gate.perms = ["trade:read"];
    show(comparison([finding(1, { result: "blocking" }), finding(2, { result: "not_read", checklist_value: null })]));
    await screen.findByText("Field 1");
    expect(screen.getByText("You can view this checklist; a person with trade write access decides it")).toBeTruthy();
    for (const name of [/^Decide/, "Compare again", "Approve checklist", /^Return with/, "Save"]) expect(screen.queryByRole("button", { name })).toBeNull();
    expect(screen.queryByLabelText(/What the checklist says for/)).toBeNull();
    expect(screen.getAllByRole("button", { name: "Close" }).length).toBeGreaterThan(0);
  });

  it("ac7_viewer_read_only: never compared", async () => {
    gate.perms = ["trade:read"];
    show(comparison([], { compared_at: null }));
    expect(await screen.findByText("Not compared yet")).toBeTruthy();
    expect(compareCalls()).toBe(0);
  });

  it("ac7_viewer_read_only: a decided version", async () => {
    const decided = checklistOf(1, "approved");
    show(comparison([finding(1, { result: "blocking" })], { status: "approved" }), { checklist: decided });
    await screen.findByText("Field 1");
    expect(screen.getByText("This version is already decided.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve checklist" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Decide/ })).toBeNull();
  });

  it("ac7_ai_off_manual", async () => {
    gate.ai = false;
    show(comparison([finding(1, { result: "blocking", checklist_confirmed: false }), finding(2, { result: "not_read", checklist_value: null, label: "AD code" })]));
    await screen.findByText("Field 1");
    fireEvent.click(screen.getByRole("button", { name: /^All/ }));
    expect(screen.queryByText(/Read by AI/)).toBeNull();
    expect(screen.queryByText(/AI/)).toBeNull();
    expect(screen.getByLabelText("What the checklist says for AD code")).toBeTruthy();
  });

  it("ac4_conflict_reloads: the version was decided meanwhile", async () => {
    const user = userEvent.setup();
    show(comparison([finding(1, { result: "check", label: "Consignee" })]));
    routes.push((c) => (c.path.endsWith("/findings/f1/decision") ? problem(409, "checklist_decided", "decided") : undefined));
    await user.click(await screen.findByRole("button", { name: "Decide Consignee" }));
    await user.click(await screen.findByRole("button", { name: "Not important" }));
    await user.click(screen.getByRole("button", { name: "Save decision" }));
    expect((await screen.findByRole("alert")).textContent).toContain("This version is already decided.");
  });

  it("ac4: Cmd+Enter in the decision note saves the decision, not the whole checklist", async () => {
    const user = userEvent.setup();
    show(comparison([finding(1, { result: "blocking", label: "Consignee", decision: "ask_broker", version: 2 })], { suggested_corrections: [{ field: "Consignee", found: "C1", expected: "O1", note: null }] }));
    await user.click(await screen.findByRole("button", { name: "Decide Consignee" }));
    await user.click(await screen.findByRole("button", { name: "Broker is right" }));
    const note = within(screen.getByRole("group", { name: "Broker is right" })).getByRole("textbox");
    fireEvent.keyDown(note, { key: "Enter", metaKey: true });
    await waitFor(() => expect(calls.some((c) => c.path.endsWith("/findings/f1/decision"))).toBe(true));
    expect(calls.some((c) => c.method === "POST" && c.path.endsWith("/checklists/1/decision"))).toBe(false);
  });

  it("ac1_reading_in_progress_state: other errors show an error state with retry", async () => {
    let first = true;
    routes.push((c) => {
      if (c.method === "GET" && c.path.endsWith("/comparison") && first) {
        first = false;
        return problem(404, "not_found", "Checklist version not found.");
      }
      return undefined;
    });
    show(comparison([finding(1)]));
    const retry = await screen.findByRole("button", { name: /retry|try again/i });
    fireEvent.click(retry);
    expect(await screen.findByText("Field 1")).toBeTruthy();
  });

  it("ac1: Compare again that fails says why", async () => {
    show(comparison([finding(1)]));
    await screen.findByText("Field 1");
    routes.push((c) => (c.method === "POST" && c.path.endsWith("/comparison") ? problem(409, "checklist_not_latest", "newer") : undefined));
    fireEvent.click(screen.getByRole("button", { name: "Compare again" }));
    expect(await screen.findByText("A newer version exists; review that one.")).toBeTruthy();
  });

  it("ac5: the Return reason is visible text", async () => {
    show(comparison([finding(1, { result: "blocking", decision: "broker_right" })]));
    await screen.findByText("Field 1");
    expect(document.getElementById("checklist-return-reason")?.textContent).toBe("Ask the broker to correct at least one difference first");
  });
});
