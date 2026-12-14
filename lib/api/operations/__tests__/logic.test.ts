import { describe, expect, it } from "vitest";
import {
  CALENDAR_TONE,
  activityByDay,
  addDaysTo,
  applyTaskUpdate,
  bulkOutcome,
  checklistProgress,
  cutoffViews,
  dayIn,
  documentsReadyPct,
  dueBucket,
  eventsByDay,
  filterActivity,
  groupByDue,
  groupByRecord,
  groupByStatus,
  markAllReadLocally,
  markReadLocally,
  matchesTaskQuery,
  moneyLines,
  monthRange,
  nextCutoff,
  notificationHref,
  notificationsByDay,
  planPlaybook,
  receivablesState,
  recordHref,
  sortAtRisk,
  sortSteps,
  stepIssues,
  taskQuery,
  taskUpdateRefusal,
  toggleDone,
  zonedInstant,
} from "../logic";
import { activitySeed, atRiskSeed, calendarSeed, hideAmounts, notificationsSeed, summarySeed, tasksSeed } from "../seed";
import type { CutoffClock, PlaybookStep, Task } from "../types";

const NOW = Date.parse("2026-12-02T06:00:00Z"); // Wednesday, 11:30 in Kolkata
const iso = (ms: number) => new Date(NOW + ms).toISOString();
const H = 3_600_000;

function task(over: Partial<Task> = {}): Task {
  return { ...tasksSeed()[0], status: "open", archived_at: null, due_at: iso(5 * H), ...over };
}

describe("dates in a time zone", () => {
  it("finds the local day and builds wall-clock instants, across DST", () => {
    expect(dayIn("2026-12-01T20:00:00Z", "Asia/Kolkata")).toBe("2026-12-02");
    expect(dayIn("2026-12-01T20:00:00Z", "America/Sao_Paulo")).toBe("2026-12-01");
    expect(zonedInstant("2026-12-02", 10, "Asia/Kolkata")).toBe("2026-12-02T04:30:00.000Z");
    expect(zonedInstant("2026-07-01", 10, "Europe/Berlin")).toBe("2026-07-01T08:00:00.000Z");
    expect(zonedInstant("2026-01-15", 10, "Europe/Berlin")).toBe("2026-01-15T09:00:00.000Z");
    expect(addDaysTo("2026-12-30", 3)).toBe("2027-01-02");
  });
});

describe("operations home", () => {
  it("counts cut-offs down live and tones them by time left", () => {
    const list: CutoffClock[] = [
      { kind: "si", label: "SI", ref: "A", shipment_id: "1", at: iso(50 * H), seconds_left: 0 },
      { kind: "dg", label: "DG", ref: "B", shipment_id: "2", at: iso(2 * H), seconds_left: 0 },
      { kind: "vgm", label: "VGM", ref: "C", shipment_id: "3", at: iso(-1 * H), seconds_left: 0 },
      { kind: "cy", label: "CY", ref: "D", shipment_id: "4", at: iso(100 * H), seconds_left: 0 },
    ];
    const views = cutoffViews(list, NOW);
    expect(views.map((v) => [v.ref, v.tone, v.passed])).toEqual([
      ["C", "block", true],
      ["B", "block", false],
      ["A", "warn", false],
      ["D", "neutral", false],
    ]);
    expect(nextCutoff(list, NOW)?.ref).toBe("B");
    expect(nextCutoff([], NOW)).toBeNull();
  });

  it("orders at-risk shipments blocking first, then by ETD with unknown ETD last", () => {
    expect(sortAtRisk(atRiskSeed()).map((s) => s.ref)).toEqual(["EXP-0409", "EXP-0418", "EXP-0384", "EXP-0415", "EXP-0421"]);
  });

  it("shows document readiness and receivables per currency without converting", () => {
    expect(documentsReadyPct({ ready: 212, in_review: 9, awaited: 7, mismatches: 4 })).toBe(91);
    expect(documentsReadyPct({ ready: 0, in_review: 0, awaited: 0, mismatches: 0 })).toBe(0);
    const lines = moneyLines([
      { currency: "EUR", amount: "100.50", count: 1 },
      { currency: "USD", amount: "99.99", count: 2 },
      { currency: "EUR", amount: "0.25", count: 1 },
    ]);
    expect(lines).toEqual([
      { currency: "EUR", amount: "100.75", count: 2 },
      { currency: "USD", amount: "99.99", count: 2 },
    ]);
    const hidden = moneyLines(hideAmounts(summarySeed().receivables).outstanding);
    expect(hidden.every((l) => l.amount === null)).toBe(true);
    expect(receivablesState(summarySeed().receivables)).toBe("amounts");
    expect(receivablesState(hideAmounts(summarySeed().receivables))).toBe("counts_only");
    expect(receivablesState({ ...summarySeed().receivables, available: false })).toBe("unavailable");
  });

  it("links records to their pages", () => {
    expect(recordHref("shipment", "abc")).toBe("/shipments/abc");
    expect(recordHref("sales_order", "s1")).toBe("/sales/orders/s1");
    expect(recordHref("message_thread", "t1")).toBe("/inbox?thread=t1");
    expect(recordHref("customs_declaration", "x")).toBeNull();
    expect(recordHref(null, "x")).toBeNull();
  });
});

describe("my tasks", () => {
  const tz = "Asia/Kolkata";

  it("puts tasks in due-date groups by the workspace's calendar day", () => {
    expect(dueBucket(task({ due_at: iso(-H) }), NOW, tz)).toBe("overdue");
    expect(dueBucket(task({ due_at: iso(3 * H) }), NOW, tz)).toBe("today");
    expect(dueBucket(task({ due_at: iso(20 * H) }), NOW, tz)).toBe("tomorrow");
    expect(dueBucket(task({ due_at: iso(3 * 24 * H) }), NOW, tz)).toBe("this_week"); // Saturday
    expect(dueBucket(task({ due_at: iso(6 * 24 * H) }), NOW, tz)).toBe("later"); // next Tuesday
    expect(dueBucket(task({ due_at: null }), NOW, tz)).toBe("no_date");
    expect(dueBucket(task({ due_at: iso(-H), status: "done" }), NOW, tz)).toBe("today");
  });

  it("groups by due date (closed left out), by status (all columns) and by record", () => {
    const list = [task({ id: "a", due_at: iso(-H), title: "A" }), task({ id: "b", due_at: iso(2 * H), priority: "urgent", title: "B" }), task({ id: "c", status: "done" }), task({ id: "d", due_at: null })];
    expect(groupByDue(list, NOW, tz).map((g) => [g.key, g.tasks.map((t) => t.id)])).toEqual([
      ["overdue", ["a"]],
      ["today", ["b"]],
      ["no_date", ["d"]],
    ]);
    const board = groupByStatus(list);
    expect(board.map((c) => c.key)).toEqual(["open", "in_progress", "waiting_external", "blocked", "done"]);
    expect(board.find((c) => c.key === "done")?.tasks.map((t) => t.id)).toEqual(["c"]);
    const byRecord = groupByRecord(tasksSeed());
    expect(byRecord[0].tasks.every((t) => `${t.subject_type}:${t.subject_id}` === byRecord[0].key)).toBe(true);
  });

  it("closing stamps completed_at and clears the reminder; reopening clears completed_at", () => {
    const now = new Date(NOW).toISOString();
    const done = applyTaskUpdate(task({ remind_at: iso(H) }), { status: "done" }, now, NOW);
    expect(done.completed_at).toBe(now);
    expect(done.remind_at).toBeNull();
    expect(done.overdue).toBe(false);
    const reopened = applyTaskUpdate(done, { status: "open" }, now, NOW);
    expect(reopened.completed_at).toBeNull();
    expect(toggleDone(done)).toBe("open");
    expect(toggleDone(reopened)).toBe("done");
  });

  it("refuses what the backend refuses before calling it", () => {
    expect(taskUpdateRefusal(task({ archived_at: iso(-H) }), { status: "done" }, NOW)).toBe("archived");
    expect(taskUpdateRefusal(task(), { remind_at: iso(-60_000) }, NOW)).toBe("remind_in_past");
    expect(taskUpdateRefusal(task(), { title: "  " }, NOW)).toBe("title_required");
    expect(taskUpdateRefusal(task(), { title: "Ok" }, NOW)).toBeNull();
    expect(checklistProgress({ checklist_done: 1, checklist_total: 4 })).toBe(0.25);
    expect(checklistProgress({ checklist_done: 0, checklist_total: 0 })).toBeNull();
  });

  it("turns the TSK-01 tabs into list queries and matches tasks against them", () => {
    const me = "me-id";
    expect(taskQuery("mine")).toEqual({ assignee: "me", open: true });
    expect(taskQuery("overdue", "2026-12-02T00:00:00Z")).toEqual({ open: true, due_before: "2026-12-02T00:00:00Z" });
    const mine = task({ assignee_user_id: me });
    expect(matchesTaskQuery(mine, taskQuery("mine"), me)).toBe(true);
    for (const assignee_user_id of [null, "another-person", me]) {
      const closed = { ...mine, status: "done" as const, assignee_user_id };
      expect(matchesTaskQuery(closed, taskQuery("done"), me)).toBe(true);
      expect(matchesTaskQuery(closed, taskQuery("done", undefined, "mine"), me)).toBe(assignee_user_id === me);
    }
    expect(matchesTaskQuery({ ...mine, status: "done" }, taskQuery("mine"), me)).toBe(false);
    expect(matchesTaskQuery({ ...mine, assignee_user_id: null }, taskQuery("unassigned"), me)).toBe(true);
    expect(matchesTaskQuery({ ...mine, archived_at: iso(0) }, {}, me)).toBe(false);
    expect(matchesTaskQuery({ ...mine, archived_at: iso(0) }, { include_archived: true }, me)).toBe(true);
    expect(matchesTaskQuery(mine, { status: ["blocked"] }, me)).toBe(false);
    expect(matchesTaskQuery(mine, { due_before: iso(H) }, me)).toBe(false);
  });

  it("reports bulk results per task", () => {
    const out = bulkOutcome([{ status: "fulfilled", value: { id: "a" } }, { status: "rejected", reason: new Error("412") }], ["a", "b"]);
    expect(out.ok).toEqual(["a"]);
    expect(out.failed.map((f) => f.id)).toEqual(["b"]);
  });
});

describe("notifications page", () => {
  it("groups by day newest first and links to the record", () => {
    const days = notificationsByDay(notificationsSeed(), "Asia/Kolkata");
    expect(days.length).toBeGreaterThan(1);
    expect(days[0].day > days[days.length - 1].day).toBe(true);
    expect(notificationHref({ kind: "approval_waiting", subject_type: "approval", subject_id: "a1" })).toBe("/approvals?id=a1");
    expect(notificationHref({ kind: "cutoff_near", subject_type: "shipment", subject_id: "s1" })).toBe("/shipments/s1");
    expect(notificationHref({ kind: "export_ready", subject_type: null, subject_id: null })).toBeNull();
  });

  it("marks one or all read locally the way the server will", () => {
    const items = notificationsSeed();
    const page = { items, unread_count: items.filter((n) => !n.read_at).length, next_cursor: null };
    const unread = items.find((n) => !n.read_at)!;
    const one = markReadLocally(page, unread.id);
    expect(one.unread_count).toBe(page.unread_count - 1);
    expect(markReadLocally(one, unread.id).unread_count).toBe(one.unread_count);
    const all = markAllReadLocally(page);
    expect(all.unread_count).toBe(0);
    expect(all.items.every((n) => n.read_at)).toBe(true);
  });
});

describe("activity", () => {
  it("filters by record kind, person (or AI) and date, and groups by day", () => {
    const events = activitySeed();
    expect(filterActivity(events, { types: ["shipment"] }).every((e) => e.subject_type === "shipment")).toBe(true);
    expect(filterActivity(events, { people: ["ai"] }).every((e) => e.actor_type === "ai")).toBe(true);
    const human = events.find((e) => e.actor_type === "human")!;
    expect(filterActivity(events, { people: [human.actor_id!] }).every((e) => e.actor_id === human.actor_id)).toBe(true);
    expect(filterActivity(events, { from: "2999-01-01" })).toEqual([]);
    const days = activityByDay(events);
    expect(days.flatMap((d) => d.items)).toHaveLength(events.length);
  });
});

describe("deadlines calendar", () => {
  it("links an all-day bank guarantee expiry without shifting the date in western time zones", () => {
    const event = {
      ...calendarSeed()[0], kind: "guarantee_expiry", subject_type: "bank_guarantee", subject_id: "bg-60",
      all_day: true, at: "2027-02-12T00:00:00Z", ref: "BG-60", detail: null,
    } as const;
    expect(recordHref(event.subject_type, event.subject_id)).toBe("/guarantees/bg-60");
    expect(CALENDAR_TONE[event.kind]).toBe("warn");
    expect(eventsByDay([event], "America/New_York").get("2027-02-12")).toEqual([event]);
  });

  it("builds a Monday-first month grid", () => {
    const r = monthRange("2026-12-15", "UTC");
    expect(r.days[0]).toBe("2026-11-30");
    expect(r.days[r.days.length - 1]).toBe("2027-01-03");
    expect(r.days.length % 7).toBe(0);
    expect(r.from).toBe("2026-11-30T00:00:00.000Z");
    expect(r.to).toBe("2027-01-04T00:00:00.000Z");
  });

  it("places date-only deadlines on their own date and timed ones in the shown zone", () => {
    const [timed] = calendarSeed();
    const allDay = { ...calendarSeed()[9], at: "2026-12-04T00:00:00.000Z" };
    const late = { ...timed, at: "2026-12-04T20:00:00.000Z" };
    const by = eventsByDay([allDay, late], "Asia/Kolkata");
    expect(by.get("2026-12-04")?.map((e) => e.id)).toEqual([allDay.id]);
    expect(by.get("2026-12-05")?.map((e) => e.id)).toEqual([late.id]);
  });
});

describe("playbooks", () => {
  const step = (over: Partial<PlaybookStep>): PlaybookStep => ({ id: "s", title: "Step", anchor: "etd", offset_days: 0, at_hour: 10, priority: "normal", assignee: null, checklist: [], ...over });

  it("plans due dates from shipment dates in the workspace time zone", () => {
    const steps = [step({ id: "a", anchor: "etd", offset_days: -7 }), step({ id: "b", anchor: "eta", offset_days: 1, assignee: "owner" }), step({ id: "c", anchor: "si_cutoff", offset_days: -1, at_hour: 9 })];
    const plan = planPlaybook(steps, { etd: "2026-12-20T12:00:00Z", si_cutoff: "2026-12-01T06:00:00Z" }, { timeZone: "Asia/Kolkata", ownerId: "owner-1", now: NOW });
    expect(plan[0]).toMatchObject({ step_id: "a", due_at: "2026-12-13T04:30:00.000Z", in_past: false });
    expect(plan[1]).toMatchObject({ step_id: "b", due_at: null, unresolved_anchor: "eta", assignee_user_id: "owner-1" });
    expect(plan[2]).toMatchObject({ step_id: "c", due_at: "2026-11-30T03:30:00.000Z", in_past: true });
  });

  it("orders steps around the anchors and validates them", () => {
    const sorted = sortSteps([step({ id: "x", anchor: "eta" }), step({ id: "y", anchor: "si_cutoff", offset_days: -1 }), step({ id: "z", anchor: "etd", offset_days: -2 })]);
    expect(sorted.map((s) => s.id)).toEqual(["y", "z", "x"]);
    expect(stepIssues({ ...step({}), title: " ", offset_days: 400, at_hour: 24 })).toEqual(["title_required", "offset_range", "hour_range"]);
    expect(stepIssues(step({}))).toEqual([]);
  });
});
