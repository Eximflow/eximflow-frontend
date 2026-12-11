"use client";

// OPS-05 Sign-ups (platform console): the approval switch, the sign-ups list and Approve / Decline for pending ones.
/**
 * The switch asks first (turning it on or off only affects sign-ups from then on), then sends `PUT {required}`.
 * Pending / Active / Declined are tabs over `GET /ops/v1/signups?status=`; a decision refetches them, so the row
 * moves tabs. 409 `signup_not_pending` (someone else decided first) shows a message and refetches. The `reviewer`
 * role reads: no switch, no decision buttons. Below 900 px the table becomes a card list.
 */
import { useState } from "react";
import { ApiError } from "@/lib/api/core/errors";
import { formatDateTime } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { useApproveSignup, useDeclineSignup, usePendingSignups, useSetSignupApproval, useSignupApproval, useSignups } from "@/lib/api/ops/signups";
import { SIGNUP_STATUSES, type OpsSignup, type SignupStatus } from "@/lib/api/ops/types";
import { Button, Card, ConfirmDialog, countryName, Dialog, DialogBody, EmptyState, ErrorState, Pill, Segmented, Skeleton, Switch, Textarea, useToast } from "@/components/ui";
import { useOperator } from "../operator-gate";
import { browserTimeZone, formatOpsDate } from "../insights/shared";

const MAX_TEXT = 500;
const NOT_PENDING = "signup_not_pending";

const when = (iso: string) => formatDateTime(iso, { timeZone: browserTimeZone() });

export function SignupsScreen() {
  const t = useT("ops");
  const me = useOperator();
  const canDecide = me.role === "operator";
  const [status, setStatus] = useState<SignupStatus>("pending");
  const list = useSignups(status);
  const pending = usePendingSignups();
  const [deciding, setDeciding] = useState<{ kind: "approve" | "decline"; row: OpsSignup } | null>(null);

  return (
    <div data-screen="OPS-05" className="flex flex-col gap-5">
      <div className="min-w-0">
        <h1 className="m-0 text-[22px] font-semibold tracking-[-0.015em] text-ink">{t("signups.title")}</h1>
        <p className="m-0 mt-1 text-[13.5px] text-ink-3">{t("signups.intro")}</p>
      </div>

      <ApprovalSwitch canChange={canDecide} />

      <Segmented<SignupStatus>
        label={t("signups.tabs.label")}
        value={status}
        onChange={setStatus}
        items={SIGNUP_STATUSES.map((s) => ({ key: s, label: t(`signups.tabs.${s}`), count: s === "pending" ? pending.data?.length : undefined }))}
      />

      {list.isPending ? (
        <div className="flex flex-col gap-3" aria-busy="true" data-testid="ops-signups-loading">
          <Skeleton className="h-[56px]" rounded="card" />
          <Skeleton className="h-[56px]" rounded="card" />
          <Skeleton className="h-[56px]" rounded="card" />
        </div>
      ) : list.isError && !list.data ? (
        <Card>
          <ErrorState title={t("signups.error")} error={list.error} onRetry={() => list.refetch()} />
        </Card>
      ) : list.data.length === 0 ? (
        <Card>
          <EmptyState title={t(`signups.empty.${status}`)} drawing="chart" compact />
        </Card>
      ) : (
        <SignupsList rows={list.data} status={status} canDecide={canDecide} onDecide={(kind, row) => setDeciding({ kind, row })} />
      )}

      {deciding?.kind === "approve" && <ApproveDialog row={deciding.row} onClose={() => setDeciding(null)} />}
      {deciding?.kind === "decline" && <DeclineDialog row={deciding.row} onClose={() => setDeciding(null)} />}
    </div>
  );
}

/* ------------------------------------------------------------------ the switch */

function ApprovalSwitch({ canChange }: { canChange: boolean }) {
  const t = useT("ops");
  const toast = useToast();
  const setting = useSignupApproval();
  const save = useSetSignupApproval();
  const [asking, setAsking] = useState<boolean | null>(null);
  // the last question stays put while the dialog animates closed (the title must not flip)
  const [last, setLast] = useState(true);
  if (asking !== null && asking !== last) setLast(asking);
  const target = asking ?? last;
  const on = setting.data?.required ?? false;

  const changedBy = setting.data?.updated_at
    ? setting.data.updated_by_email
      ? t("signups.setting.changedBy", { who: setting.data.updated_by_email, time: when(setting.data.updated_at) })
      : t("signups.setting.changedAt", { time: when(setting.data.updated_at) })
    : null;

  return (
    <Card className="flex flex-col gap-2 p-4" data-testid="ops-signup-setting">
      {setting.isPending ? (
        <Skeleton className="h-[40px]" />
      ) : setting.isError && !setting.data ? (
        <ErrorState title={t("signups.setting.error")} error={setting.error} onRetry={() => setting.refetch()} />
      ) : canChange ? (
        <Switch checked={on} onChange={(next) => setAsking(next)} label={t("signups.setting.label")} description={t("signups.setting.hint")} />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[13.5px] font-medium text-ink">{t("signups.setting.label")}</div>
            <div className="text-[12.5px] text-ink-3">{t("signups.setting.hint")}</div>
          </div>
          <Pill tone={on ? "warn" : "neutral"}>{on ? t("signups.setting.on") : t("signups.setting.off")}</Pill>
        </div>
      )}
      {changedBy && <p className="m-0 text-[12.5px] text-ink-3">{changedBy}</p>}

      <ConfirmDialog
        open={asking !== null}
        onClose={() => setAsking(null)}
        title={target ? t("signups.setting.turnOnTitle") : t("signups.setting.turnOffTitle")}
        confirmLabel={target ? t("signups.setting.turnOn") : t("signups.setting.turnOff")}
        busy={save.isPending}
        onConfirm={async () => {
          const next = asking === true;
          try {
            await save.mutateAsync(next);
            setAsking(null);
          } catch (err) {
            setAsking(null);
            toast(t("signups.setting.saveFailed"), { tone: "block", description: err instanceof Error ? err.message : undefined });
          }
        }}
      >
        <p className="m-0">{target ? t("signups.setting.turnOnBody") : t("signups.setting.turnOffBody")}</p>
      </ConfirmDialog>
    </Card>
  );
}

/* ------------------------------------------------------------------ list */

function rolesOf(row: OpsSignup, t: ReturnType<typeof useT>): string {
  return row.trade_roles.map((r) => (r === "exporter" || r === "importer" || r === "trader" ? t(`signups.role.${r}`) : r)).join(", ");
}

function SignupsList({ rows, status, canDecide, onDecide }: { rows: OpsSignup[]; status: SignupStatus; canDecide: boolean; onDecide: (kind: "approve" | "decline", row: OpsSignup) => void }) {
  const t = useT("ops");
  const showActions = status === "pending" && canDecide;
  const actions = (r: OpsSignup) => (
    <span className="flex flex-wrap gap-2">
      <Button size="sm" variant="primary" onClick={() => onDecide("approve", r)} aria-label={t("signups.approve.open", { name: r.name })}>
        {t("signups.approve.button")}
      </Button>
      <Button size="sm" variant="danger" onClick={() => onDecide("decline", r)} aria-label={t("signups.decline.open", { name: r.name })}>
        {t("signups.decline.button")}
      </Button>
    </span>
  );
  const extra = (r: OpsSignup): string | null =>
    status === "declined" ? [r.deletion_scheduled_for ? t("signups.deletesOn", { date: formatOpsDate(r.deletion_scheduled_for) }) : null, r.decision_note ? t("signups.reason", { reason: r.decision_note }) : null].filter(Boolean).join(" · ") || null : null;

  return (
    <div>
      <Card className="overflow-x-auto max-shell:hidden">
        <table className="w-full border-collapse text-[13px]" aria-label={t("signups.table.label")}>
          <thead>
            <tr className="border-b border-hairline bg-subtle text-start">
              {[t("signups.table.workspace"), t("signups.table.country"), t("signups.table.roles"), t("signups.table.creator"), t("signups.table.created"), status === "declined" ? t("signups.table.deletion") : null, showActions ? t("signups.table.actions") : null].map(
                (h, i) => (h ? <th key={i} scope="col" className="whitespace-nowrap px-3 py-2 text-start font-medium text-ink-3">{h}</th> : null),
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.tenant_id} data-signup={r.tenant_id} className="border-b border-hairline last:border-b-0">
                <td className="px-3 py-2.5 font-medium text-ink">{r.name}</td>
                <td className="px-3 py-2.5 text-ink-2">
                  <span title={countryName(r.country)}>{r.country}</span>
                </td>
                <td className="px-3 py-2.5 text-ink-2">{rolesOf(r, t)}</td>
                <td className="px-3 py-2.5 text-ink-2">{r.creator_email ?? "—"}</td>
                <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-ink-2">{when(r.created_at)}</td>
                {status === "declined" && (
                  <td className="px-3 py-2.5 text-ink-2">
                    {r.deletion_scheduled_for ? formatOpsDate(r.deletion_scheduled_for) : "—"}
                    {r.decision_note && <span className="block text-[12px] text-ink-3">{t("signups.reason", { reason: r.decision_note })}</span>}
                  </td>
                )}
                {showActions && <td className="px-3 py-2.5">{actions(r)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <ul className="m-0 flex list-none flex-col gap-3 p-0 shell:hidden" aria-label={t("signups.table.label")}>
        {rows.map((r) => (
          <li key={r.tenant_id} data-signup={r.tenant_id} className="rounded-card border border-hairline bg-panel p-4 shadow-raise">
            <div className="flex items-start justify-between gap-3">
              <span className="min-w-0 truncate font-medium text-ink">{r.name}</span>
              <span className="text-[12.5px] text-ink-3" title={countryName(r.country)}>
                {r.country}
              </span>
            </div>
            <div className="mt-2 grid grid-cols-1 gap-y-1 text-[12.5px] text-ink-2">
              <div>{rolesOf(r, t)}</div>
              <div className="break-all">{r.creator_email ?? "—"}</div>
              <div className="tabular-nums text-ink-3">{when(r.created_at)}</div>
              {extra(r) && <div className="text-ink-3">{extra(r)}</div>}
            </div>
            {showActions && <div className="mt-3">{actions(r)}</div>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------ decisions */

/**
 * Shared failure handling: 409 `signup_not_pending` (someone decided first) closes the dialog with its own message (the
 * lists refetch after every decision); any other failure keeps the dialog open, with what was typed, and shows the error.
 */
function useDecisionFailure(onClose: () => void) {
  const t = useT("ops");
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const onError = (err: unknown) => {
    if (err instanceof ApiError && err.status === 409 && err.code === NOT_PENDING) {
      onClose();
      toast(t("signups.alreadyDecided"), { tone: "warn" });
    } else setError(err instanceof Error && err.message ? err.message : t("signups.decisionFailed"));
  };
  return { error, onError, clear: () => setError(null) };
}

const InlineError = ({ error }: { error: string | null }) =>
  error ? (
    <p role="alert" className="m-0 mt-2 text-[12.5px] text-block-ink">
      {error}
    </p>
  ) : null;

function ApproveDialog({ row, onClose }: { row: OpsSignup; onClose: () => void }) {
  const t = useT("ops");
  const toast = useToast();
  const approve = useApproveSignup();
  const [note, setNote] = useState("");
  const fail = useDecisionFailure(onClose);
  const submit = () => {
    fail.clear();
    approve.mutate(
      { tenantId: row.tenant_id, note: note.trim() || null },
      {
        onSuccess: () => {
          onClose();
          toast(t("signups.approve.done", { name: row.name }), { tone: "ok" });
        },
        onError: fail.onError,
      },
    );
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("signups.approve.title", { name: row.name })}
      description={t("signups.approve.body")}
      size="sm"
      dismissible={!approve.isPending}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={approve.isPending}>
            {t("signups.cancel")}
          </Button>
          <Button variant="primary" loading={approve.isPending} onClick={submit}>
            {t("signups.approve.confirm")}
          </Button>
        </>
      }
    >
      <DialogBody>
        <Textarea label={t("signups.approve.note")} optional value={note} onChange={setNote} maxLength={MAX_TEXT} rows={3} />
        <InlineError error={fail.error} />
      </DialogBody>
    </Dialog>
  );
}

function DeclineDialog({ row, onClose }: { row: OpsSignup; onClose: () => void }) {
  const t = useT("ops");
  const toast = useToast();
  const decline = useDeclineSignup();
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const fail = useDecisionFailure(onClose);
  const missing = reason.trim() === "";
  const submit = () => {
    if (missing) {
      setTouched(true);
      return;
    }
    fail.clear();
    decline.mutate(
      { tenantId: row.tenant_id, reason: reason.trim() },
      {
        onSuccess: () => {
          onClose();
          toast(t("signups.decline.done", { name: row.name }), { tone: "ok" });
        },
        onError: fail.onError,
      },
    );
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("signups.decline.title", { name: row.name })}
      description={t("signups.decline.body")}
      size="sm"
      dismissible={!decline.isPending}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={decline.isPending}>
            {t("signups.cancel")}
          </Button>
          <Button variant="dangerSolid" loading={decline.isPending} onClick={submit}>
            {t("signups.decline.confirm")}
          </Button>
        </>
      }
    >
      <DialogBody>
        <Textarea label={t("signups.decline.reason")} required value={reason} onChange={setReason} maxLength={MAX_TEXT} rows={3} error={touched && missing ? t("signups.decline.reasonRequired") : undefined} />
        <InlineError error={fail.error} />
      </DialogBody>
    </Dialog>
  );
}
