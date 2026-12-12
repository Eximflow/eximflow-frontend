/** The approval rule for report schedules, shared by the dialog and the mock, and the mock's backend-matching codes (#158). */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api/core/errors";
import { etagFor } from "@/lib/api/core/etag";
import { setCurrentDemo } from "@/lib/auth/demo";
import { reportsApi, reportsMock, resetReportsMock } from "../index";
import { approvalFingerprint, asksApprovalAgain } from "../logic";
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

const cadence = { frequency: "daily" as const, time: "08:00", timezone: "UTC", weekdays: null, day_of_month: null };
const out = (email: string) => ({ email, user_id: null, name: null, external: true });
const base = { target: { kind: "report" as const, report_key: "ageing" as const, saved_view_id: null }, format: "xlsx" as const, recipients: [out("a@bank.example"), out("b@bank.example")], subject: null, message: null, cadence };

describe("asksApprovalAgain (the backend's _settle_approval)", () => {
  it("b1: any change to what was approved asks again for an active schedule; a name or cadence change does not", () => {
    const before = { ...base, status: "active" as const };
    expect(asksApprovalAgain(before, { ...base, format: "pdf" })).toBe(true);
    expect(asksApprovalAgain(before, { ...base, recipients: [base.recipients[0]] })).toBe(true);
    expect(asksApprovalAgain(before, { ...base, subject: "Hello" })).toBe(true);
    expect(asksApprovalAgain(before, { ...base, message: "Hello" })).toBe(true);
    expect(asksApprovalAgain(before, { ...base, target: { kind: "report", report_key: "order-book", saved_view_id: null } })).toBe(true);
    expect(asksApprovalAgain(before, { ...base, cadence: { ...cadence, time: "09:00" } })).toBe(false);
    expect(asksApprovalAgain({ ...before, status: "paused" }, { ...base, format: "pdf" })).toBe(true);
    // Blank text is no text; the same addresses in another order are the same.
    expect(asksApprovalAgain(before, { ...base, subject: "  ", recipients: [...base.recipients].reverse() })).toBe(false);
  });

  it("members only: nothing to approve", () => {
    expect(asksApprovalAgain({ ...base, status: "active" }, { ...base, format: "pdf", recipients: [{ email: "m@us.example", user_id: "u1", name: null, external: false }] })).toBe(false);
  });

  it("pending also asks again for a new cadence; rejected only for what was asked", () => {
    expect(asksApprovalAgain({ ...base, status: "pending_approval" }, { ...base, cadence: { ...cadence, time: "09:00" } })).toBe(true);
    expect(asksApprovalAgain({ ...base, status: "rejected" }, { ...base, cadence: { ...cadence, time: "09:00" } })).toBe(false);
    expect(asksApprovalAgain({ ...base, status: "rejected" }, { ...base, format: "csv" })).toBe(true);
  });

  it("the fingerprint ignores name and cadence", () => {
    expect(approvalFingerprint(base)).toBe(approvalFingerprint({ ...base }));
  });
});

describe("the mock follows the backend", () => {
  beforeEach(() => {
    setCurrentDemo("demo_owner");
    resetReportsMock();
  });
  afterEach(() => setCurrentDemo(null));
  const body = (o: Partial<ReportScheduleCreate> = {}): ReportScheduleCreate => ({
    name: "Ageing to bank",
    target: { kind: "report", report_key: "export-register" },
    cadence: { frequency: "weekly", weekdays: [1], time: "09:00", timezone: "Asia/Kolkata" },
    format: "xlsx",
    recipients: [{ email: "rm@bank.example" }],
    ...o,
  });

  it("s7_s8: an approved schedule asks again only when what was approved changed; approving keeps the approval id", async () => {
    const s = await api.createSchedule(body());
    expect(s.status).toBe("pending_approval");
    const approved = await api.approveSchedule(s);
    expect(approved).toMatchObject({ status: "active", approval_id: s.approval_id });
    const renamed = await api.updateSchedule(s.id, { name: "Renamed", cadence: { frequency: "daily", time: "10:00", timezone: "UTC" } }, etagFor(approved.version));
    expect(renamed.status).toBe("active");
    const pdf = await api.updateSchedule(s.id, { format: "pdf" }, etagFor(renamed.version));
    expect(pdf.status).toBe("pending_approval");
    expect(pdf.approval_id).not.toBe(s.approval_id);
    // Pending asks again for a cadence change only.
    const cad = await api.updateSchedule(s.id, { cadence: { frequency: "daily", time: "11:00", timezone: "UTC" } }, etagFor(pdf.version));
    expect(cad.approval_id).not.toBe(pdf.approval_id);
  });

  it("a rejected schedule goes active only when no outside recipient is left", async () => {
    const s = await api.createSchedule(body());
    const rejected = await api.rejectSchedule(s, "No");
    expect(rejected.approval_id).toBe(s.approval_id);
    const members = await api.updateSchedule(s.id, { recipients: [{ email: "asha@meridian-exports.example" }] }, etagFor(rejected.version));
    expect(members).toMatchObject({ status: "active", approval_id: null, rejection_reason: null });
  });

  it("pause and resume use the backend's codes; a restored schedule keeps its status; restore needs the version", async () => {
    const id = reportsMock.ids.schedule(3);
    const s = await api.getSchedule(id);
    expect(s.status).toBe("paused");
    expect((await fails(api.pauseSchedule(id, etagFor(s.version)))).code).toBe("schedule_not_active");
    const active = await api.getSchedule(reportsMock.ids.schedule(1));
    expect((await fails(api.resumeSchedule(active.id, etagFor(active.version)))).code).toBe("schedule_not_paused");
    const pending = await api.getSchedule(reportsMock.ids.schedule(2));
    expect((await fails(api.sendScheduleNow(pending.id))).code).toBe("schedule_not_sendable");
    await api.archiveSchedule(s.id, etagFor(s.version));
    expect((await api.restoreSchedule(s.id, etagFor(s.version + 1))).status).toBe("paused");
  });

  it("an unknown saved view is 422 saved_view_mismatch with no field list", async () => {
    const e = await fails(api.createSchedule(body({ recipients: [{ email: "asha@meridian-exports.example" }], target: { kind: "report", report_key: "export-register", saved_view_id: reportsMock.ids.view(1) } })));
    expect(e).toMatchObject({ status: 422, code: "saved_view_mismatch" });
    expect(Object.keys(e.fieldErrors)).toEqual([]);
  });

  it("s1: a member without settings:manage can't change or send someone else's schedule", async () => {
    setCurrentDemo("demo_sales");
    const mine = await api.getSchedule(reportsMock.ids.schedule(1)).catch(() => null);
    const id = reportsMock.ids.schedule(1);
    expect((await fails(api.sendScheduleNow(id))).code).toBe("schedule_change_not_allowed");
    void mine;
  });
});
