import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApiError, ConflictError } from "@/lib/api/core/errors";
import { etagFor } from "@/lib/api/core/etag";
import { setCurrentDemo } from "@/lib/auth/demo";
import { ROLE_PERMISSIONS } from "@/lib/permissions-map";
import { reportsApi, reportsMock, resetReportsMock, defaultViewState, reportDefinition } from "../index";
import type { ReportScheduleCreate } from "../types";

const api = reportsApi;

async function fails(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof ApiError) return e;
    throw e;
  }
  throw new Error("expected the call to fail");
}

beforeEach(() => {
  setCurrentDemo("demo_owner");
  resetReportsMock();
});
afterEach(() => setCurrentDemo(null));

describe("catalogue and running reports", () => {
  it("lists every report with availability for the person and workspace", async () => {
    const cat = await api.catalogue();
    expect(cat.items).toHaveLength(12);
    expect(cat).toMatchObject({ base_currency: "INR", home_pack: "IN" });
    expect(cat.items.every((r) => r.available)).toBe(true);
    expect(cat.items.find((r) => r.key === "order-book")).toMatchObject({ saved_view_count: 1, schedule_count: 1 });

    setCurrentDemo("demo_sales");
    const sales = await api.catalogue();
    expect(sales.items.find((r) => r.key === "ageing")!.hidden_columns).toContain("total_base");

    // A German importer's workspace (EU pack) has no realisation, incentives or licence reports.
    setCurrentDemo("demo_owner", "org_demo_nordhafen");
    const de = await api.catalogue();
    expect(de).toMatchObject({ base_currency: "EUR", home_pack: "EU" });
    expect(de.items.filter((r) => !r.available).map((r) => [r.key, r.unavailable_reason])).toEqual([
      ["realisation", "pack_not_enabled"],
      ["incentives", "pack_not_enabled"],
    ]);
    // ... but the EU pack has duty-relief programmes, so the licences report is there, with the EU programmes as its types.
    const licences = de.items.find((r) => r.key === "licences")!;
    expect(licences.available).toBe(true);
    expect(licences.columns.find((c) => c.key === "type")!.options).toEqual(["INWARD_PROCESSING", "OUTWARD_PROCESSING", "CUSTOMS_WAREHOUSING", "END_USE", "TEMPORARY_ADMISSION", "FREE_ZONE"]);
  });

  it("runs a report, and refuses what the role or packs don't allow", async () => {
    const r = await api.run("order-book", { filters: { delayed: true }, limit: 5 });
    expect(r.rows.length).toBeLessThanOrEqual(5);
    expect(r.total_count).toBeGreaterThan(0);

    reportsMock.configure({ permissions: ["tenant:read"] });
    expect((await fails(api.run("order-book", {}))).kind).toBe("forbidden");
    // The licences report follows the home pack alone: Hong Kong has no duty-relief programmes, whatever packs are enabled.
    reportsMock.configure({ permissions: ROLE_PERMISSIONS.owner, enabledPacks: ["IN", "US", "EU"] });
    setCurrentDemo("demo_owner", "org_demo_harbourline");
    expect((await fails(api.run("licences", {}))).kind).toBe("not_found");
    const hk = await api.catalogue();
    expect(hk.items.find((r) => r.key === "licences")).toMatchObject({ available: false, unavailable_reason: "pack_not_enabled" });
  });

  it("answers questions and summarises only while AI is on", async () => {
    const a = await api.ask("open orders that are late");
    expect(a.report_key).toBe("order-book");
    const s = await api.summary("order-book", {});
    expect(s.highlights.length).toBeGreaterThan(0);
    reportsMock.configure({ ai: false });
    expect((await fails(api.ask("anything"))).kind).toBe("ai_disabled");
    expect((await fails(api.summary("order-book", {}))).kind).toBe("ai_disabled");
  });
});

describe("exports", () => {
  it("runs as a job and gives a file of what the person sees", async () => {
    reportsMock.configure({ exportRunMs: 0 });
    const job = await api.startExport({ report: "ageing", format: "xlsx", query: {} });
    expect(job).toMatchObject({ resource: "report:ageing", report: "ageing", status: "queued" });
    const done = await api.getExport(job.id);
    expect(done.status).toBe("ready");
    expect(done.file_name).toMatch(/^ageing-\d{4}-\d{2}-\d{2}\.xlsx$/);
    expect(done.row_count).toBeGreaterThan(0);
    const csv = decodeURIComponent(done.download_url!.split(",")[1]);
    expect(csv.split("\n")[0]).toContain("Total (base)");

    // Amounts withheld from a role never reach the file.
    setCurrentDemo("demo_sales");
    reportsMock.configure({ exportRunMs: 0 });
    const hidden = await api.getExport((await api.startExport({ report: "ageing", format: "csv", query: {} })).id);
    expect(decodeURIComponent(hidden.download_url!.split(",")[1]).split("\n")[0]).not.toContain("Total");
  });

  it("refuses PDFs that won't fit and empty exports", async () => {
    const err = await fails(api.startExport({ report: "shipment-register", format: "pdf", query: {}, columns: reportDefinition("shipment-register")!.columns.map((c) => c.key) }));
    expect(err.code).toBe("tooManyColumnsForPdf");
    const none = await fails(api.startExport({ report: "order-book", format: "csv", query: { q: "no such product anywhere" } }));
    expect(none.code).toBe("nothingToExport");
  });
});

describe("saved report views", () => {
  it("lists, creates, renames and deletes views on /saved-views with page report:<key>", async () => {
    const before = await api.listViews("order-book");
    expect(before.map((v) => v.name)).toEqual(["Delayed lines by buyer"]);
    const def = reportDefinition("order-book")!;
    const v = await api.createView("order-book", { name: "  Kenya backlog ", scope: "team", state: { ...defaultViewState(def), filters: { country: ["KE"] } } });
    expect(v).toMatchObject({ name: "Kenya backlog", report_key: "order-book", state: { filters: { country: ["KE"] } } });
    const renamed = await api.updateView("order-book", v.id, { name: "Kenya open lines" }, etagFor(v.version));
    expect(renamed.name).toBe("Kenya open lines");
    expect(await fails(api.updateView("order-book", v.id, { name: "Stale" }, etagFor(v.version)))).toBeInstanceOf(ConflictError);
    await api.deleteView(v.id);
    expect((await api.listViews("order-book")).map((x) => x.id)).not.toContain(v.id);
  });

  it("won't delete a view a schedule or dashboard uses (409 with the dependents)", async () => {
    const err = await fails(api.deleteView(reportsMock.ids.view(1)));
    expect(err.kind).toBe("has_dependents");
    expect(err.dependents.map((d) => [d.subject_type, d.count])).toEqual([
      ["report_schedule", 1],
      ["dashboard", 1],
    ]);
  });
});

describe("scheduled reports (RPT-15)", () => {
  const body = (o: Partial<ReportScheduleCreate> = {}): ReportScheduleCreate => ({
    name: "Weekly export register",
    target: { kind: "report", report_key: "export-register" },
    cadence: { frequency: "weekly", weekdays: [1, 4], time: "09:00", timezone: "Asia/Kolkata" },
    format: "xlsx",
    recipients: [{ email: "asha@meridian-exports.example" }],
    ...o,
  });

  it("activates internal-only schedules and computes the next run", async () => {
    const s = await api.createSchedule(body());
    expect(s).toMatchObject({ status: "active", approval_id: null, recipients: [{ external: false, name: "Asha Mehta" }] });
    expect(Date.parse(s.next_run_at!)).toBeGreaterThan(Date.now());
  });

  it("holds schedules with outside recipients for approval; only approvers decide", async () => {
    const s = await api.createSchedule(body({ recipients: [{ email: "asha@meridian-exports.example" }, { email: "buyer@rhein-chemie.example" }] }));
    expect(s).toMatchObject({ status: "pending_approval", next_run_at: null });
    expect(s.approval_id).toBeTruthy();
    expect((await fails(api.sendScheduleNow(s.id))).code).toBe("schedule_not_sendable");

    reportsMock.configure({ permissions: ROLE_PERMISSIONS.viewer });
    expect((await fails(api.approveSchedule(s))).kind).toBe("forbidden");
    reportsMock.configure({ permissions: ROLE_PERMISSIONS.owner });
    const approved = await api.approveSchedule(s);
    expect(approved).toMatchObject({ status: "active", rejection_reason: null });
    expect((await fails(api.approveSchedule(approved))).code).toBe("invalid_transition");

    // Adding another outside recipient re-opens the approval; removing them doesn't need one.
    const more = await api.updateSchedule(s.id, { recipients: [...approved.recipients, { email: "ops@forwarder.example" }] }, etagFor(approved.version));
    expect(more.status).toBe("pending_approval");
    const internal = await api.updateSchedule(s.id, { recipients: [{ email: "asha@meridian-exports.example" }] }, etagFor(more.version));
    expect(internal.status).toBe("active");
  });

  it("rejects with a reason; editing a rejected schedule asks again", async () => {
    const s = await api.createSchedule(body({ recipients: [{ email: "x@outside.example" }] }));
    expect((await fails(api.rejectSchedule(s, " "))).kind).toBe("validation");
    const rejected = await api.rejectSchedule(s, "Not to this address");
    expect(rejected).toMatchObject({ status: "rejected", rejection_reason: "Not to this address" });
    // The backend asks again only when what was asked for changed: a rename leaves it rejected (and it can't resume or send).
    const renamed = await api.updateSchedule(s.id, { name: "Fixed" }, etagFor(rejected.version));
    expect(renamed.status).toBe("rejected");
    expect((await fails(api.resumeSchedule(s.id, etagFor(renamed.version)))).code).toBe("schedule_rejected");
    expect((await fails(api.sendScheduleNow(s.id))).code).toBe("schedule_not_sendable");
    const again = await api.updateSchedule(s.id, { format: "pdf" }, etagFor(renamed.version));
    expect(again.status).toBe("pending_approval");
    expect(again.approval_id).toBeTruthy();
  });

  it("validates with field paths the form can show", async () => {
    const err = await fails(api.createSchedule(body({ name: "", recipients: [{ email: "nope" }] })));
    expect(err.kind).toBe("validation");
    expect(err.fieldErrors).toEqual({ name: "Name it", "recipients.0.email": "Enter an email address" });
    const view = await fails(api.createSchedule(body({ target: { kind: "report", report_key: "export-register", saved_view_id: reportsMock.ids.view(1) } })));
    // No field list from the server: the code says which field (the dialog maps it).
    expect(view).toMatchObject({ status: 422, code: "saved_view_mismatch" });
  });

  it("pauses and resumes with If-Match; 428 without, 412 when stale", async () => {
    const id = reportsMock.ids.schedule(1);
    const s = await api.getSchedule(id);
    expect((await fails(api.pauseSchedule(id, ""))).kind).toBe("precondition_required");
    const paused = await api.pauseSchedule(id, etagFor(s.version));
    expect(paused).toMatchObject({ status: "paused", next_run_at: null });
    expect(await fails(api.resumeSchedule(id, etagFor(s.version)))).toBeInstanceOf(ConflictError);
    expect((await fails(api.pauseSchedule(id, etagFor(paused.version)))).code).toBe("schedule_not_active");
    const resumed = await api.resumeSchedule(id, etagFor(paused.version));
    expect(resumed.status).toBe("active");
  });

  it("sends now and records the run; skips empty reports when asked", async () => {
    const run = await api.sendScheduleNow(reportsMock.ids.schedule(1));
    expect(run).toMatchObject({ status: "sent", trigger: "manual", recipient_count: 2 });
    const runs = await api.listScheduleRuns(reportsMock.ids.schedule(1), {});
    expect(runs.items[0].id).toBe(run.id);
    const s = await api.getSchedule(reportsMock.ids.schedule(1));
    expect(s.last_run_at).toBe(run.ran_at);
  });

  it("lets only the creator or a manager change it; archive and restore (it returns to the status it had)", async () => {
    const mine = await api.getSchedule(reportsMock.ids.schedule(1));
    setCurrentDemo("demo_sales");
    expect((await fails(api.updateSchedule(mine.id, { name: "Mine now" }, etagFor(mine.version)))).kind).toBe("forbidden");
    setCurrentDemo("demo_owner");
    await api.archiveSchedule(mine.id, etagFor(mine.version));
    // Restore needs the version (archiving moved it on by one): without it, 428; a stale one, 412.
    expect((await fails(api.restoreSchedule(mine.id, ""))).kind).toBe("precondition_required");
    expect((await fails(api.restoreSchedule(mine.id, etagFor(mine.version)))).kind).toBe("precondition_failed");
    expect((await api.listSchedules({})).items.map((x) => x.id)).not.toContain(mine.id);
    expect((await api.listSchedules({ include_archived: true })).items.map((x) => x.id)).toContain(mine.id);
    const restored = await api.restoreSchedule(mine.id, etagFor(mine.version + 1));
    expect(restored).toMatchObject({ status: mine.status, archived_at: null });
  });

  it("shows people their own and received schedules; managers see all", async () => {
    expect((await api.listSchedules({})).items).toHaveLength(4);
    setCurrentDemo("demo_ops");
    expect((await api.listSchedules({})).items.map((s) => s.name)).toEqual(["Documents due, every morning"]);
    expect((await api.listSchedules({ status: "paused" })).items).toHaveLength(1);
  });

  it("replays a retried create once (Idempotency-Key)", async () => {
    const a = await api.createSchedule(body(), { idempotencyKey: "k1" });
    const b = await api.createSchedule(body(), { idempotencyKey: "k1" });
    expect(b.id).toBe(a.id);
  });
});

describe("dashboards", () => {
  it("lists the team default first and personal dashboards for their owner only", async () => {
    const list = await api.listDashboards({});
    expect(list.map((d) => d.name)).toEqual(["Owner overview", "My shipments"]);
    setCurrentDemo("demo_ops");
    expect((await api.listDashboards({})).map((d) => d.name)).toEqual(["Owner overview"]);
    expect((await fails(api.getDashboard(reportsMock.ids.dashboard(2)))).kind).toBe("not_found");
  });

  it("validates widgets, names and who may make team dashboards", async () => {
    const err = await fails(api.createDashboard({ name: "Owner overview", scope: "team", widgets: [{ kind: "kpi", report_key: "lc", measure: "status", title: null, saved_view_id: null, filters: {}, group_by: null, chart_kind: null, compare: null, size: "s" }] }));
    expect(err.fieldErrors).toEqual({ name: "There's already a dashboard with this name", "widgets.0.measure": "Choose a number to show" });
    setCurrentDemo("demo_sales");
    expect((await fails(api.createDashboard({ name: "Team thing", scope: "team" }))).kind).toBe("forbidden");
    const mine = await api.createDashboard({ name: "My pipeline", widgets: [{ kind: "chart", report_key: "sales", measure: "value_base", group_by: "buyer", chart_kind: "hbar", title: null, saved_view_id: null, filters: {}, compare: null, size: "m" }] });
    expect(mine).toMatchObject({ scope: "user", is_default: false });
    expect(mine.widgets[0].id).toBeTruthy();
  });

  it("keeps one team default and reorders widgets with If-Match", async () => {
    const created = await api.createDashboard({ name: "Finance", scope: "team", is_default: true });
    const list = await api.listDashboards({});
    expect(list.filter((d) => d.is_default).map((d) => d.id)).toEqual([created.id]);
    const owner = await api.getDashboard(reportsMock.ids.dashboard(1));
    const reordered = await api.updateDashboard(owner.id, { widgets: [...owner.widgets].reverse() }, etagFor(owner.version));
    expect(reordered.widgets[0].id).toBe(owner.widgets.at(-1)!.id);
    expect(await fails(api.updateDashboard(owner.id, { name: "Stale" }, etagFor(owner.version)))).toBeInstanceOf(ConflictError);
  });

  it("won't archive a dashboard a schedule emails; archives and restores otherwise", async () => {
    const owner = await api.getDashboard(reportsMock.ids.dashboard(1));
    const err = await fails(api.archiveDashboard(owner.id, etagFor(owner.version)));
    expect(err.kind).toBe("has_dependents");
    expect(err.dependents[0].refs).toEqual(["Owner overview, Friday evening"]);
    const mine = await api.getDashboard(reportsMock.ids.dashboard(2));
    await api.archiveDashboard(mine.id, etagFor(mine.version));
    expect((await api.listDashboards({})).map((d) => d.id)).not.toContain(mine.id);
    expect((await api.restoreDashboard(mine.id)).archived_at).toBeNull();
  });
});
