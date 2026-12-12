/**
 * Mock adapter for alerts (HOM-04): the synthetic fixture with the backend's rules. Each kind has its source's read and
 * write permission (`ALERT_PERMISSIONS`): kinds the person cannot read are left out, amounts are hidden without
 * `finance:read`, and snooze and assign need the kind's write permission (people without it get `open` only).
 * Snoozes and assignees live in module state, so a snoozed alert leaves the list and comes back on undo.
 */
import { callOp, defineMockOp } from "@/lib/api/core/ops";
import { DAY } from "@/lib/api/core/mock";
import "@/lib/api/members/mock"; // the workspace members the assignee must belong to (registers list_members)
import { act, actorCan, mockActor, pageOf, problem, requirePermission } from "@/lib/api/setup/mock-kit";
import type { AlertsApi } from "./api";
import { ALERT_PERMISSIONS, alertFixtures } from "./fixtures";
import { SNOOZE_MAX_DAYS, SNOOZE_MIN_MS } from "./logic";
import type { AlertCounts, AlertFilters, AlertItem, SnoozeWhen } from "./types";

interface Overlay {
  snoozed_until: string | null;
  assignee_user_id: string | null;
  assignee_name: string | null;
}
let overlay = new Map<string, Overlay>();
let base: AlertItem[] | null = null;
/** Loads the feed once. The proceeds caution alert comes from the countdown's own fixture, imported lazily so the two domains' mocks stay in separate bundles. */
async function load(): Promise<void> {
  if (base) return;
  const { cautionRiskAlerts } = await import("@/lib/api/proceeds/mock");
  const now = Date.now();
  base ??= alertFixtures(now, cautionRiskAlerts(now).find((a) => a.severity === "warning"));
}
const actL = async <T,>(fn: () => T): Promise<T> => {
  await load();
  return act(fn);
};
/** Alerts as the person sees them today: fixtures with the snoozes and assignees applied. */
function all(): AlertItem[] {
  if (!base) throw new Error("The alerts feed is not loaded: go through actL(), which loads the countdown's caution alert first");
  const money = actorCan("finance:read");
  return base
    .filter((a) => actorCan(ALERT_PERMISSIONS[a.kind].read))
    .map((a) => ({
      ...a,
      ...(overlay.get(a.key) ?? {}),
      amount: money ? a.amount : null,
      actions: a.actions.filter((x) => x.code === "open" || actorCan(ALERT_PERMISSIONS[a.kind].write)),
    }));
}

/** Back to the first-load state (tests). */
export function resetAlertsMock(): void {
  overlay = new Map();
  base = null;
}

const snoozed = (a: AlertItem) => !!a.snoozed_until && Date.parse(a.snoozed_until) > Date.now();

function countsOf(rows: AlertItem[]): AlertCounts {
  const live = rows.filter((a) => !snoozed(a));
  const me = mockActor().user_id;
  return {
    total: live.length,
    critical: live.filter((a) => a.severity === "critical").length,
    warning: live.filter((a) => a.severity === "warning").length,
    info: live.filter((a) => a.severity === "info").length,
    assigned_to_me: live.filter((a) => a.assignee_user_id === me).length,
    snoozed: rows.filter(snoozed).length,
  };
}

function matches(a: AlertItem, f: Partial<AlertFilters>): boolean {
  if (f.kinds?.length && !f.kinds.includes(a.kind)) return false;
  if (f.severities?.length && !f.severities.includes(a.severity)) return false;
  if (f.assignee === "me" && a.assignee_user_id !== mockActor().user_id) return false;
  if (f.assignee === "none" && a.assignee_user_id) return false;
  if (f.assignee && f.assignee !== "me" && f.assignee !== "none" && a.assignee_user_id !== f.assignee) return false;
  if (f.dueBefore && !(a.due_on && a.due_on <= f.dueBefore)) return false;
  return true;
}

function find(key: string): AlertItem {
  const a = all().find((x) => x.key === key);
  if (!a) throw problem(404, "This alert no longer applies.", { code: "alert_not_found" });
  return a;
}

/** The server's order: unknown alert 404, no read 403 (the list leaves such kinds out, so 404), then no write 403. */
function findForWrite(key: string): AlertItem {
  const a = find(key);
  requirePermission(ALERT_PERMISSIONS[a.kind].write);
  return a;
}

const rangeError = (detail: string) => problem(422, detail, { code: "snooze_range" });

/** Active members by user id, from whatever the members list answers in this mode. */
async function members() {
  return await callOp("list_members");
}

export const alertsMock: AlertsApi = {
  list: (filters = {}, page = {}) =>
    actL(() => {
      requirePermission("trade:read");
      const rows = all().filter((a) => matches(a, filters));
      const shown = filters.includeSnoozed ? rows : rows.filter((a) => !snoozed(a));
      return { ...pageOf(shown, page.cursor, page.limit), counts: countsOf(rows) };
    }),
  count: () =>
    actL(() => {
      requirePermission("trade:read");
      return countsOf(all());
    }),
  snooze: (key, when: SnoozeWhen) =>
    actL(() => {
      findForWrite(key);
      const now = Date.now();
      let until: number;
      if (when.days !== undefined && when.until !== undefined) throw rangeError("Give either days or a date, not both.");
      if (when.days !== undefined) {
        if (!Number.isInteger(when.days) || when.days < 1 || when.days > SNOOZE_MAX_DAYS) throw rangeError(`Snooze for 1 to ${SNOOZE_MAX_DAYS} days.`);
        until = now + when.days * DAY;
      } else if (when.until !== undefined) {
        until = Date.parse(when.until);
        if (Number.isNaN(until) || until - now < SNOOZE_MIN_MS) throw rangeError("Snooze for at least an hour.");
        if (until - now > SNOOZE_MAX_DAYS * DAY) throw rangeError(`Snooze for at most ${SNOOZE_MAX_DAYS} days.`);
      } else throw rangeError("Give either days or a date.");
      overlay.set(key, { ...(overlay.get(key) ?? { assignee_user_id: null, assignee_name: null }), snoozed_until: new Date(until).toISOString() });
      return find(key);
    }),
  unsnooze: (key) =>
    actL(() => {
      findForWrite(key);
      overlay.set(key, { ...(overlay.get(key) ?? { assignee_user_id: null, assignee_name: null }), snoozed_until: null });
      return find(key);
    }),
  assign: async (key, userId) => {
    const list = userId ? await members() : [];
    return actL(() => {
      findForWrite(key);
      const prev = overlay.get(key) ?? { snoozed_until: null, assignee_user_id: null, assignee_name: null };
      if (!userId) overlay.set(key, { ...prev, assignee_user_id: null, assignee_name: null });
      else {
        const m = list.find((x) => x.user_id === userId && (x.status ?? "active") === "active");
        if (!m) throw problem(422, "That person is not a member of this workspace.", { code: "assignee_not_member" });
        overlay.set(key, { ...prev, assignee_user_id: m.user_id, assignee_name: m.full_name });
      }
      return find(key);
    });
  },
};


export function registerAlertsMockOps(): void {
  defineMockOp("list_alerts", ({ query }) =>
    alertsMock.list(
      {
        kinds: query?.kind ?? [],
        severities: query?.severity ?? [],
        assignee: query?.assignee ?? null,
        dueBefore: query?.due_before ?? null,
        includeSnoozed: query?.include_snoozed ?? false,
      },
      { cursor: query?.cursor, limit: query?.limit ?? undefined },
    ),
  );
  defineMockOp("count_alerts", () => alertsMock.count());
  defineMockOp("snooze_alert", ({ path, body }) => alertsMock.snooze(path!.alert_key, body as SnoozeWhen));
  defineMockOp("unsnooze_alert", ({ path }) => alertsMock.unsnooze(path!.alert_key));
  defineMockOp("assign_alert", ({ path, body }) => alertsMock.assign(path!.alert_key, (body as { assignee_user_id: string | null }).assignee_user_id));
}
registerAlertsMockOps();
