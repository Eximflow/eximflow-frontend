"use client";

// TLY-01 Tally: connection and bridges, the sync log with retries, the mapping, bridge keys and setup steps.
import Link from "next/link";
import { useState } from "react";
import { connectionTone, waitingCount, type BridgeKey, type SyncItem, type SyncKind, type SyncStatus, type TallyStatus } from "@/lib/api/tally";
import { useCreateBridgeKey, useRetryTallyItem, useRevokeBridgeKey, useRotateBridgeKey, useTallyBridgeKeys, useTallyStatus, useTallySyncLog } from "@/lib/api/tally/hooks";
import { subjectHref } from "@/components/shell/subject-links";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { ErrorPanel, NoAccess } from "@/components/patterns";
import { Button, Callout, ConfirmDialog, Dialog, DialogBody, Segmented, Select, TextInput } from "@/components/ui";
import { IconAlert, IconCopy, IconPlus } from "@/components/ui/icons";
import { formatRelative } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { usePermissions } from "@/lib/permissions";
import { Panel, PanelHead, QueryGate, ReadOnlyNote, SettingsPage, StatusLabel, useHas, useRun, type Tx } from "@/components/settings/kit";
import { TallyMappingPanel } from "./tally/mapping-form";
import { TallyReviewsPanel } from "./tally/reviews-panel";

const STATUS_FILTERS = ["all", "needs_attention", "failed", "pending", "succeeded"] as const;
const KINDS: SyncKind[] = ["sales_voucher", "receipt_voucher", "credit_note_voucher", "debit_note_voucher", "cancel_voucher", "purchase_voucher", "payment_voucher", "ledger", "export_masters"];

export function useTallyT() {
  const t = useT("data");
  return { t, tx: t as unknown as Tx };
}

export function TallyScreen() {
  const { t } = useTallyT();
  const { ready } = usePermissions();
  const has = useHas();
  useBreadcrumb("Tally");
  return (
    <SettingsPage screen="TLY-01" title={t("tally.title")} description={t("tally.intro")}>
      {!ready ? <div aria-busy="true" className="skeleton h-[120px] rounded-card" /> : has("finance:read") ? <TallyBody /> : <NoAccess permission="finance:read" />}
    </SettingsPage>
  );
}

/** Mounted only with `finance:read`, so no Tally operation runs for anyone else. */
function TallyBody() {
  const { t } = useTallyT();
  const has = useHas();
  const canWrite = has("finance:write");
  const canManageKeys = has("integrations:manage");
  const canRetry = canWrite || canManageKeys;
  const status = useTallyStatus();
  const s = status.data;
  return (
    <>
      {!canWrite && <ReadOnlyNote>{t("tally.readOnly")}</ReadOnlyNote>}
      <QueryGate query={status} skeleton={<div className="skeleton h-[160px] rounded-card" />}>
        {() => (
          <>
            {s!.connection === "not_set_up" && <SetupSteps />}
            <StatusPanel s={s!} />
          </>
        )}
      </QueryGate>
      <SyncLog canRetry={canRetry} />
      <TallyReviewsPanel canWrite={canWrite} />
      <TallyMappingPanel status={s} canWrite={canWrite} canRefresh={canRetry} />
      {canManageKeys && <BridgeKeys />}
      {s && s.connection !== "not_set_up" && <SetupSteps />}
    </>
  );
}

/* ---------------------------------------------------------------- status */

function StatusPanel({ s }: { s: TallyStatus }) {
  const { t, tx } = useTallyT();
  return (
    <Panel as="section" aria-labelledby="tally-status-h">
      <PanelHead
        title={<span id="tally-status-h">{t("tally.status.title")}</span>}
        meta={s.last_success_at ? t("tally.status.lastSuccess", { when: formatRelative(s.last_success_at) }) : t("tally.status.neverSent")}
        actions={<StatusLabel tone={connectionTone(s.connection)}>{tx(`tally.connection.${s.connection}`)}</StatusLabel>}
      />
      <div className="flex flex-col gap-4 p-4">
        {s.missing_mappings.length > 0 && (
          <Callout tone="warn" title={t("tally.status.missingTitle")}>
            <ul className="m-0 flex list-disc flex-col gap-1 ps-5">
              {s.missing_mappings.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </Callout>
        )}
        <dl className="m-0 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <Fact label={t("tally.status.connection")} value={tx(`tally.connection.${s.connection}`)} detail={s.last_seen_at ? t("tally.status.lastSeen", { when: formatRelative(s.last_seen_at) }) : undefined} />
          <Fact label={t("tally.status.company")} value={s.company ?? t("tally.status.notSet")} wide />
          <Fact label={t("tally.status.waiting")} value={String(waitingCount(s.counts))} />
          <Fact label={t("tally.status.attention")} value={String(s.counts.needs_attention)} tone={s.counts.needs_attention ? "warn" : undefined} />
          <Fact label={t("tally.status.failed")} value={String(s.counts.failed)} tone={s.counts.failed ? "block" : undefined} />
          <Fact label={t("tally.status.succeeded")} value={String(s.counts.succeeded)} />
        </dl>
        <div>
          <h3 className="eyebrow m-0 mb-2 text-ink-4">{t("tally.bridges.title")}</h3>
          {s.bridges.length === 0 ? (
            <p className="m-0 text-[13px] text-ink-4">{t("tally.bridges.none")}</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {s.bridges.map((b) => (
                <li key={b.id} data-testid="tally-bridge" className="flex min-w-0 flex-col gap-1 rounded-control bg-subtle px-3 py-2.5 text-[12.5px] [overflow-wrap:anywhere]">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                    <span className="mono font-medium text-ink">{b.machine_name}</span>
                    <span className="text-ink-3">{t("tally.bridges.version", { version: b.bridge_version })}</span>
                    <span className="text-ink-3">{b.tally_version ?? t("tally.bridges.tallyUnknown")}</span>
                    <span className="text-ink-4">{t("tally.bridges.seen", { when: formatRelative(b.last_seen_at) })}</span>
                  </div>
                  {b.company_open === false && (
                    <p className="m-0 flex items-start gap-1.5 text-warn-ink">
                      <IconAlert size={13} className="mt-0.5 shrink-0" aria-hidden />
                      {t("tally.bridges.companyClosed")}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Panel>
  );
}

function Fact({ label, value, detail, tone, wide }: { label: string; value: string; detail?: string; tone?: "warn" | "block"; wide?: boolean }) {
  return (
    <div className={wide ? "col-span-2 flex min-w-0 flex-col gap-0.5 [overflow-wrap:anywhere] md:col-span-1" : "flex min-w-0 flex-col gap-0.5"}>
      <dt className="text-[12px] text-ink-4">{label}</dt>
      <dd className={tone === "block" ? "m-0 text-[15px] font-semibold text-block-ink" : tone === "warn" ? "m-0 text-[15px] font-semibold text-warn-ink" : "m-0 text-[15px] font-semibold text-ink"}>{value}</dd>
      {detail && <dd className="m-0 text-[12px] text-ink-4">{detail}</dd>}
    </div>
  );
}

/* ---------------------------------------------------------------- sync log */

function SyncLog({ canRetry }: { canRetry: boolean }) {
  const { t, tx } = useTallyT();
  const [status, setStatus] = useState<(typeof STATUS_FILTERS)[number]>("all");
  const [kind, setKind] = useState<"all" | SyncKind>("all");
  const q = useTallySyncLog({ status: status === "all" ? null : (status as SyncStatus), kind: kind === "all" ? null : kind });
  const retry = useRetryTallyItem();
  const run = useRun();
  const [confirming, setConfirming] = useState<SyncItem | null>(null);
  const filtered = status !== "all" || kind !== "all";
  return (
    <Panel as="section" aria-labelledby="tally-log-h" className="min-w-0 overflow-hidden">
      <PanelHead
        className="[&>div]:max-w-full"
        title={<span id="tally-log-h">{t("tally.log.title")}</span>}
        meta={t("tally.log.meta")}
        actions={
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Segmented size="sm" label={t("tally.log.filter")} value={status} onChange={setStatus} items={STATUS_FILTERS.map((k) => ({ key: k, label: tx(`tally.log.filters.${k}`) }))} className="max-w-full overflow-x-auto" />
            <Select size="sm" label={t("tally.log.kind")} labelHidden value={kind} onChange={(v) => setKind(v as "all" | SyncKind)} options={(["all", ...KINDS] as const).map((k) => ({ value: k, label: tx(`tally.log.kinds.${k}`) }))} className="w-[190px] max-w-full" />
          </div>
        }
      />
      {q.query.error ? (
        <ErrorPanel error={q.query.error} onRetry={() => q.query.refetch()} compact />
      ) : q.query.isPending ? (
        <div aria-busy="true" className="skeleton m-4 h-32 rounded-control" />
      ) : q.items.length === 0 ? (
        <p className="m-0 px-4 py-8 text-center text-[13px] text-ink-4">{filtered ? t("tally.log.emptyFiltered") : t("tally.log.empty")}</p>
      ) : (
        <ul className="m-0 list-none divide-y divide-hairline p-0">
          {q.items.map((it) => (
            <LogRow
              key={it.id}
              it={it}
              canRetry={canRetry}
              retrying={retry.isPending && retry.variables?.id === it.id && !retry.variables?.confirmInTally}
              onRetry={() => run(() => retry.mutateAsync({ id: it.id }), { success: t("tally.log.retried", { ref: it.source_ref ?? it.kind_label }) })}
              onConfirm={() => setConfirming(it)}
            />
          ))}
        </ul>
      )}
      {q.hasMore && (
        <div className="border-t border-line-soft p-3 text-center">
          <Button size="sm" variant="ghost" loading={q.isLoadingMore} onClick={() => q.loadMore()}>
            {t("tally.log.more")}
          </Button>
        </div>
      )}
      <ConfirmDialog
        open={!!confirming}
        onClose={() => setConfirming(null)}
        title={t("tally.log.confirmTitle", { ref: confirming?.source_ref ?? confirming?.kind_label ?? "" })}
        confirmLabel={t("tally.log.confirm")}
        onConfirm={async () => {
          const it = confirming;
          setConfirming(null);
          if (it) await run(() => retry.mutateAsync({ id: it.id, confirmInTally: true }), { success: t("tally.log.confirmed") });
        }}
      >
        {t("tally.log.confirmBody")}
      </ConfirmDialog>
    </Panel>
  );
}

function itemTone(s: SyncStatus): "ok" | "warn" | "block" | "neutral" | "info" {
  if (s === "succeeded") return "ok";
  if (s === "failed") return "block";
  if (s === "needs_attention") return "warn";
  if (s === "pending" || s === "leased") return "info";
  return "neutral";
}

function LogRow({ it, canRetry, retrying, onRetry, onConfirm }: { it: SyncItem; canRetry: boolean; retrying: boolean; onRetry: () => void; onConfirm: () => void }) {
  const { t } = useTallyT();
  const href = subjectHref(it.source_type, it.source_id);
  const showRetry = canRetry && it.can_retry;
  const inDoubt = canRetry && it.error_code === "in_doubt";
  return (
    <li data-testid="tally-log-row" className="grid min-w-0 gap-x-4 gap-y-1.5 px-4 py-3 md:grid-cols-[minmax(0,1fr)_150px_auto] md:items-start">
      <div className="min-w-0 [overflow-wrap:anywhere]">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px]">
          <span className="font-medium text-ink">{it.kind_label}</span>
          {it.source_ref &&
            (href ? (
              <Link href={href} className="hit-y mono text-action hover:underline">
                {it.source_ref}
              </Link>
            ) : (
              <span className="mono text-ink-3">{it.source_ref}</span>
            ))}
        </div>
        <div className="text-[12px] text-ink-4">
          {formatRelative(it.updated_at)}
          {it.voucher_type ? ` · ${it.voucher_number ? t("tally.log.voucher", { type: it.voucher_type, number: it.voucher_number }) : it.voucher_type}` : ""}
          {it.attempts > 1 ? ` · ${t("tally.log.attempts", { count: it.attempts })}` : ""}
        </div>
        {it.error_message && <p className={it.status === "failed" ? "m-0 mt-1 text-[12.5px] text-block-ink" : "m-0 mt-1 text-[12.5px] text-ink-2"}>{it.error_message}</p>}
        {it.tally_errors.length > 0 && (
          <ul className="m-0 mt-1 flex list-none flex-col gap-0.5 p-0">
            {it.tally_errors.map((e) => (
              <li key={e} className="mono text-[12px] text-ink-3">
                {e}
              </li>
            ))}
          </ul>
        )}
      </div>
      <StatusLabel tone={itemTone(it.status)}>{it.status_label}</StatusLabel>
      <div className="flex flex-wrap gap-2 md:justify-end">
        {showRetry && (
          <Button size="sm" variant="secondary" loading={retrying} onClick={onRetry}>
            {t("tally.log.retry")}
          </Button>
        )}
        {inDoubt && (
          <Button size="sm" variant="ghost" onClick={onConfirm}>
            {t("tally.log.inTally")}
          </Button>
        )}
      </div>
    </li>
  );
}

/* ---------------------------------------------------------------- bridge keys */

function BridgeKeys() {
  const { t, tx } = useTallyT();
  const q = useTallyBridgeKeys(true);
  const create = useCreateBridgeKey();
  const rotate = useRotateBridgeKey();
  const revoke = useRevokeBridgeKey();
  const run = useRun();
  const [creating, setCreating] = useState(false);
  const [label, setLabel] = useState("");
  const [labelError, setLabelError] = useState<string | null>(null);
  const [replacing, setReplacing] = useState<BridgeKey | null>(null);
  const [revoking, setRevoking] = useState<BridgeKey | null>(null);
  // The secret lives only here, only while its dialog is open (never in the query cache or storage).
  const [secret, setSecret] = useState<string | null>(null);
  const closeSecret = () => {
    setSecret(null);
    create.reset();
    rotate.reset();
  };
  return (
    <Panel as="section" aria-labelledby="tally-keys-h" className="min-w-0 overflow-hidden">
      <PanelHead
        title={<span id="tally-keys-h">{t("tally.keys.title")}</span>}
        meta={t("tally.keys.meta")}
        actions={
          <Button size="sm" variant="secondary" icon={<IconPlus size={12} />} onClick={() => setCreating(true)}>
            {t("tally.keys.new")}
          </Button>
        }
      />
      {q.query.error ? (
        <ErrorPanel error={q.query.error} onRetry={() => q.query.refetch()} compact />
      ) : q.query.isPending ? (
        <div aria-busy="true" className="skeleton m-4 h-20 rounded-control" />
      ) : q.items.length === 0 ? (
        <p className="m-0 px-4 py-8 text-center text-[13px] text-ink-4">{t("tally.keys.empty")}</p>
      ) : (
        <ul className="m-0 list-none divide-y divide-hairline p-0">
          {q.items.map((k) => {
            const live = k.state === "active" || k.state === "expiring";
            return (
              <li key={k.id} data-testid="tally-key" className="grid min-w-0 gap-x-4 gap-y-1.5 px-4 py-3 md:grid-cols-[minmax(0,1fr)_110px_auto] md:items-center">
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  <div className="flex flex-wrap items-center gap-x-2 text-[13px]">
                    <span className="font-medium text-ink">{k.label}</span>
                    <span className="mono text-ink-3">{k.hint}</span>
                  </div>
                  <div className="text-[12px] text-ink-4">
                    {k.last_used_at ? t("tally.keys.lastUsed", { when: formatRelative(k.last_used_at) }) : t("tally.keys.neverUsed")}
                    {k.expires_at && live ? ` · ${t("tally.keys.expires", { when: formatRelative(k.expires_at) })}` : ""}
                  </div>
                </div>
                <StatusLabel tone={k.state === "active" ? "ok" : k.state === "expiring" ? "warn" : "neutral"}>{tx(`tally.keys.states.${k.state}`)}</StatusLabel>
                <div className="flex flex-wrap gap-2 md:justify-end">
                  {live && (
                    <>
                      <Button size="sm" variant="secondary" onClick={() => setReplacing(k)}>
                        {t("tally.keys.replace")}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setRevoking(k)}>
                        {t("tally.keys.revoke")}
                      </Button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {q.hasMore && (
        <div className="border-t border-line-soft p-3 text-center">
          <Button size="sm" variant="ghost" loading={q.isLoadingMore} onClick={() => q.loadMore()}>
            {t("tally.keys.more")}
          </Button>
        </div>
      )}

      <Dialog
        open={creating}
        onClose={() => {
          setCreating(false);
          setLabel("");
          setLabelError(null);
        }}
        title={t("tally.keys.createTitle")}
        size="sm"
        footer={
          <Button
            variant="primary"
            loading={create.isPending}
            onClick={async () => {
              setLabelError(null);
              try {
                const r = await create.mutateAsync(label.trim());
                setCreating(false);
                setLabel("");
                setSecret(r.token);
              } catch (err) {
                const e = err as { status?: number; message?: string };
                if (e.status === 422) setLabelError(e.message ?? null);
                else await run(() => Promise.reject(err));
              }
            }}
            disabled={!label.trim()}
          >
            {t("tally.keys.create")}
          </Button>
        }
      >
        <DialogBody>
          <TextInput label={t("tally.keys.label")} hint={t("tally.keys.labelHelp")} value={label} onChange={setLabel} maxLength={100} error={labelError ?? undefined} />
        </DialogBody>
      </Dialog>

      <ConfirmDialog
        open={!!replacing}
        onClose={() => setReplacing(null)}
        title={t("tally.keys.replaceTitle", { label: replacing?.label ?? "" })}
        confirmLabel={t("tally.keys.replaceConfirm")}
        onConfirm={async () => {
          const k = replacing;
          setReplacing(null);
          if (!k) return;
          const r = await run(() => rotate.mutateAsync({ id: k.id, overlapHours: 24 }));
          if (r) setSecret(r.token);
        }}
      >
        {t("tally.keys.replaceBody")}
      </ConfirmDialog>

      <ConfirmDialog
        open={!!revoking}
        tone="danger"
        onClose={() => setRevoking(null)}
        title={t("tally.keys.revokeTitle", { label: revoking?.label ?? "" })}
        confirmLabel={t("tally.keys.revokeConfirm")}
        onConfirm={async () => {
          const k = revoking;
          setRevoking(null);
          if (k) await run(() => revoke.mutateAsync(k.id), { success: t("tally.keys.revoked") });
        }}
      >
        {t("tally.keys.revokeBody")}
      </ConfirmDialog>

      <SecretDialog secret={secret} onClose={closeSecret} />
    </Panel>
  );
}

function SecretDialog({ secret, onClose }: { secret: string | null; onClose: () => void }) {
  const { t } = useTallyT();
  const [copied, setCopied] = useState(false);
  const close = () => {
    setCopied(false);
    onClose();
  };
  return (
    <Dialog
      open={!!secret}
      onClose={close}
      title={t("tally.keys.tokenTitle")}
      size="md"
      footer={
        <Button variant="primary" onClick={close}>
          {t("tally.keys.done")}
        </Button>
      }
    >
      {secret && (
        <DialogBody className="flex flex-col gap-3">
          <p className="m-0 text-[13px] text-ink-2">{t("tally.keys.tokenOnce")}</p>
          <code data-testid="tally-key-secret" className="mono block select-all rounded-control bg-subtle px-3 py-2 text-[13px] text-ink [overflow-wrap:anywhere]">
            {secret}
          </code>
          <div>
            <Button
              size="sm"
              variant="secondary"
              icon={<IconCopy size={12} />}
              onClick={async () => {
                try {
                  await navigator.clipboard?.writeText(secret);
                } catch {
                  /* the key is on screen to copy by hand */
                }
                setCopied(true);
              }}
            >
              {copied ? t("tally.keys.copied") : t("tally.keys.copy")}
            </Button>
          </div>
        </DialogBody>
      )}
    </Dialog>
  );
}

/* ---------------------------------------------------------------- setup */

function SetupSteps() {
  const { t } = useTallyT();
  return (
    <Panel as="section" aria-labelledby="tally-setup-h">
      <PanelHead title={<span id="tally-setup-h">{t("tally.setup.title")}</span>} meta={t("tally.setup.meta")} />
      <ol className="m-0 flex list-decimal flex-col gap-3 p-4 ps-9 text-[13px] text-ink-2">
        <li>{t("tally.setup.step1")}</li>
        <li>{t("tally.setup.step2")}</li>
        <li>{t("tally.setup.step3")}</li>
      </ol>
    </Panel>
  );
}
