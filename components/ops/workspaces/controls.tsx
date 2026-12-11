"use client";

/**
 * OPS-07 Workspace detail controls (platform console): suspend / resume, the AI override and the monthly usage limits.
 * Operators write; `reviewer` sees everything read-only (no buttons, no inputs). Every write needs a reason that stays
 * internal (members never see it). 409 `workspace_already_held` / `workspace_not_held` means the status changed under you:
 * a message and a refetch.
 */
import { useState } from "react";
import { cn } from "@/lib/cn";
import { ApiError } from "@/lib/api/core/errors";
import { formatDateTime } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { compare } from "@/lib/print/decimal";
import { useResumeWorkspace, useSaveAiOverride, useSaveLimits, useSuspendWorkspace, useWorkspaceLimits } from "@/lib/api/ops/workspaces";
import { AI_FEATURES, AI_OVERRIDE_MODES, LIMIT_KEYS, type AIFeature, type AIOverrideMode, type LimitKey, type OpsAIOverride, type OpsLimit, type OpsLimitWrite, type OpsWorkspaceDetail, type PlatformHold } from "@/lib/api/ops/types";
import { Button, ButtonLink, Card, Checkbox, Dialog, DialogBody, ErrorState, NumberInput, Pill, Segmented, Skeleton, Textarea, useToast } from "@/components/ui";
import type { Tone } from "@/lib/api/core/types";
import { browserTimeZone } from "../insights/shared";

const MAX_TEXT = 500;
const HOLD_CONFLICTS = new Set(["workspace_already_held", "workspace_not_held"]);

export const HOLD_TONE: Record<PlatformHold | "none", Tone> = { none: "ok", pending_approval: "warn", suspended: "block", declined: "neutral" };

/** The hold of a workspace as a pill ("Active" when it has none). */
export function HoldPill({ hold }: { hold: PlatformHold | null }) {
  const t = useT("ops");
  return <Pill tone={HOLD_TONE[hold ?? "none"]}>{t(`workspaces.hold.${hold ?? "none"}`)}</Pill>;
}

/** "early_access" → "Early access": plan codes are the API's, shown as words. */
export function planLabel(code: string | null, none: string): string {
  if (!code) return none;
  const words = code.replace(/[_-]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const InlineError = ({ error }: { error: string | null }) =>
  error ? (
    <p role="alert" className="m-0 mt-2 text-[12.5px] text-block-ink">
      {error}
    </p>
  ) : null;

/* ------------------------------------------------------------------ suspend / resume */

/** Suspend (no hold yet) or Resume (suspended); a workspace waiting for approval or declined is decided on Sign-ups. */
export function HoldActions({ workspace }: { workspace: OpsWorkspaceDetail }) {
  const t = useT("ops");
  const [asking, setAsking] = useState<"suspend" | "resume" | null>(null);
  // The dialogs hang off `asking`, not off the hold: the answer to the call flips the hold (and the button), and the
  // dialog must outlive that to close itself and show its toast.
  return (
    <>
      {workspace.hold === null && (
        <Button variant="danger" onClick={() => setAsking("suspend")}>
          {t("workspaces.hold.suspend.button")}
        </Button>
      )}
      {workspace.hold === "suspended" && (
        <Button variant="primary" onClick={() => setAsking("resume")}>
          {t("workspaces.hold.resume.button")}
        </Button>
      )}
      {(workspace.hold === "pending_approval" || workspace.hold === "declined") && (
        <ButtonLink href="/ops/signups" variant="secondary">
          {t("workspaces.hold.decideOnSignups")}
        </ButtonLink>
      )}
      {asking === "suspend" && <SuspendDialog workspace={workspace} onClose={() => setAsking(null)} />}
      {asking === "resume" && <ResumeDialog workspace={workspace} onClose={() => setAsking(null)} />}
    </>
  );
}

function useHoldFailure(onClose: () => void) {
  const t = useT("ops");
  const errorText = useErrorText();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const onError = (err: unknown) => {
    if (err instanceof ApiError && err.status === 409 && err.code && HOLD_CONFLICTS.has(err.code)) {
      onClose();
      toast(t("workspaces.hold.conflict"), { tone: "warn" });
    } else setError(errorText(err));
  };
  return { error, onError, clear: () => setError(null) };
}

function SuspendDialog({ workspace, onClose }: { workspace: OpsWorkspaceDetail; onClose: () => void }) {
  const t = useT("ops");
  const toast = useToast();
  const suspend = useSuspendWorkspace(workspace.tenant_id);
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const fail = useHoldFailure(onClose);
  const missing = reason.trim() === "";
  const submit = () => {
    if (missing) {
      setTouched(true);
      return;
    }
    fail.clear();
    suspend.mutate(reason.trim(), {
      onSuccess: () => {
        onClose();
        toast(t("workspaces.hold.suspend.done", { name: workspace.name }), { tone: "ok" });
      },
      onError: fail.onError,
    });
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("workspaces.hold.suspend.title", { name: workspace.name })}
      description={t("workspaces.hold.suspend.body")}
      size="sm"
      dismissible={!suspend.isPending}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={suspend.isPending}>
            {t("workspaces.hold.cancel")}
          </Button>
          <Button variant="dangerSolid" loading={suspend.isPending} onClick={submit}>
            {t("workspaces.hold.suspend.confirm")}
          </Button>
        </>
      }
    >
      <DialogBody>
        <Textarea label={t("workspaces.hold.suspend.reason")} hint={t("workspaces.hold.suspend.reasonHint")} required value={reason} onChange={setReason} maxLength={MAX_TEXT} rows={3} error={touched && missing ? t("workspaces.hold.suspend.reasonRequired") : undefined} />
        <InlineError error={fail.error} />
      </DialogBody>
    </Dialog>
  );
}

function ResumeDialog({ workspace, onClose }: { workspace: OpsWorkspaceDetail; onClose: () => void }) {
  const t = useT("ops");
  const toast = useToast();
  const resume = useResumeWorkspace(workspace.tenant_id);
  const [note, setNote] = useState("");
  const fail = useHoldFailure(onClose);
  const submit = () => {
    fail.clear();
    resume.mutate(note.trim() || null, {
      onSuccess: () => {
        onClose();
        toast(t("workspaces.hold.resume.done", { name: workspace.name }), { tone: "ok" });
      },
      onError: fail.onError,
    });
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("workspaces.hold.resume.title", { name: workspace.name })}
      description={t("workspaces.hold.resume.body")}
      size="sm"
      dismissible={!resume.isPending}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={resume.isPending}>
            {t("workspaces.hold.cancel")}
          </Button>
          <Button variant="primary" loading={resume.isPending} onClick={submit}>
            {t("workspaces.hold.resume.confirm")}
          </Button>
        </>
      }
    >
      <DialogBody>
        <Textarea label={t("workspaces.hold.resume.note")} optional value={note} onChange={setNote} maxLength={MAX_TEXT} rows={3} />
        <InlineError error={fail.error} />
      </DialogBody>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ AI override */

export function AiOverrideCard({ tenantId, current, canEdit }: { tenantId: string; current: OpsAIOverride; canEdit: boolean }) {
  const t = useT("ops");
  const toast = useToast();
  const errorText = useErrorText();
  const save = useSaveAiOverride(tenantId);
  const [mode, setMode] = useState<AIOverrideMode>(current.mode);
  const [features, setFeatures] = useState<ReadonlySet<AIFeature>>(() => new Set(current.features));
  const [reason, setReason] = useState(current.reason ?? "");
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reasonMissing = mode !== "none" && reason.trim() === "";
  const featuresMissing = mode === "features_off" && features.size === 0;
  const featureName = (f: AIFeature) => t(`workspaces.feature.${f}`);
  const setBy = current.set_at ? (current.set_by_email ? t("workspaces.ai.setBy", { who: current.set_by_email, time: formatDateTime(current.set_at, { timeZone: browserTimeZone() }) }) : null) : null;

  const submit = () => {
    if (reasonMissing || featuresMissing) {
      setTouched(true);
      return;
    }
    setError(null);
    const body = mode === "none" ? { mode } : mode === "all_off" ? { mode, features: [], reason: reason.trim() } : { mode, features: AI_FEATURES.filter((f) => features.has(f)), reason: reason.trim() };
    save.mutate(body, {
      onSuccess: (saved) => {
        setTouched(false);
        if (saved.mode === "none") setReason("");
        if (saved.mode !== "none") toast(t("workspaces.ai.saved"), { tone: "ok" });
        else if (current.mode !== "none") toast(t("workspaces.ai.cleared"), { tone: "ok" }); // nothing was set: nothing to say
      },
      onError: (err) => setError(errorText(err)),
    });
  };

  return (
    <Card className="flex flex-col gap-3 p-4" data-testid="ops-ai-override">
      <div>
        <h2 className="m-0 text-[15px] font-semibold text-ink">{t("workspaces.ai.title")}</h2>
        <p className="m-0 mt-0.5 text-[13px] text-ink-3">{t("workspaces.ai.hint")}</p>
      </div>

      {canEdit ? (
        <>
          <Segmented<AIOverrideMode> label={t("workspaces.ai.mode.label")} value={mode} onChange={(m) => { setMode(m); setReason(m === current.mode ? (current.reason ?? "") : ""); setTouched(false); }} items={AI_OVERRIDE_MODES.map((m) => ({ key: m, label: t(`workspaces.ai.mode.${m}`) }))} />
          {mode === "features_off" && (
            <fieldset className="m-0 min-w-0 border-0 p-0">
              <legend className="mb-2 text-[13px] font-medium text-ink-2">{t("workspaces.ai.features")}</legend>
              <div className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2 wide:grid-cols-3">
                {AI_FEATURES.map((f) => (
                  <Checkbox
                    key={f}
                    checked={features.has(f)}
                    label={featureName(f)}
                    onChange={(on) =>
                      setFeatures((prev) => {
                        const next = new Set(prev);
                        if (on) next.add(f);
                        else next.delete(f);
                        return next;
                      })
                    }
                  />
                ))}
              </div>
              {touched && featuresMissing && (
                <p role="alert" className="m-0 mt-2 text-[12.5px] text-block-ink">
                  {t("workspaces.ai.featuresRequired")}
                </p>
              )}
            </fieldset>
          )}
          {mode !== "none" && <Textarea label={t("workspaces.ai.reason")} required value={reason} onChange={setReason} maxLength={MAX_TEXT} rows={2} error={touched && reasonMissing ? t("workspaces.ai.reasonRequired") : undefined} />}
          <InlineError error={error} />
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" loading={save.isPending} onClick={submit}>
              {t("workspaces.ai.save")}
            </Button>
            {setBy && <span className="text-[12.5px] text-ink-3">{setBy}</span>}
          </div>
        </>
      ) : (
        <div className="flex flex-col gap-1 text-[13.5px]" data-testid="ops-ai-override-readonly">
          <div className="font-medium text-ink">{t(`workspaces.ai.mode.${current.mode}`)}</div>
          {current.mode === "features_off" && <div className="text-ink-2">{current.features.map(featureName).join(", ")}</div>}
          {current.reason && <div className="text-ink-3">{t("workspaces.holdReason", { reason: current.reason })}</div>}
          {setBy && <div className="text-[12.5px] text-ink-3">{setBy}</div>}
        </div>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ limits */

interface Draft {
  limit: string;
  pause: boolean;
  /** Remove this workspace's override: the platform default applies again. */
  inherit: boolean;
}

/** "300.0000" → "300", "12.5000" → "12.5", null → "" (no limit). */
export function trimLimit(v: string | null): string {
  if (v === null) return "";
  return v.includes(".") ? v.replace(/0+$/, "").replace(/\.$/, "") : v;
}

const baselineOf = (l: OpsLimit): Draft => ({ limit: trimLimit(l.limit), pause: l.mode === "pause", inherit: false });
/** Voice minutes count in tenths; everything else is whole (the API refuses other steps). */
export const limitScale = (key: LimitKey): number => (key === "voice_minutes" ? 1 : 0);
const limitMax = (key: LimitKey): string => (key === "seats" ? "100000" : "1000000");

function decimalsOf(v: string): number {
  return v.includes(".") ? v.split(".")[1].length : 0;
}

/** A typed limit the API would refuse: off its step (too many decimals) or over its maximum. Strings and decimal compare, never float. */
export function limitInvalid(key: LimitKey, value: string): boolean {
  if (value === "") return false;
  return decimalsOf(value) > limitScale(key) || compare(value, limitMax(key)) > 0 || compare(value, "0") < 0;
}

const isDirty = (base: Draft, d: Draft): boolean => d.inherit || d.limit !== base.limit || (d.limit !== "" && d.pause !== base.pause);

export function LimitsCard({ tenantId, canEdit }: { tenantId: string; canEdit: boolean }) {
  const t = useT("ops");
  const q = useWorkspaceLimits(tenantId);
  return (
    <Card className="flex flex-col gap-3 p-4" data-testid="ops-limits">
      <div>
        <h2 className="m-0 text-[15px] font-semibold text-ink">{t("workspaces.limits.title")}</h2>
        <p className="m-0 mt-0.5 text-[13px] text-ink-3">{t("workspaces.limits.hint")}</p>
      </div>
      {q.isPending ? (
        <div className="flex flex-col gap-2" aria-busy="true">
          <Skeleton className="h-[44px]" />
          <Skeleton className="h-[44px]" />
          <Skeleton className="h-[44px]" />
        </div>
      ) : q.isError && !q.data ? (
        <ErrorState title={t("workspaces.limits.error")} error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <LimitsForm key={tenantId} tenantId={tenantId} limits={q.data.limits} canEdit={canEdit} />
      )}
    </Card>
  );
}

const rowGrid = "grid grid-cols-1 items-center gap-x-4 gap-y-2 shell:grid-cols-[minmax(0,1.4fr)_minmax(0,0.8fr)_minmax(0,1.2fr)_minmax(0,1.3fr)_minmax(0,1.4fr)]";

function LimitsForm({ tenantId, limits, canEdit }: { tenantId: string; limits: OpsLimit[]; canEdit: boolean }) {
  const t = useT("ops");
  const toast = useToast();
  const errorText = useErrorText();
  const save = useSaveLimits(tenantId);
  const byKey = new Map(limits.map((l) => [l.key, l]));
  const rows = LIMIT_KEYS.map((k) => byKey.get(k)).filter((l): l is OpsLimit => !!l);
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() => Object.fromEntries(rows.map((l) => [l.key, baselineOf(l)])));
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const patch = (key: LimitKey, next: Partial<Draft>) => setDrafts((d) => ({ ...d, [key]: { ...d[key], ...next } }));
  const nameOf = (key: LimitKey) => (key === "seats" ? t("workspaces.limits.name.seats") : t(`workspace.meterName.${key}`));
  const unitOf = (u: string) => (UNITS.has(u) ? t(`workspaces.limits.unit.${u as Unit}`) : u);
  const changed = rows.filter((l) => isDirty(baselineOf(l), drafts[l.key]));
  const anyInvalid = rows.some((l) => !drafts[l.key].inherit && limitInvalid(l.key, drafts[l.key].limit));
  const reasonMissing = reason.trim() === "";

  const submit = () => {
    setTouched(true);
    setError(null);
    if (changed.length === 0) {
      setError(t("workspaces.limits.nothingChanged"));
      return;
    }
    if (anyInvalid || reasonMissing) return;
    const body: OpsLimitWrite[] = changed.map((l) => {
      const d = drafts[l.key];
      return d.inherit ? { key: l.key, limit: null, mode: "alert_only", inherit: true } : { key: l.key, limit: d.limit === "" ? null : d.limit, mode: d.limit !== "" && d.pause ? "pause" : "alert_only", inherit: false };
    });
    save.mutate(
      { limits: body, reason: reason.trim() },
      {
        onSuccess: (saved) => {
          setDrafts(Object.fromEntries(saved.limits.map((l) => [l.key, baselineOf(l)])));
          setReason("");
          setTouched(false);
          toast(t("workspaces.limits.saved"), { tone: "ok" });
        },
        onError: (err) => setError(errorText(err)),
      },
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <div className={cn(rowGrid, "border-b border-hairline pb-2 text-[12.5px] font-medium text-ink-3 max-shell:hidden")} aria-hidden="true">
        <span>{t("workspaces.limits.meter")}</span>
        <span>{t("workspaces.limits.used")}</span>
        <span>{t("workspaces.limits.limit")}</span>
        <span />
        <span />
      </div>
      <ul className="m-0 flex list-none flex-col p-0" aria-label={t("workspaces.limits.label")}>
        {rows.map((l) => {
          const d = drafts[l.key];
          const name = nameOf(l.key);
          const scale = limitScale(l.key);
          return (
            <li key={l.key} data-limit={l.key} className={cn(rowGrid, "border-b border-hairline py-2.5 last:border-b-0")}>
              <span className="min-w-0 text-[13.5px] font-medium text-ink">
                {name}
                <span className="ms-1.5 text-[12px] font-normal text-ink-3">{unitOf(l.unit)}</span>
              </span>
              <span className="text-[13px] tabular-nums text-ink-2">
                <span className="text-ink-3 shell:hidden">{t("workspaces.limits.used")}: </span>
                {trimLimit(l.used)}
                {l.paused && (
                  <Pill tone="warn" className="ms-2">
                    {t("workspaces.limits.paused")}
                  </Pill>
                )}
              </span>
              {canEdit ? (
                <NumberInput
                  label={t("workspaces.limits.limitFor", { name })}
                  labelHidden
                  value={d.limit}
                  onChange={(v) => patch(l.key, { limit: v, inherit: false })}
                  min="0"
                  max={limitMax(l.key)}
                  step={scale ? "0.1" : "1"}
                  scale={scale}
                  placeholder={t("workspaces.limits.unlimited")}
                  disabled={d.inherit}
                />
              ) : (
                <span className="text-[13px] tabular-nums text-ink">{l.limit === null ? t("workspaces.limits.unlimited") : trimLimit(l.limit)}</span>
              )}
              {canEdit ? (
                <Checkbox label={t("workspaces.limits.pause")} checked={d.pause && d.limit !== ""} disabled={d.inherit || d.limit === ""} onChange={(on) => patch(l.key, { pause: on })} />
              ) : (
                <span className="text-[12.5px] text-ink-3">{l.mode === "pause" && l.limit !== null ? t("workspaces.limits.pause") : ""}</span>
              )}
              <span className="flex min-w-0 flex-wrap items-center gap-2 text-[12.5px] text-ink-3">
                {d.inherit ? (
                  <>
                    <span>{t("workspaces.limits.willUseDefault")}</span>
                    {canEdit && (
                      <Button size="sm" variant="ghost" onClick={() => patch(l.key, { inherit: false })}>
                        {t("workspaces.limits.undo")}
                      </Button>
                    )}
                  </>
                ) : (
                  <>
                    <span>{t(`workspaces.limits.source.${l.source}`)}</span>
                    {canEdit && l.overridden && (
                      <Button size="sm" variant="ghost" onClick={() => patch(l.key, { inherit: true })} aria-label={t("workspaces.limits.useDefaultFor", { name })}>
                        {t("workspaces.limits.useDefault")}
                      </Button>
                    )}
                  </>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      {canEdit && (
        <>
          <Textarea label={t("workspaces.limits.reason")} required value={reason} onChange={setReason} maxLength={MAX_TEXT} rows={2} error={touched && reasonMissing && changed.length > 0 ? t("workspaces.limits.reasonRequired") : undefined} />
          {touched && anyInvalid && (
            <p role="alert" className="m-0 text-[12.5px] text-block-ink">
              {t("workspaces.limits.invalid")}
            </p>
          )}
          <InlineError error={error} />
          <div>
            <Button variant="primary" loading={save.isPending} onClick={submit}>
              {t("workspaces.limits.save")}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

const UNIT_LIST = ["page", "message", "draft", "action", "question", "minute", "record_month", "call", "container_month", "member"] as const;
type Unit = (typeof UNIT_LIST)[number];
const UNITS: ReadonlySet<string> = new Set(UNIT_LIST);
