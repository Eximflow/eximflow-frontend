// Synthetic demo data only (CLAUDE.md rule 5). Times are relative to now. Demo Exports ships to buyers in
// Germany, the USA, the Netherlands, Korea, the UAE, Brazil, Belgium, Kenya, Mexico and Japan.
import { DAY, HOUR, MIN, fromNow } from "@/lib/api/core/mock";
import type { SubjectType } from "@/lib/api/core";
import { PARTY, SUBJECT } from "@/lib/api/messages/seed";
import { MOCK_MEMBERS, uid } from "./mock-kit";
import type { ActivityEvent, AtRiskShipment, CalendarEvent, Notification, OperationsSummary, Playbook, ShipmentDates, ShipmentTracks, Task } from "./types";

const [asha, priya, rahul, kiran, arjun] = MOCK_MEMBERS;

export const SHIPMENT = {
  exp0418: SUBJECT.exp0418,
  exp0421: SUBJECT.exp0421,
  exp0415: uid("shp", 415),
  exp0409: uid("shp", 409),
  exp0402: SUBJECT.exp0402,
  exp0397: SUBJECT.exp0397,
  exp0391: uid("shp", 391),
  exp0384: uid("shp", 384),
  imp0012: uid("shp", 12),
} as const;

const LABEL: Record<string, string> = {
  [SHIPMENT.exp0418]: "EXP-0418",
  [SHIPMENT.exp0421]: "EXP-0421",
  [SHIPMENT.exp0415]: "EXP-0415",
  [SHIPMENT.exp0409]: "EXP-0409",
  [SHIPMENT.exp0402]: "EXP-0402",
  [SHIPMENT.exp0397]: "EXP-0397",
  [SHIPMENT.exp0391]: "EXP-0391",
  [SHIPMENT.exp0384]: "EXP-0384",
  [SHIPMENT.imp0012]: "IMP-0012",
  [SUBJECT.so0231]: "SO-26-0231",
  [SUBJECT.qt0114]: "QT-26-114",
  [SUBJECT.inv0362]: "INV-26-0362",
  [PARTY.nairobi]: "Demo Nairobi Agro Imports Ltd",
  [PARTY.rhein]: "Demo Chemie Handel GmbH",
  [uid("lc", 77120)]: "LC-BR-77120",
};

const TYPE_LABEL: Partial<Record<SubjectType, string>> = { shipment: "Shipment", sales_order: "Sales order", quotation: "Quotation", invoice: "Invoice", party: "Party", letter_of_credit: "Letter of credit" };

export function subjectLabel(id: string): string {
  return LABEL[id] ?? "Record";
}

function tracks(ops: ShipmentTracks["ops"]["state"], docs: ShipmentTracks["documents"]["state"], money: ShipmentTracks["money"]["state"], reg: ShipmentTracks["regulatory"]["state"]): ShipmentTracks {
  const since = fromNow(-2 * DAY);
  const t = (label: string, complete: boolean) => ({ label, complete, since });
  return {
    ops: { ...t(ops.replace("_", " "), ops === "delivered"), state: ops },
    documents: { ...t(docs.replace("_", " "), docs === "released"), state: docs },
    money: { ...t(money.replace("_", " "), money === "realised"), state: money },
    regulatory: { ...t(reg.replace("_", " "), reg === "complete"), state: reg },
  };
}

/* ------------------------------------------------------------------ operations summary */

export function atRiskSeed(): AtRiskShipment[] {
  return [
    { id: SHIPMENT.exp0418, ref: "EXP-0418", phase: "pre_shipment", risk_level: "blocking", risk_label: "Blocking", reason: "DG declaration not filed; cut-off in 14 h", etd: fromNow(10 * DAY), tracks: tracks("booked", "in_progress", "invoiced", "not_started") },
    { id: SHIPMENT.exp0409, ref: "EXP-0409", phase: "pre_shipment", risk_level: "blocking", risk_label: "Blocking", reason: "BL draft doesn't match the invoice (consignee, containers)", etd: fromNow(3 * DAY), tracks: tracks("gated_in", "in_progress", "invoiced", "filed") },
    { id: SHIPMENT.exp0415, ref: "EXP-0415", phase: "pre_shipment", risk_level: "watch", risk_label: "Watch", reason: "Certificate of origin awaited from supplier", etd: fromNow(6 * DAY), tracks: tracks("cargo_ready", "in_progress", "not_invoiced", "not_started") },
    { id: SHIPMENT.exp0421, ref: "EXP-0421", phase: "planning", risk_level: "watch", risk_label: "Watch", reason: "Booking not confirmed; SI cut-off in 28 h", etd: null, tracks: tracks("planning", "not_started", "not_invoiced", "not_started") },
    { id: SHIPMENT.exp0384, ref: "EXP-0384", phase: "post_shipment", risk_level: "watch", risk_label: "Watch", reason: "Balance payment 3 days overdue", etd: fromNow(-30 * DAY), tracks: tracks("delivered", "released", "partly_paid", "post_shipment") },
  ];
}

export function summarySeed(): OperationsSummary {
  const now = Date.now();
  const clock = (kind: OperationsSummary["next_cutoffs"][number]["kind"], label: string, shipment: string, ms: number) => ({ kind, label, ref: subjectLabel(shipment), shipment_id: shipment, at: fromNow(ms), seconds_left: Math.round(ms / 1000) });
  return {
    generated_at: new Date(now).toISOString(),
    decisions: { count: 5, oldest_at: fromNow(-7 * HOUR) },
    overnight: {
      since: fromNow(-14 * HOUR),
      total: 46,
      by_automation: [
        { automation: "smart_inbox", name: "Smart inbox", count: 21 },
        { automation: "document_reading", name: "Document reading", count: 12 },
        { automation: "follow_ups", name: "Follow-ups", count: 7 },
        { automation: "live_tracking", name: "Live tracking", count: 6 },
      ],
    },
    at_risk: { count: 5, shipments: atRiskSeed() },
    next_cutoffs: [
      clock("dg", "DG declaration cut-off", SHIPMENT.exp0418, 14 * HOUR + 10 * MIN),
      clock("si", "SI cut-off", SHIPMENT.exp0418, 18 * HOUR + 42 * MIN),
      clock("vgm", "VGM cut-off", SHIPMENT.exp0418, 26 * HOUR),
      clock("si", "SI cut-off", SHIPMENT.exp0421, 28 * HOUR),
      clock("cy", "CY cut-off", SHIPMENT.exp0409, 44 * HOUR),
      clock("doc", "Documents cut-off", SHIPMENT.exp0415, 4 * DAY),
    ],
    documents: { ready: 212, in_review: 9, awaited: 7, mismatches: 4 },
    phases: [
      { phase: "planning", label: "Planning", count: 6 },
      { phase: "pre_shipment", label: "Pre-shipment", count: 11 },
      { phase: "in_transit", label: "In transit", count: 14 },
      { phase: "post_shipment", label: "Post-shipment", count: 5 },
      { phase: "ready_to_close", label: "Ready to close", count: 2 },
      { phase: "on_hold", label: "On hold", count: 1 },
    ],
    receivables: {
      available: true,
      amounts_visible: true,
      message: "",
      outstanding: [
        { currency: "USD", amount: "1840000.0000", count: 19 },
        { currency: "EUR", amount: "412650.5000", count: 6 },
        { currency: "AED", amount: "96400.0000", count: 2 },
      ],
      overdue: [
        { currency: "USD", amount: "186000.0000", count: 3 },
        { currency: "EUR", amount: "18320.0000", count: 1 },
      ],
      ageing: [
        { bucket: "current", label: "Not due", currency: "USD", amount: "1654000.0000", count: 16 },
        { bucket: "1_30", label: "1–30 days", currency: "USD", amount: "142600.0000", count: 2 },
        { bucket: "31_60", label: "31–60 days", currency: "USD", amount: "43400.0000", count: 1 },
        { bucket: "61_90", label: "61–90 days", currency: "USD", amount: "0.0000", count: 0 },
        { bucket: "90_plus", label: "Over 90 days", currency: "USD", amount: "0.0000", count: 0 },
        { bucket: "current", label: "Not due", currency: "EUR", amount: "394330.5000", count: 5 },
        { bucket: "1_30", label: "1–30 days", currency: "EUR", amount: "18320.0000", count: 1 },
      ],
      overdue_invoices: 4,
      realisation_open: 7,
      reminders_waiting: 2,
    },
    ai_feed: activitySeed().filter((e) => e.actor_type === "ai").slice(0, 5),
  };
}

/** Receivables as a role without finance access sees them: counts and buckets, no amounts. */
export function hideAmounts(r: OperationsSummary["receivables"]): OperationsSummary["receivables"] {
  return {
    ...r,
    amounts_visible: false,
    message: "Amounts need finance access.",
    outstanding: r.outstanding?.map((x) => ({ ...x, amount: null })),
    overdue: r.overdue?.map((x) => ({ ...x, amount: null })),
    ageing: r.ageing?.map((x) => ({ ...x, amount: null })),
  };
}

/* ------------------------------------------------------------------ activity */

export function activitySeed(): ActivityEvent[] {
  let n = 0;
  const e = (type: string, subject_type: string, subject_id: string, line: string, agoMs: number, actor_type: ActivityEvent["actor_type"], actor_id: string | null, payload: Record<string, unknown> = {}): ActivityEvent => ({
    id: uid("evt", ++n),
    type,
    subject_type,
    subject_id,
    line,
    created_at: fromNow(-agoMs),
    actor_type,
    actor_id,
    payload,
  });
  return [
    e("document.data_changed", "document", uid("doc", 4), "Filed 3 VGM slips to EXP-0418 containers", 1 * HOUR + 23 * MIN, "ai", null, { shipment_ref: "EXP-0418" }),
    e("message.queued", "shipment", SHIPMENT.exp0418, "Sent routine SI reminder to BlueWave Forwarding", 1 * HOUR + 45 * MIN, "ai", null, { ref: "EXP-0418" }),
    e("payment.matched", "invoice", SUBJECT.inv0362, "Matched USD 42,800.00 from Demo Auto Parts to INV-26-0362", 2 * HOUR + 6 * MIN, "ai", null, { amount: "42800.00", currency: "USD", ref: "INV-26-0362" }),
    e("inbox.thread_linked", "message_thread", uid("thr", 1), "Linked PO 4500-2231 from Demo Chemie to SO-26-0231", 3 * HOUR, "ai", null),
    e("task.updated", "task", uid("tsk", 3), "Rahul completed “Check COA against spec”", 3 * HOUR + 40 * MIN, "human", rahul.id),
    e("shipment.milestone_recorded", "shipment", SHIPMENT.exp0402, "EXP-0402 arrived at Jebel Ali", 5 * HOUR, "system", null, { ref: "EXP-0402" }),
    e("shipment.booking_confirmed", "shipment", SHIPMENT.exp0421, "Priya recorded booking 26MUN-118204", 7 * HOUR, "human", priya.id, { ref: "EXP-0421" }),
    e("inbox.thread_held", "message_thread", uid("thr", 5), "Held an email asking to change Demo Porto Santos Bombas' bank details", 5 * HOUR + 2 * MIN, "ai", null),
    e("document.approved", "document", uid("doc", 1), "Asha approved the commercial invoice for EXP-0418", 20 * HOUR, "human", asha.id),
    e("quotation.sent", "quotation", SUBJECT.qt0114, "Kiran sent QT-26-114 to Demo Nairobi Agro Imports", 26 * HOUR, "human", kiran.id, { ref: "QT-26-114" }),
    e("shipment.status_changed", "shipment", SHIPMENT.exp0397, "EXP-0397 sailed from Nhava Sheva on Maersk Kalmar", 12 * DAY, "system", null, { ref: "EXP-0397" }),
    e("interaction.logged", "party", PARTY.nairobi, "Kiran logged a call with Demo Nairobi Agro Imports", 2 * DAY, "human", kiran.id),
    e("sales_order.confirmed", "sales_order", SUBJECT.so0231, "Arjun confirmed SO-26-0231", 2 * DAY + 3 * HOUR, "human", arjun.id, { ref: "SO-26-0231" }),
    e("document.data_changed", "document", uid("doc", 409), "Read BL draft v2 for EXP-0409: 2 differences from the invoice", 26 * HOUR, "ai", null),
  ];
}

/* ------------------------------------------------------------------ tasks */

export function tasksSeed(): Task[] {
  let n = 0;
  const t = (
    title: string,
    subject_type: Task["subject_type"],
    subject_id: string,
    dueMs: number | null,
    opts: Partial<Pick<Task, "status" | "priority" | "assignee_user_id" | "detail" | "source" | "assignee_type" | "remind_at" | "archived_at">> & { checklist?: [string, boolean][] } = {},
  ): Task => {
    n += 1;
    const id = uid("tsk", n);
    const status = opts.status ?? "open";
    const due_at = dueMs === null ? null : fromNow(dueMs);
    const checklist = (opts.checklist ?? []).map(([label, done], i) => ({ id: uid("chk", n * 100 + i), label, done, position: i + 1, done_at: done ? fromNow(-HOUR) : null, done_by: done ? (opts.assignee_user_id ?? asha.id) : null }));
    const closed = status === "done" || status === "cancelled";
    return {
      id,
      title,
      detail: opts.detail ?? null,
      subject_type,
      subject_id,
      subject: { id: subject_id, type: subject_type, label: subjectLabel(subject_id), type_label: TYPE_LABEL[subject_type] ?? "Record" },
      about_type: null,
      about_id: null,
      assignee_type: opts.assignee_type ?? "human",
      assignee_user_id: opts.assignee_user_id === undefined ? asha.id : opts.assignee_user_id,
      status,
      status_label: { open: "Open", in_progress: "In progress", waiting_external: "Waiting on someone else", blocked: "Blocked", done: "Done", cancelled: "Cancelled" }[status],
      priority: opts.priority ?? "normal",
      source: opts.source ?? "manual",
      due_at,
      remind_at: closed ? null : (opts.remind_at ?? null),
      overdue: !closed && dueMs !== null && dueMs < 0,
      completed_at: closed ? fromNow(-2 * HOUR) : null,
      checklist,
      checklist_done: checklist.filter((c) => c.done).length,
      checklist_total: checklist.length,
      archived_at: opts.archived_at ?? null,
      created_at: fromNow(-3 * DAY),
      created_by: asha.id,
      version: 1,
    };
  };
  return [
    t("File DG declaration for EXP-0418", "shipment", SHIPMENT.exp0418, 12 * HOUR, { priority: "urgent", status: "in_progress", source: "timer", checklist: [["MSDS from supplier", true], ["UN1173 packing group II confirmed", true], ["Submit on carrier portal", false]] }),
    t("Approve BL draft v2 corrections", "shipment", SHIPMENT.exp0409, 20 * HOUR, { priority: "high", assignee_user_id: rahul.id, status: "blocked", detail: "Waiting for the carrier to fix the consignee name." }),
    t("Check COA against spec", "shipment", SHIPMENT.exp0415, -6 * HOUR, { status: "done", assignee_user_id: rahul.id }),
    t("Chase certificate of origin from Demo Anand Organics", "shipment", SHIPMENT.exp0415, 16 * HOUR, { source: "ai", assignee_user_id: rahul.id, status: "waiting_external" }),
    t("Send SI to BlueWave", "shipment", SHIPMENT.exp0418, 17 * HOUR, { priority: "high", checklist: [["Container numbers", true], ["Seal numbers", false], ["HS codes per line", true]] }),
    t("Confirm booking with CMA CGM", "shipment", SHIPMENT.exp0421, -4 * HOUR, { priority: "high", assignee_user_id: priya.id }),
    t("Courier original documents to Al Safa", "shipment", SHIPMENT.exp0402, -1 * DAY, { assignee_user_id: priya.id }),
    t("Present documents to bank under LC-BR-77120", "shipment", SHIPMENT.exp0397, 2 * DAY, { priority: "urgent", assignee_user_id: asha.id, remind_at: fromNow(1 * DAY) }),
    t("Call Demo Auto Parts about balance USD 21,400.00", "invoice", SUBJECT.inv0362, 3 * HOUR, { source: "ai", assignee_user_id: asha.id }),
    t("Send quotation QT-26-114", "quotation", SUBJECT.qt0114, 1 * DAY, { assignee_user_id: kiran.id }),
    t("Issue proforma for SO-26-0231", "sales_order", SUBJECT.so0231, 2 * DAY + 4 * HOUR, { assignee_user_id: arjun.id }),
    t("Book survey for damp cumin claim", "sales_order", uid("so", 244), 5 * DAY, { assignee_user_id: arjun.id, priority: "low" }),
    t("Update Demo Nairobi Agro Imports KYC", "party", PARTY.nairobi, 9 * DAY, { assignee_user_id: null }),
    t("Review Q1 volumes with Demo Chemie", "party", PARTY.rhein, null, { assignee_user_id: kiran.id, priority: "low" }),
    t("Arrange pre-shipment inspection", "shipment", SHIPMENT.imp0012, 4 * DAY, { assignee_user_id: null, status: "open" }),
    t("Old: re-weigh container", "shipment", SHIPMENT.exp0391, -10 * DAY, { status: "cancelled", assignee_user_id: priya.id }),
    t("Archived: duplicate VGM task", "shipment", SHIPMENT.exp0418, 1 * DAY, { archived_at: fromNow(-1 * DAY) }),
    t("Track ETA Antwerp", "shipment", SHIPMENT.exp0391, 1 * DAY, { source: "tracking", assignee_type: "ai", assignee_user_id: null, status: "in_progress" }),
  ];
}

/* ------------------------------------------------------------------ notifications */

export function notificationsSeed(): Notification[] {
  let n = 0;
  const x = (kind: Notification["kind"], kind_label: string, title: string, body: string | null, agoMs: number, subject_type: string | null, subject_id: string | null, read = false, actor_id: string | null = null): Notification => ({
    id: uid("ntf", ++n),
    kind,
    kind_label,
    title,
    body,
    created_at: fromNow(-agoMs),
    read_at: read ? fromNow(-agoMs + 10 * MIN) : null,
    subject_type,
    subject_id,
    actor_id,
  });
  return [
    x("cutoff_near", "Cut-offs coming up", "DG declaration cut-off for EXP-0418 in 14 h", "Hapag-Lloyd, Nhava Sheva", 20 * MIN, "shipment", SHIPMENT.exp0418),
    x("approval_waiting", "Approvals waiting for you", "Reply to Demo Chemie is waiting for you", "Drafted by AI from the PO thread", 45 * MIN, "approval", uid("apr", 901)),
    x("task_assigned", "Task assigned to you", "Priya assigned you “Present documents to bank under LC-BR-77120”", null, 2 * HOUR, "task", uid("tsk", 8), false, priya.id),
    x("mention", "Mentions", "Rahul mentioned you on EXP-0409", "“@Asha can you approve the corrected BL today?”", 3 * HOUR, "shipment", SHIPMENT.exp0409, false, rahul.id),
    x("payment_overdue", "Overdue payments", "INV-26-0362 is 3 days overdue", "Demo Auto Parts · USD 21,400.00", 6 * HOUR, "invoice", SUBJECT.inv0362, true),
    x("shipment_alert", "Shipment alerts", "EXP-0402 arrived at Jebel Ali", null, 5 * HOUR, "shipment", SHIPMENT.exp0402, true),
    x("task_reminder", "Task reminders", "Reminder: Send SI to BlueWave", "Due tomorrow 10:00", 26 * HOUR, "task", uid("tsk", 5), true),
    x("export_ready", "Exports ready", "Your export “Open shipments” is ready", "XLSX · 38 rows", 2 * DAY, null, null, true),
    x("shipment_alert", "Shipment alerts", "EXP-0397 rolled to Maersk Kalmar 248S", "ETA Santos moved by 4 days", 3 * DAY, "shipment", SHIPMENT.exp0397, true),
  ];
}

/* ------------------------------------------------------------------ calendar (CAL-01) */

export function calendarSeed(): CalendarEvent[] {
  let n = 0;
  const c = (kind: CalendarEvent["kind"], label: string, ms: number, subject_type: CalendarEvent["subject_type"], subject_id: string, detail: string | null, opts: { allDay?: boolean; tz?: string | null; done?: boolean; ref?: string } = {}): CalendarEvent => ({
    id: uid("cal", ++n),
    kind,
    label,
    at: opts.allDay ? `${fromNow(ms).slice(0, 10)}T00:00:00.000Z` : fromNow(ms),
    all_day: !!opts.allDay,
    time_zone: opts.tz ?? null,
    subject_type,
    subject_id,
    ref: opts.ref ?? subjectLabel(subject_id),
    detail,
    done: !!opts.done,
  });
  return [
    c("cutoff", "DG declaration cut-off", 14 * HOUR, "shipment", SHIPMENT.exp0418, "Hapag-Lloyd · Nhava Sheva", { tz: "Asia/Kolkata" }),
    c("cutoff", "SI cut-off", 18 * HOUR, "shipment", SHIPMENT.exp0418, "Hapag-Lloyd · Nhava Sheva", { tz: "Asia/Kolkata" }),
    c("cutoff", "VGM cut-off", 26 * HOUR, "shipment", SHIPMENT.exp0418, "Hapag-Lloyd · Nhava Sheva", { tz: "Asia/Kolkata" }),
    c("cutoff", "CY cut-off", 44 * HOUR, "shipment", SHIPMENT.exp0409, "ONE · Chennai", { tz: "Asia/Kolkata" }),
    c("etd", "ETD", 3 * DAY, "shipment", SHIPMENT.exp0409, "Chennai → Busan"),
    c("etd", "ETD", 10 * DAY, "shipment", SHIPMENT.exp0418, "Nhava Sheva → Hamburg"),
    c("eta", "ETA", 4 * DAY, "shipment", SHIPMENT.exp0402, "Jebel Ali", { tz: "Asia/Dubai" }),
    c("eta", "ETA", 26 * DAY, "shipment", SHIPMENT.exp0397, "Santos", { tz: "America/Sao_Paulo" }),
    c("eta", "ETA", 1 * DAY, "shipment", SHIPMENT.exp0391, "Antwerp", { tz: "Europe/Brussels" }),
    c("lc_presentation", "Present documents (LC)", 2 * DAY, "letter_of_credit", uid("lc", 77120), "Demo Porto Santos Bombas · 21 days after BL", { allDay: true, ref: "LC-BR-77120" }),
    c("lc_expiry", "LC expiry", 60 * DAY, "letter_of_credit", uid("lc", 77120), "Banco Exemplo, São Paulo", { allDay: true, ref: "LC-BR-77120" }),
    c("payment_due", "Balance due", -3 * DAY, "invoice", SUBJECT.inv0362, "Demo Auto Parts · USD 21,400.00", { allDay: true }),
    c("realisation_due", "Realisation due", 45 * DAY, "invoice", uid("inv", 384), "EXP-0384 · India pack: 9 months from export", { allDay: true, ref: "INV-26-0384" }),
    c("certificate_expiry", "Halal certificate expires", 20 * DAY, "party", PARTY.rhein, "Supplier certificate on file", { allDay: true, ref: "Demo Chemie Handel GmbH" }),
    c("licence_expiry", "Export licence expires", 75 * DAY, "party", PARTY.nairobi, "Kenya import permit (buyer)", { allDay: true, ref: "Demo Nairobi Agro Imports Ltd" }),
    c("task_due", "Send SI to BlueWave", 17 * HOUR, "task", uid("tsk", 5), "Task on EXP-0418", { ref: "EXP-0418" }),
    c("cutoff", "SI cut-off", -2 * DAY, "shipment", SHIPMENT.exp0402, "MSC · Mundra", { done: true, tz: "Asia/Kolkata" }),
  ];
}

/* ------------------------------------------------------------------ playbooks (TSK-03/04) */

export function playbooksSeed(): Playbook[] {
  const step = (n: number, title: string, anchor: Playbook["steps"][number]["anchor"], offset_days: number, opts: Partial<Playbook["steps"][number]> = {}) => ({
    id: uid("pbs", n),
    title,
    anchor,
    offset_days,
    at_hour: 10,
    priority: "normal" as const,
    assignee: "owner",
    checklist: [],
    ...opts,
  });
  return [
    {
      id: uid("pbk", 1),
      name: "FCL export, sea",
      description: "Standard steps for a full-container export by sea.",
      applies_to: "Export · FCL",
      steps: [
        step(1, "Send SI to forwarder", "si_cutoff", -1, { priority: "high", checklist: ["Container and seal numbers", "HS codes per line", "Consignee and notify"] }),
        step(2, "Declare VGM", "vgm_cutoff", -1, { priority: "high" }),
        step(3, "Check BL draft against invoice", "etd", -2, { priority: "high" }),
        step(4, "Send shipment advice to buyer", "etd", 1),
        step(5, "Present documents to bank", "etd", 7, { priority: "urgent", checklist: ["BL original", "Commercial invoice", "Packing list", "Certificate of origin"] }),
        step(6, "Confirm arrival with buyer", "eta", 1, { priority: "low" }),
      ],
      version: 2,
      archived_at: null,
      created_at: fromNow(-90 * DAY),
      updated_at: fromNow(-12 * DAY),
    },
    {
      id: uid("pbk", 2),
      name: "Dangerous goods add-on",
      description: "Extra steps for DG cargo (IMDG).",
      applies_to: "DG cargo",
      steps: [
        step(7, "Collect MSDS from supplier", "booking_confirmed", 1, { priority: "high" }),
        step(8, "File DG declaration", "si_cutoff", -2, { priority: "urgent" }),
        step(9, "Label and placard check at stuffing", "cy_cutoff", -1),
      ],
      version: 1,
      archived_at: null,
      created_at: fromNow(-40 * DAY),
      updated_at: fromNow(-40 * DAY),
    },
    {
      id: uid("pbk", 3),
      name: "Air export (old)",
      description: null,
      applies_to: "Export · air",
      steps: [step(10, "Book with airline", "etd", -5)],
      version: 3,
      archived_at: fromNow(-5 * DAY),
      created_at: fromNow(-200 * DAY),
      updated_at: fromNow(-5 * DAY),
    },
  ];
}

/** Known dates of the demo shipments, for applying playbooks. */
export function shipmentDatesSeed(): Record<string, { dates: ShipmentDates; owner: string | null }> {
  return {
    [SHIPMENT.exp0418]: { owner: asha.id, dates: { booking_confirmed: fromNow(-5 * DAY), si_cutoff: fromNow(18 * HOUR), vgm_cutoff: fromNow(26 * HOUR), cy_cutoff: fromNow(2 * DAY), etd: fromNow(10 * DAY), eta: fromNow(33 * DAY) } },
    [SHIPMENT.exp0421]: { owner: priya.id, dates: { si_cutoff: fromNow(28 * HOUR) } },
    [SHIPMENT.exp0409]: { owner: rahul.id, dates: { booking_confirmed: fromNow(-8 * DAY), si_cutoff: fromNow(-1 * DAY), vgm_cutoff: fromNow(-12 * HOUR), cy_cutoff: fromNow(44 * HOUR), etd: fromNow(3 * DAY), eta: fromNow(12 * DAY) } },
    [SHIPMENT.imp0012]: { owner: null, dates: {} },
    [SHIPMENT.exp0402]: { owner: priya.id, dates: { booking_confirmed: fromNow(-30 * DAY), si_cutoff: fromNow(-22 * DAY), vgm_cutoff: fromNow(-21 * DAY), cy_cutoff: fromNow(-21 * DAY), etd: fromNow(-19 * DAY), eta: fromNow(4 * DAY) } },
    [SHIPMENT.exp0397]: { owner: asha.id, dates: { booking_confirmed: fromNow(-40 * DAY), si_cutoff: fromNow(-26 * DAY), etd: fromNow(-24 * DAY), eta: fromNow(26 * DAY) } },
  };
}
