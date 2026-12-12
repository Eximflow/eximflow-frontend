"use client";

// RPT-15 Schedule report
/**
 * Email a report (or a dashboard) on a schedule. Recipients outside the company make the schedule wait for an
 * approval before anything is sent (rule 4); the footer says so and the action reads "Schedule and ask for
 * approval". The next send is shown live in the schedule's zone (and the viewer's when they differ).
 */
import { useMemo, useState, type KeyboardEvent } from "react";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/choice";
import { Select } from "@/components/ui/combobox";
import { Dialog } from "@/components/ui/overlay";
import { Segmented } from "@/components/ui/primitives";
import { TextInput, Textarea } from "@/components/ui/text-input";
import { Field } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { IconClose, IconOutside } from "@/components/ui/icons";
import { ApiError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { formatInZones } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import {
  asksApprovalAgain,
  scheduleChanges,
  classifyRecipients,
  needsApproval,
  nextRunAt,
  validateSchedule,
  type ReportExportFormat,
  type ReportKey,
  type ReportSchedule,
  type ReportScheduleCreate,
  type ScheduleCadence,
  type ScheduleFrequency,
  type ScheduleRecipient,
  type ScheduleTarget,
} from "@/lib/api/reports";
import {
  useCreateSchedule,
  useDashboards,
  useReportCatalogue,
  useReportMembers,
  useReportViews,
  useUpdateSchedule,
} from "@/lib/api/reports/hooks";
import {
  PHONE_SEGMENTED,
  useDialogFocus,
  useReportLabels,
  useReportsT,
  useReportWorkspace,
  zoneShort,
} from "./context";

const ZONES = [
  "Asia/Kolkata",
  "Asia/Dubai",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Asia/Ho_Chi_Minh",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Zurich",
  "Africa/Nairobi",
  "Africa/Johannesburg",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "America/Sao_Paulo",
  "America/Lima",
  "Australia/Sydney",
  "UTC",
];

export interface ScheduleDialogProps {
  open: boolean;
  onClose: () => void;
  /** Editing an existing schedule. */
  schedule?: ReportSchedule | null;
  /** Prefill for a new schedule (from a report or a dashboard). */
  target?: ScheduleTarget | null;
  /** The viewer has unsaved changes the schedule won't include. */
  unsavedView?: boolean;
  onSaved?: (s: ReportSchedule) => void;
}

interface Draft {
  name: string;
  target: ScheduleTarget | null;
  cadence: ScheduleCadence;
  format: ReportExportFormat;
  recipients: ScheduleRecipient[];
  subject: string;
  message: string;
  skip_if_empty: boolean;
}

function initialDraft(
  s: ReportSchedule | null | undefined,
  target: ScheduleTarget | null | undefined,
  zone: string,
  myEmail: string | null,
): Draft {
  if (s)
    return {
      name: s.name,
      target: s.target,
      cadence: { ...s.cadence },
      format: s.format,
      recipients: s.recipients.map((r) => ({ ...r })),
      subject: s.subject ?? "",
      message: s.message ?? "",
      skip_if_empty: s.skip_if_empty,
    };
  return {
    name: "",
    target: target ?? null,
    cadence: {
      frequency: "weekly",
      weekdays: [1],
      day_of_month: null,
      time: "08:00",
      timezone: zone,
    },
    format: target?.kind === "dashboard" ? "pdf" : "xlsx",
    recipients: myEmail ? [{ email: myEmail }] : [],
    subject: "",
    message: "",
    skip_if_empty: false,
  };
}

/** A stored schedule as a create body, to see what the person changed. */
function scheduleAsBody(s: ReportSchedule): ReportScheduleCreate {
  return { name: s.name, target: s.target, cadence: s.cadence, format: s.format, recipients: s.recipients, subject: s.subject, message: s.message, skip_if_empty: s.skip_if_empty };
}

const CODE_FIELDS: Record<string, string> = {
  format_not_supported: "format",
  target_not_readable: "target",
  unknown_report: "target",
  saved_view_mismatch: "target.saved_view_id",
  dashboard_not_found: "target.dashboard_id",
  recipient_not_member: "recipients",
  recipient_needs_address: "recipients",
};

/** The field a backend code concerns; `cadence_invalid` names its own (`details.field`: weekdays, day_of_month, timezone, time). */
function codeField(e: ApiError): string | undefined {
  if (e.code === "cadence_invalid") {
    const f = e.problem.details?.field;
    return `cadence.${typeof f === "string" && ["weekdays", "day_of_month", "timezone", "time"].includes(f) ? f : "time"}`;
  }
  return CODE_FIELDS[e.code ?? ""];
}

export function ScheduleDialog({
  open,
  onClose,
  schedule,
  target,
  unsavedView,
  onSaved,
}: ScheduleDialogProps) {
  const { tl } = useReportsT();
  const focusRef = useDialogFocus<HTMLFormElement>(open && !schedule);
  const ws = useReportWorkspace();
  const toast = useToast();
  const errorText = useErrorText();
  const now = useNow(30_000);
  const catalogue = useReportCatalogue();
  const labels = useReportLabels(
    null,
    catalogue.data?.home_pack ?? ws.homePack,
  );
  const members = useReportMembers();
  const dashboards = useDashboards();
  const create = useCreateSchedule();
  const update = useUpdateSchedule();
  const me = members.data?.find((m) => m.id === ws.userId) ?? null;
  const [draft, setDraft] = useState<Draft>(() =>
    initialDraft(schedule, target, ws.timeZone, null),
  );
  const [touched, setTouched] = useState(false);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [recipientText, setRecipientText] = useState("");

  // Each time the dialog opens: start from the schedule (edit) or a fresh draft (new).
  const openKey = open ? `open:${schedule?.id ?? "new"}` : "closed";
  const [seenKey, setSeenKey] = useState(openKey);
  const [meAdded, setMeAdded] = useState(false);
  if (seenKey !== openKey) {
    setSeenKey(openKey);
    if (open) {
      setDraft(initialDraft(schedule, target, ws.timeZone, me?.email ?? null));
      setTouched(false);
      setServerErrors({});
      setFormError(null);
      setRecipientText("");
      setMeAdded(!!me);
    }
  }
  // My address arrives with the members list: add it to a new, untouched schedule once.
  if (
    open &&
    !schedule &&
    me &&
    !meAdded &&
    !touched &&
    draft.recipients.length === 0
  ) {
    setMeAdded(true);
    setDraft((d) => ({ ...d, recipients: [{ email: me.email }] }));
  }

  const reportKey =
    draft.target?.kind === "report" ? draft.target.report_key : null;
  const views = useReportViews(reportKey);
  const entry = catalogue.data?.items.find((r) => r.key === reportKey) ?? null;
  const formats: ReportExportFormat[] =
    draft.target?.kind === "dashboard"
      ? ["xlsx", "pdf"]
      : (entry?.formats ?? ["xlsx", "csv", "pdf"]);
  const recipients = useMemo(
    () => classifyRecipients(draft.recipients, members.data ?? []),
    [draft.recipients, members.data],
  );
  const outside = needsApproval(recipients);
  // A new schedule follows the report's formats (a dashboard can't be CSV). An existing one keeps its own format:
  // changing it silently would ask for approval again, so a format the report no longer takes shows as an error.
  const shownFormat = !schedule && !formats.includes(draft.format) ? formats[0] : draft.format;
  const body: ReportScheduleCreate = {
    name: draft.name.trim(),
    target: draft.target as ScheduleTarget,
    cadence: {
      ...draft.cadence,
      weekdays:
        draft.cadence.frequency === "weekly" ? draft.cadence.weekdays : null,
      day_of_month:
        draft.cadence.frequency === "monthly"
          ? draft.cadence.day_of_month
          : null,
    },
    format: shownFormat,
    recipients: recipients.map((r) => ({
      user_id: r.user_id ?? null,
      email: r.email,
      name: r.name ?? null,
    })),
    subject: draft.subject.trim() || null,
    message: draft.message.trim() || null,
    skip_if_empty: draft.skip_if_empty,
  };
  // The backend's rule (shared with the mock): a change to what was approved sends the schedule back for approval.
  const reopens =
    !!schedule &&
    asksApprovalAgain(schedule, {
      target: body.target,
      format: body.format,
      recipients,
      subject: body.subject,
      message: body.message,
      cadence: body.cadence,
    });
  const clientErrors = validateSchedule(
    { ...body, target: draft.target ?? undefined },
    { reportFormats: formats },
  );
  const errors: Record<string, string> = touched
    ? {
        ...Object.fromEntries(
          Object.entries(clientErrors).map(([k, v]) => [
            k,
            tl(`schedule.errors.${v}`),
          ]),
        ),
        ...serverErrors,
      }
    : serverErrors;
  const next = nextRunAt(body.cadence, now);
  const zones = next
    ? formatInZones(next, body.cadence.timezone, ws.timeZone)
    : null;

  const patch = (p: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...p }));
    setServerErrors({});
  };
  const patchCadence = (p: Partial<ScheduleCadence>) =>
    patch({ cadence: { ...draft.cadence, ...p } });

  const mergeRecipients = (
    list: ScheduleRecipient[],
    raw: string,
  ): ScheduleRecipient[] => {
    const out = [...list];
    for (const p of raw
      .split(/[,;\s]+/)
      .map((x) => x.trim())
      .filter(Boolean)) {
      const m = members.data?.find(
        (x) =>
          x.email.toLowerCase() === p.toLowerCase() ||
          x.name.toLowerCase() === p.toLowerCase(),
      );
      const email = m?.email ?? p;
      if (!out.some((r) => r.email.toLowerCase() === email.toLowerCase()))
        out.push({ email, user_id: m?.id ?? null, name: m?.name ?? null });
    }
    return out;
  };
  const addRecipient = (raw: string) => {
    if (!raw.trim()) return;
    patch({ recipients: mergeRecipients(draft.recipients, raw) });
    setRecipientText("");
  };

  const onRecipientKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === "," || e.key === ";") {
      e.preventDefault();
      addRecipient(recipientText);
    } else if (
      e.key === "Backspace" &&
      !recipientText &&
      draft.recipients.length
    ) {
      patch({ recipients: draft.recipients.slice(0, -1) });
    }
  };

  const busy = create.isPending || update.isPending;
  const submit = () => {
    setTouched(true);
    setFormError(null);
    let recs = draft.recipients;
    if (recipientText.trim()) {
      recs = mergeRecipients(recs, recipientText);
      patch({ recipients: recs });
      setRecipientText("");
    }
    const finalBody: ReportScheduleCreate = {
      ...body,
      recipients: classifyRecipients(recs, members.data ?? []).map((r) => ({
        user_id: r.user_id ?? null,
        email: r.email,
        name: r.name ?? null,
      })),
    };
    if (
      Object.keys(
        validateSchedule(
          { ...finalBody, target: draft.target ?? undefined },
          { reportFormats: formats },
        ),
      ).length
    )
      return;
    const done = (s: ReportSchedule) => {
      toast(
        s.status === "pending_approval"
          ? tl("schedule.savedPending")
          : tl("schedule.saved"),
        { tone: s.status === "pending_approval" ? "warn" : "ok" },
      );
      onSaved?.(s);
      onClose();
    };
    const fail = (e: unknown) => {
      // The codes the backend raises for a schedule, each shown on the field it concerns.
      const field = e instanceof ApiError ? codeField(e) : undefined;
      if (e instanceof ApiError && field) setServerErrors({ [field]: errorText(e) });
      else if (e instanceof ApiError && e.kind === "validation" && Object.keys(e.fieldErrors).length)
        setServerErrors(e.fieldErrors);
      else setFormError(errorText(e));
    };
    if (schedule)
      update.mutate(
        { schedule, body: scheduleChanges(scheduleAsBody(schedule), finalBody) },
        { onSuccess: done, onError: fail },
      );
    else create.mutate(finalBody, { onSuccess: done, onError: fail });
  };

  const reportOptions = (catalogue.data?.items ?? [])
    .filter((r) => r.available)
    .map((r) => ({ value: r.key, label: labels.title(r.key) }));
  const viewOptions = [
    { value: "", label: tl("schedule.defaultView") },
    ...(views.data ?? []).map((v) => ({ value: v.id, label: v.name })),
  ];
  const dashOptions = (dashboards.data ?? [])
    .filter((d) => !d.archived_at)
    .map((d) => ({ value: d.id, label: d.name }));
  const weekdays = [1, 2, 3, 4, 5, 6, 7];
  const recipientError =
    errors.recipients ??
    Object.entries(errors).find(([k]) => k.startsWith("recipients."))?.[1];

  return (
    <Dialog
      open={open}
      onClose={onClose}
      dismissible={!busy}
      size="lg"
      title={schedule ? tl("schedule.edit") : tl("schedule.title")}
      description={tl("schedule.help")}
      footer={
        <div className="flex w-full flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <p
            className={cn(
              "m-0 flex items-start gap-2 text-[12.5px]",
              outside ? "text-warn-ink" : "text-ink-4",
            )}
          >
            {outside ? (
              <>
                <IconOutside size={14} className="mt-0.5 shrink-0" />
                {reopens
                  ? tl("schedule.reopens")
                  : tl("schedule.needsApproval")}
              </>
            ) : (
              tl("schedule.insideOnly")
            )}
          </p>
          <div className="flex shrink-0 gap-2 max-md:flex-col-reverse">
            <Button onClick={onClose} disabled={busy} className="touch:h-11">
              {tl("views.cancel")}
            </Button>
            <Button
              variant="primary"
              onClick={submit}
              loading={busy}
              className="touch:h-11"
            >
              {schedule
                ? outside && reopens
                  ? tl("schedule.saveForApproval")
                  : tl("schedule.saveChanges")
                : outside
                  ? tl("schedule.createForApproval")
                  : tl("schedule.create")}
            </Button>
          </div>
        </div>
      }
    >
      <form
        ref={focusRef}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="flex flex-col gap-5 px-5 py-4"
      >
        {formError && (
          <p
            role="alert"
            className="m-0 rounded-control border border-block-line bg-block-tint px-3 py-2 text-[13px] text-block-ink"
          >
            {formError}
          </p>
        )}
        {unsavedView && (
          <p className="m-0 rounded-control border border-warn-line bg-warn-tint px-3 py-2 text-[12.5px] text-warn-ink">
            {tl("schedule.unsavedView")}
          </p>
        )}
        <TextInput
          label={tl("schedule.name")}
          value={draft.name}
          onChange={(v) => patch({ name: v })}
          required
          maxLength={120}
          error={errors.name}
          placeholder={tl("schedule.namePlaceholder")}
          autoFocus={!schedule}
        />

        <fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
          <legend className="mb-2 text-[13px] font-semibold text-ink">
            {tl("schedule.what")}
          </legend>
          <Segmented
            className={PHONE_SEGMENTED}
            size="sm"
            label={tl("schedule.what")}
            value={draft.target?.kind ?? "report"}
            onChange={(k) =>
              patch({
                target:
                  k === "dashboard"
                    ? dashOptions[0]
                      ? {
                          kind: "dashboard",
                          dashboard_id: dashOptions[0].value,
                        }
                      : null
                    : reportOptions[0]
                      ? {
                          kind: "report",
                          report_key: (target?.kind === "report"
                            ? target.report_key
                            : reportOptions[0].value) as ReportKey,
                          saved_view_id: null,
                        }
                      : null,
                format: k === "dashboard" ? "pdf" : draft.format,
              })
            }
            items={[
              { key: "report", label: tl("schedule.report") },
              { key: "dashboard", label: tl("schedule.dashboard") },
            ]}
          />
          {draft.target?.kind !== "dashboard" ? (
            <div className="grid gap-3 md:grid-cols-2">
              <Select
                label={tl("schedule.report")}
                value={reportKey ?? ""}
                onChange={(v) =>
                  patch({
                    target: {
                      kind: "report",
                      report_key: v as ReportKey,
                      saved_view_id: null,
                    },
                  })
                }
                options={reportOptions}
                placeholder={tl("schedule.chooseReport")}
                error={errors.target}
              />
              <Select
                label={tl("schedule.view")}
                value={
                  draft.target?.kind === "report"
                    ? (draft.target.saved_view_id ?? "")
                    : ""
                }
                onChange={(v) =>
                  reportKey &&
                  patch({
                    target: {
                      kind: "report",
                      report_key: reportKey,
                      saved_view_id: v || null,
                    },
                  })
                }
                options={viewOptions}
                disabled={!reportKey}
                error={errors["target.saved_view_id"]}
              />
            </div>
          ) : (
            <Select
              label={tl("schedule.dashboard")}
              value={draft.target.dashboard_id}
              onChange={(v) =>
                patch({ target: { kind: "dashboard", dashboard_id: v } })
              }
              options={dashOptions}
              error={errors["target.dashboard_id"] ?? errors.target}
            />
          )}
        </fieldset>

        <fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
          <legend className="mb-2 text-[13px] font-semibold text-ink">
            {tl("schedule.when")}
          </legend>
          <Segmented
            className={PHONE_SEGMENTED}
            size="sm"
            label={tl("schedule.when")}
            value={draft.cadence.frequency}
            onChange={(k: ScheduleFrequency) =>
              patchCadence({
                frequency: k,
                weekdays:
                  k === "weekly"
                    ? draft.cadence.weekdays?.length
                      ? draft.cadence.weekdays
                      : [1]
                    : draft.cadence.weekdays,
                day_of_month:
                  k === "monthly"
                    ? (draft.cadence.day_of_month ?? 1)
                    : draft.cadence.day_of_month,
              })
            }
            items={(["daily", "weekly", "monthly"] as const).map((k) => ({
              key: k,
              label: tl(`schedule.frequency.${k}`),
            }))}
          />
          {draft.cadence.frequency === "weekly" && (
            <Field
              label={tl("schedule.weekdays")}
              error={errors["cadence.weekdays"]}
            >
              <div
                role="group"
                aria-label={tl("schedule.weekdays")}
                className="flex flex-wrap gap-1.5"
              >
                {weekdays.map((d) => {
                  const on = draft.cadence.weekdays?.includes(d) ?? false;
                  return (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={on}
                      aria-label={tl(`schedule.days.${d}`)}
                      onClick={() =>
                        patchCadence({
                          weekdays: on
                            ? (draft.cadence.weekdays ?? []).filter(
                                (x) => x !== d,
                              )
                            : [...(draft.cadence.weekdays ?? []), d].sort(),
                        })
                      }
                      className={cn(
                        "press h-8 min-w-11 rounded-full border px-3 text-[12.5px] font-medium touch:h-11",
                        on
                          ? "border-ink bg-ink text-on-ink"
                          : "border-control bg-panel text-ink-2 hover:bg-subtle",
                      )}
                    >
                      {tl(`schedule.daysShort.${d}`)}
                    </button>
                  );
                })}
              </div>
            </Field>
          )}
          <div className="grid gap-3 md:grid-cols-3">
            {draft.cadence.frequency === "monthly" && (
              <Select
                label={tl("schedule.dayOfMonth")}
                value={String(draft.cadence.day_of_month ?? 1)}
                onChange={(v) => patchCadence({ day_of_month: Number(v) })}
                options={[
                  ...Array.from({ length: 28 }, (_, i) => ({
                    value: String(i + 1),
                    label: String(i + 1),
                  })),
                  { value: "-1", label: tl("schedule.lastDay") },
                ]}
                error={errors["cadence.day_of_month"]}
              />
            )}
            <TextInput
              label={tl("schedule.time")}
              type="time"
              value={draft.cadence.time}
              onChange={(v) => patchCadence({ time: v })}
              error={errors["cadence.time"]}
            />
            <Select
              label={tl("schedule.timezone")}
              value={draft.cadence.timezone}
              onChange={(v) => patchCadence({ timezone: v })}
              options={[
                ...new Set([draft.cadence.timezone, ws.timeZone, ...ZONES]),
              ].map((z) => ({
                value: z,
                label: `${z.replace(/_/g, " ")} · ${zoneShort(z, now)}`,
              }))}
              error={errors["cadence.timezone"]}
            />
          </div>
          <p className="m-0 text-[12.5px] text-ink-3" aria-live="polite">
            {zones ? (
              <>
                {tl("schedule.nextRun", { when: zones.place })}
                {!zones.same && (
                  <span className="text-ink-4">
                    {" "}
                    · {tl("schedule.yourTime", { when: zones.viewer })}
                  </span>
                )}
              </>
            ) : (
              tl("schedule.noNextRun")
            )}
          </p>
        </fieldset>

        <Field label={tl("schedule.format")} error={errors.format}>
          <Segmented
            className={PHONE_SEGMENTED}
            size="sm"
            label={tl("schedule.format")}
            value={shownFormat}
            onChange={(k) => patch({ format: k })}
            items={formats.map((f) => ({
              key: f,
              label: tl(`export.format.${f}`),
            }))}
          />
        </Field>

        <Field
          label={tl("schedule.recipients")}
          error={recipientError}
          hint={tl("schedule.recipientsHint")}
        >
          <div
            className={cn(
              "focus-ring flex min-h-10 flex-wrap items-center gap-1.5 rounded-control border bg-panel px-2 py-1.5",
              recipientError ? "border-block" : "border-control",
            )}
          >
            {recipients.map((r, i) => (
              <span
                key={r.email}
                className={cn(
                  "inline-flex h-7 max-w-full items-center gap-1.5 rounded-full border ps-2.5 text-[12.5px] max-md:h-9",
                  r.external
                    ? "border-warn-line bg-warn-tint text-warn-ink"
                    : "border-line bg-subtle text-ink-2",
                )}
              >
                {r.external && <IconOutside size={12} aria-hidden="true" />}
                <span className="truncate">
                  {r.name ? `${r.name}` : r.email}
                </span>
                {r.external && (
                  <span className="sr-only">({tl("schedule.external")})</span>
                )}
                {r.external && (
                  <span className="text-[11px] font-medium max-md:hidden">
                    · {tl("schedule.external")}
                  </span>
                )}
                <button
                  type="button"
                  aria-label={tl("schedule.removeRecipient", {
                    name: r.name ?? r.email,
                  })}
                  onClick={() =>
                    patch({
                      recipients: draft.recipients.filter((_, j) => j !== i),
                    })
                  }
                  className="inline-flex size-6 items-center justify-center rounded-full hover:bg-panel max-md:size-8"
                >
                  <IconClose size={11} />
                </button>
              </span>
            ))}
            <input
              aria-label={tl("schedule.addRecipient")}
              list="report-schedule-members"
              value={recipientText}
              onChange={(e) => setRecipientText(e.target.value)}
              onKeyDown={onRecipientKey}
              onBlur={() => recipientText.trim() && addRecipient(recipientText)}
              placeholder={recipients.length ? "" : tl("schedule.addRecipient")}
              type="email"
              autoComplete="off"
              className="h-7 min-w-[180px] flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-5 max-md:h-9"
            />
            <datalist id="report-schedule-members">
              {(members.data ?? []).map((m) => (
                <option key={m.id} value={m.email}>
                  {m.name}
                </option>
              ))}
            </datalist>
          </div>
        </Field>

        <div className="grid gap-3">
          <TextInput
            label={tl("schedule.subject")}
            optional
            value={draft.subject}
            onChange={(v) => patch({ subject: v })}
            maxLength={200}
            error={errors.subject}
          />
          <Textarea
            label={tl("schedule.message")}
            optional
            value={draft.message}
            onChange={(v) => patch({ message: v })}
            maxLength={2000}
            rows={2}
            error={errors.message}
          />
          <Checkbox
            checked={draft.skip_if_empty}
            onChange={(v) => patch({ skip_if_empty: v })}
            label={tl("schedule.skipIfEmpty")}
          />
        </div>
      </form>
    </Dialog>
  );
}
