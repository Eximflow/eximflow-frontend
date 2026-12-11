"use client";

/**
 * OPS-03 / OPS-04 dialogs: grant and decline a top-up request, and add or deduct a workspace's credits.
 * Conflicts from the API: 409 `credit_request_closed` and 412 close the dialog with their message (the queue refetches
 * after every attempt); 409 `credits_would_go_negative` stays inline in the change dialog; anything else stays inline too.
 */
import { useRef, useState } from "react";
import { ApiError } from "@/lib/api/core/errors";
import { useChangeCredits, useDeclineCreditRequest, useGrantCreditRequest } from "@/lib/api/ops/credits";
import type { OpsCreditRequest } from "@/lib/api/ops/types";
import { formatNumber } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { Button, Dialog, DialogBody, Textarea, TextInput, useToast } from "@/components/ui";
import { formatCredits } from "../insights/shared";

const MAX_TEXT = 500;
/** What an operator may grant in one go (the API's own cap is higher). */
export const MAX_GRANT = 100_000;
export const DEFAULT_GRANT = "1500";
/** The API's cap on one change (`MAX_CREDIT`). */
export const MAX_CHANGE = 1_000_000;
const CLOSED = "credit_request_closed";
const NEGATIVE = "credits_would_go_negative";

/** A positive amount with at most 4 decimals ("1500", "0.25"), normalised; null when it isn't one. */
export function parseCreditAmount(raw: string, max = Infinity): string | null {
  const v = raw.trim();
  if (!/^\d+(\.\d{1,4})?$/.test(v)) return null;
  const n = Number(v);
  if (!(n > 0) || n > max) return null;
  return v.includes(".") ? v.replace(/0+$/, "").replace(/\.$/, "") : v.replace(/^0+(?=\d)/, "");
}

const InlineError = ({ error }: { error: string | null }) =>
  error ? (
    <p role="alert" className="m-0 mt-2 text-[12.5px] text-block-ink">
      {error}
    </p>
  ) : null;

const messageOf = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

/** Failures of grant/decline: a closed or stale request closes the dialog with its own message. */
function useResolveFailure(onClose: () => void) {
  const t = useT("ops");
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  return {
    error,
    clear: () => setError(null),
    onError: (err: unknown) => {
      if (err instanceof ApiError && err.status === 409 && err.code === CLOSED) {
        onClose();
        toast(t("credits.conflict.closed"), { tone: "warn" });
      } else if (err instanceof ApiError && err.status === 412) {
        onClose();
        toast(t("credits.conflict.stale"), { tone: "warn" });
      } else setError(messageOf(err, t("credits.conflict.failed")));
    },
  };
}

export function GrantDialog({ row, onClose }: { row: OpsCreditRequest; onClose: () => void }) {
  const t = useT("ops");
  const toast = useToast();
  const grant = useGrantCreditRequest();
  const [amount, setAmount] = useState(DEFAULT_GRANT);
  const [note, setNote] = useState("");
  const [touched, setTouched] = useState(false);
  const fail = useResolveFailure(onClose);
  const parsed = parseCreditAmount(amount, MAX_GRANT);
  const max = formatNumber(MAX_GRANT);
  const submit = () => {
    if (!parsed) {
      setTouched(true);
      return;
    }
    fail.clear();
    grant.mutate(
      { tenantId: row.workspace.tenant_id, requestId: row.id, version: row.version, amount: parsed, note: note.trim() || null },
      {
        onSuccess: () => {
          onClose();
          toast(t("credits.grant.done", { count: Number(parsed), amount: formatCredits(parsed), name: row.workspace.name }), { tone: "ok" });
        },
        onError: fail.onError,
      },
    );
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("credits.grant.title", { name: row.workspace.name })}
      description={t("credits.grant.body")}
      size="sm"
      dismissible={!grant.isPending}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={grant.isPending}>
            {t("credits.cancel")}
          </Button>
          <Button variant="primary" loading={grant.isPending} onClick={submit}>
            {t("credits.grant.confirm")}
          </Button>
        </>
      }
    >
      <DialogBody>
        <div className="flex flex-col gap-3">
          <TextInput label={t("credits.grant.amount")} required inputMode="decimal" value={amount} onChange={setAmount} hint={t("credits.grant.amountHint", { max })} error={touched && !parsed ? t("credits.grant.amountInvalid", { max }) : undefined} />
          <Textarea label={t("credits.grant.note")} optional value={note} onChange={setNote} maxLength={MAX_TEXT} rows={3} />
        </div>
        <InlineError error={fail.error} />
      </DialogBody>
    </Dialog>
  );
}

export function DeclineDialog({ row, onClose }: { row: OpsCreditRequest; onClose: () => void }) {
  const t = useT("ops");
  const toast = useToast();
  const decline = useDeclineCreditRequest();
  const [note, setNote] = useState("");
  const [touched, setTouched] = useState(false);
  const fail = useResolveFailure(onClose);
  const missing = note.trim() === "";
  const submit = () => {
    if (missing) {
      setTouched(true);
      return;
    }
    fail.clear();
    decline.mutate(
      { tenantId: row.workspace.tenant_id, requestId: row.id, version: row.version, note: note.trim() },
      {
        onSuccess: () => {
          onClose();
          toast(t("credits.decline.done", { reference: row.reference, name: row.workspace.name }), { tone: "ok" });
        },
        onError: fail.onError,
      },
    );
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("credits.decline.title", { name: row.workspace.name })}
      description={t("credits.decline.body")}
      size="sm"
      dismissible={!decline.isPending}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={decline.isPending}>
            {t("credits.cancel")}
          </Button>
          <Button variant="dangerSolid" loading={decline.isPending} onClick={submit}>
            {t("credits.decline.confirm")}
          </Button>
        </>
      }
    >
      <DialogBody>
        <Textarea label={t("credits.decline.note")} required value={note} onChange={setNote} maxLength={MAX_TEXT} rows={3} error={touched && missing ? t("credits.decline.noteRequired") : undefined} />
        <InlineError error={fail.error} />
      </DialogBody>
    </Dialog>
  );
}

/**
 * "Add credits" sends `top_up` with a positive amount; "Deduct credits" sends `adjustment` with a negative one. The
 * idempotency key lives as long as the body is the same, so a blind retry after a timeout can't post twice; when the
 * operator edits the amount or reason, the next attempt gets a new key (the API replays the first entry for a known key,
 * whatever the body says). The toast reads the amount from the entry the API returns.
 */
export function ChangeCreditsDialog({ mode, tenantId, workspaceName, onClose }: { mode: "add" | "deduct"; tenantId: string; workspaceName: string; onClose: () => void }) {
  const t = useT("ops");
  const toast = useToast();
  const change = useChangeCredits();
  const attempt = useRef<{ key: string; body: string } | null>(null);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const parsed = parseCreditAmount(amount, MAX_CHANGE);
  const noReason = reason.trim() === "";
  const adding = mode === "add";
  const max = formatNumber(MAX_CHANGE);
  const submit = () => {
    if (!parsed || noReason) {
      setTouched(true);
      return;
    }
    setError(null);
    const body = { kind: adding ? ("top_up" as const) : ("adjustment" as const), amount: adding ? parsed : `-${parsed}`, reason: reason.trim() };
    const text = JSON.stringify(body);
    if (attempt.current?.body !== text) attempt.current = { key: crypto.randomUUID(), body: text };
    change.mutate(
      { tenantId, idempotencyKey: attempt.current.key, body },
      {
        onSuccess: (entry) => {
          const done = entry.amount.replace(/^[-+]/, "");
          onClose();
          toast(t(adding ? "credits.change.added" : "credits.change.deducted", { count: Number(done), amount: formatCredits(done), name: workspaceName }), { tone: "ok" });
        },
        onError: (err) => setError(err instanceof ApiError && err.status === 409 && err.code === NEGATIVE ? t("credits.change.negative") : messageOf(err, t("credits.change.failed"))),
      },
    );
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t(adding ? "credits.change.addTitle" : "credits.change.deductTitle", { name: workspaceName })}
      description={t(adding ? "credits.change.addBody" : "credits.change.deductBody")}
      size="sm"
      dismissible={!change.isPending}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={change.isPending}>
            {t("credits.cancel")}
          </Button>
          <Button variant={adding ? "primary" : "dangerSolid"} loading={change.isPending} onClick={submit}>
            {t(adding ? "credits.change.addConfirm" : "credits.change.deductConfirm")}
          </Button>
        </>
      }
    >
      <DialogBody>
        <div className="flex flex-col gap-3">
          <TextInput label={t("credits.change.amount")} required inputMode="decimal" value={amount} onChange={setAmount} hint={t("credits.change.amountHint", { max })} error={touched && !parsed ? t("credits.change.amountInvalid", { max }) : undefined} />
          <Textarea label={t("credits.change.reason")} required value={reason} onChange={setReason} maxLength={MAX_TEXT} rows={3} error={touched && noReason ? t("credits.change.reasonRequired") : undefined} />
        </div>
        <InlineError error={error} />
      </DialogBody>
    </Dialog>
  );
}
