"use client";

// SET-15 Security: workspace sign-in policy (GET/PUT /workspace/security, ADR 0119 §3–§4), data region, model
// training, my sessions (Clerk-owned, E03: mock only); SET-17 delete workspace.
import { useState } from "react";
import { otherSessions, regionLabel, type SecurityPolicy } from "@/lib/api/security";
import { useRevokeSession, useSaveSecurityPolicy, useSecurityPolicy, useSessions } from "@/lib/api/security/hooks";
import { useWorkspace } from "@/lib/api/workspace/hooks";
import { getApiMode } from "@/lib/api/core/config";
import { ApiError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { Button, Callout, Pill, Switch } from "@/components/ui";
import { ConfirmDialog } from "@/components/ui/overlay";
import { IconShield, IconLock } from "@/components/ui/icons";
import { formatRelative } from "@/lib/format";
import { Panel, PanelHead, QueryGate, ReadOnlyNote, SettingsPage, useHas, useRun, useSettingsT } from "../kit";
import { DeleteWorkspaceDialog, DeletionBanner } from "./deletion";
import { ResidencyCard } from "./residency-card";

export function SecurityScreen() {
  const { t } = useSettingsT();
  const has = useHas();
  const q = useSecurityPolicy();
  const [deleting, setDeleting] = useState(false);
  return (
    <SettingsPage screen="SET-15" title={t("sections.security.label")} description={t("security.intro")} banner={<DeletionBanner />}>
      <QueryGate query={q} fields={6}>
        {() => <Policy policy={q.data!} canEdit={has("settings:manage")} />}
      </QueryGate>
      <ResidencyCard />
      <Sessions />
      {has("workspace:data") && (
        <Panel as="section" aria-labelledby="danger-h" className="border-block-line">
          <PanelHead title={<span id="danger-h">{t("security.danger.title")}</span>} meta={t("security.danger.meta")} />
          <div className="flex flex-wrap items-center justify-between gap-3 p-4">
            <p className="m-0 max-w-[60ch] text-[13px] text-ink-3">{t("security.danger.body")}</p>
            <Button variant="danger" onClick={() => setDeleting(true)}>
              {t("delete.title")}
            </Button>
          </div>
        </Panel>
      )}
      <DeleteWorkspaceDialog open={deleting} onClose={() => setDeleting(false)} />
    </SettingsPage>
  );
}

function Policy({ policy, canEdit }: { policy: SecurityPolicy; canEdit: boolean }) {
  const { t } = useSettingsT();
  const save = useSaveSecurityPolicy();
  const ws = useWorkspace();
  const run = useRun();
  const errorText = useErrorText();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Turning the policy on needs a second factor in your own session (ADR 0119 §3); turning it off never does.
  const ownFirst = !policy.require_two_factor && !policy.session_two_factor;
  const write = async (require_two_factor: boolean) => {
    setError(null);
    try {
      await run(() => save.mutateAsync({ require_two_factor }), { success: require_two_factor ? t("security.twoStep.on") : t("security.twoStep.off"), rethrow: true });
    } catch (err) {
      setError(err instanceof ApiError && err.code === "two_factor_enable_first" ? t("security.twoStep.ownFirst") : errorText(err));
    }
  };
  return (
    <Panel as="section" aria-labelledby="policy-h">
      <PanelHead title={<span id="policy-h">{t("security.policy.title")}</span>} meta={t("security.policy.meta")} />
      <div className="flex min-w-0 flex-col gap-5 p-4">
        {!canEdit && <ReadOnlyNote>{t("security.readOnlyAdmins")}</ReadOnlyNote>}
        <div className="flex flex-col gap-2">
          <Switch
            checked={policy.require_two_factor}
            onChange={(on) => (on ? setConfirming(true) : void write(false))}
            disabled={!canEdit || ownFirst || save.isPending}
            label={t("security.twoFactor")}
            description={t("security.twoFactorHelp")}
          />
          {canEdit && ownFirst && !error && <Callout tone="warn">{t("security.twoStep.ownFirst")}</Callout>}
          {error && (
            <p role="alert" className="m-0 text-[12.5px] text-block-ink">
              {error}
            </p>
          )}
        </div>
        <div className="min-w-0">
          <div className="text-[13px] font-medium text-ink">{t("security.sso")}</div>
          <p className="m-0 mt-0.5 max-w-[68ch] text-[12.5px] leading-[19px] text-ink-3">{policy.sso}</p>
        </div>
        <div className="grid gap-3 rounded-card bg-subtle p-3 sm:grid-cols-2">
          <div className="flex min-w-0 items-start gap-2.5">
            <IconShield size={15} className="mt-0.5 shrink-0 text-ink-3" />
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-ink">{t("security.region")}</div>
              {ws.data ? <div className="text-[12.5px] text-ink-3">{regionLabel(ws.data.home_cell)}</div> : ws.isPending ? <div className="skeleton mt-1 h-3.5 w-28 rounded-control" /> : null}
            </div>
          </div>
          <div className="flex min-w-0 items-start gap-2.5">
            <IconLock size={15} className="mt-0.5 shrink-0 text-ink-3" />
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-ink">{t("security.training")}</div>
              <div className="text-[12.5px] text-ink-3">{t("security.trainingValue")}</div>
            </div>
          </div>
        </div>
      </div>
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title={t("security.twoStep.confirmTitle")}
        confirmLabel={t("security.twoStep.confirm")}
        onConfirm={async () => {
          await write(true);
          setConfirming(false);
        }}
      >
        <p className="m-0">{t("security.twoStep.confirmBody")}</p>
      </ConfirmDialog>
    </Panel>
  );
}

function Sessions() {
  const { t } = useSettingsT();
  const q = useSessions();
  const revoke = useRevokeSession();
  const run = useRun();
  const list = q.data ?? [];
  const others = otherSessions(list);
  if (getApiMode() !== "mock")
    return (
      <Panel as="section" aria-labelledby="sessions-h">
        <PanelHead title={<span id="sessions-h">{t("security.sessions.title")}</span>} meta={t("security.sessions.meta")} />
        <p className="m-0 p-4 text-[13px] text-ink-3">{t("security.sessionsManagedElsewhere")}</p>
      </Panel>
    );
  return (
    <Panel as="section" aria-labelledby="sessions-h">
      <PanelHead
        title={<span id="sessions-h">{t("security.sessions.title")}</span>}
        meta={t("security.sessions.meta")}
        actions={
          others.length > 1 ? (
            <Button size="sm" variant="secondary" onClick={() => run(async () => { for (const s of others) await revoke.mutateAsync(s); }, { success: t("security.sessions.allOut") })}>
              {t("security.sessions.signOutOthers")}
            </Button>
          ) : null
        }
      />
      {q.isPending ? (
        <div className="skeleton m-4 h-24 rounded-control" />
      ) : (
        <ul className="m-0 list-none divide-y divide-hairline p-0">
          {list.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-[13.5px] font-medium text-ink">
                  {t("security.sessions.device", { device: s.device, browser: s.browser })}
                  {s.current && <Pill tone="ok">{t("security.sessions.thisDevice")}</Pill>}
                </div>
                <div className="text-[12.5px] text-ink-4">
                  {s.location} · <span className="mono">{s.ip_masked}</span> · {s.current ? t("security.sessions.activeNow") : t("security.sessions.lastActive", { when: formatRelative(s.last_active_at) })}
                </div>
              </div>
              {!s.current && (
                <Button size="sm" variant="ghost" onClick={() => run(() => revoke.mutateAsync(s), { success: t("security.sessions.signedOut", { device: s.device }) })}>
                  {t("security.sessions.signOut")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
