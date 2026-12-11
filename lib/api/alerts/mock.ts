/**
 * Mock adapter for alerts (HOM-04): the synthetic fixture with the backend's rules. `trade:read` for every read;
 * snooze and assign also need `trade:write` (the source's write permission), and people without it get `open` only.
 * Snoozes and assignees live in module state, so a snoozed alert leaves the list and comes back on undo.
 */
import { callOp, defineMockOp, hasMockOp } from "@/lib/api/core/ops";
import { DAY } from "@/lib/api/core/mock";
import { PICKER_MEMBERS } from "@/lib/api/reference/fixtures";
import { act, actorCan, mockActor, pageOf, problem, requirePermission } from "@/lib/api/setup/mock-kit";
import type { AlertsApi } from "./api";
import { alertFixtures } from "./fixtures";
import { SNOOZE_MAX_DAYS, SNOOZE_MIN_MS } from "./logic";
import type { AlertCounts, AlertFilters, AlertItem, SnoozeWhen } from "./types";

interface Overlay {
  snoozed_until: string | null;
  assignee_user_id: string | null;
  assignee_name: string | null;
}
let overlay = new Map<string, Overlay>();
let base: AlertItem[] | null = null;
/** Alerts as the person sees them today: fixtures with the snoozes and assignees applied. */
function all(): AlertItem[] {
  base ??= alertFixtures();
  const write = actorCan("trade:write");
  return base.map((a) => ({
    ...a,
    ...(overlay.get(a.key) ?? {}),
    actions: a.actions.filter((x) => x.code === "open" || write),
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
  if (f.dueBefore && !(a.due_on && a.due_on < f.dueBefore)) return false;
  return true;
}

function find(key: string): AlertItem {
  const a = all().find((x) => x.key === key);
  if (!a) throw problem(404, "This alert no longer applies.", { code: "alert_not_found" });
  return a;
}

function requireWrite(): void {
  requirePermission("trade:read");
  requirePermission("trade:write");
}

const rangeError = (detail: string) => problem(422, detail, { code: "snooze_range" });

/** Active members by user id, from whatever the members list answers in this mode. */
async function members(): Promise<{ user_id: string; full_name: string; status?: string }[]> {
  if (hasMockOp("list_members")) return (await callOp("list_members")) as unknown as { user_id: string; full_name: string; status?: string }[];
  return PICKER_MEMBERS;
}

export const alertsMock: AlertsApi = {
  list: (filters = {}, page = {}) =>
    act(() => {
      requirePermission("trade:read");
      const rows = all().filter((a) => matches(a, filters));
      const shown = filters.includeSnoozed ? rows : rows.filter((a) => !snoozed(a));
      return { ...pageOf(shown, page.cursor, page.limit), counts: countsOf(rows) };
    }),
  count: () =>
    act(() => {
      requirePermission("trade:read");
      return countsOf(all());
    }),
  snooze: (key, when: SnoozeWhen) =>
    act(() => {
      requireWrite();
      find(key);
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
    act(() => {
      requireWrite();
      find(key);
      overlay.set(key, { ...(overlay.get(key) ?? { assignee_user_id: null, assignee_name: null }), snoozed_until: null });
      return find(key);
    }),
  assign: async (key, userId) => {
    const list = userId ? await members() : [];
    return act(() => {
      requireWrite();
      find(key);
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
