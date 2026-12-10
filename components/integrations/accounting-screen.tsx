"use client";

// `/integrations/accounting/[provider]`: QuickBooks Online, Xero and Zoho Books. Connection (OAuth), the mapping of
// accounts, taxes, items and bank accounts, and the sync log with retries. Same layout family as the Tally screen.
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useBankAccounts } from "@/lib/api/bank-accounts/hooks";
import {
  ACCOUNT_KEYS,
  DEFAULT_KEY,
  ITEM_KEYS,
  activeLedgerOf,
  canRetry,
  connectionTone,
  isActiveLedger,
  isErrorCode,
  itemTone,
  mappingsUpdateBody,
  providerLabel,
  withMapped,
  type AccountingMappings,
  type AccountingMappingsUpdate,
  type AccountingOptions,
  type AccountingProvider,
  type AccountingStatus,
  type AccountingSyncItem,
  type AccountingSyncState,
  type MappingKind,
} from "@/lib/api/accounting";
import { useAccountingMappings, useAccountingOptions, useAccountingStatus, useAccountingSyncLog, useConnectAccounting, useDisconnectAccounting, useRetryAccountingItem, useSaveAccountingMappings } from "@/lib/api/accounting/hooks";
import { isApiError, isConflictError } from "@/lib/api/core/errors";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { ErrorPanel, NoAccess } from "@/components/patterns";
import { Button, Callout, Combobox, ConfirmDialog, Segmented, type Option } from "@/components/ui";
import { IconCash, IconChevronRight } from "@/components/ui/icons";
import { formatRelative } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { usePermissions } from "@/lib/permissions";
import { Panel, PanelHead, QueryGate, ReadOnlyNote, SettingsPage, StatusLabel, useHas, useRun, type Tx } from "@/components/settings/kit";

const STATUS_FILTERS = ["all", "waiting", "failed", "pending", "done"] as const;

function useAccT() {
  const t = useT("data");
  return { t, tx: t as unknown as Tx };
}

/**
 * Where the provider's sign-in page is: an absolute https address leaves the app; the demo's own return is a path
 * inside it. Anything else (other schemes, protocol-relative `//host`) is refused.
 */
export function safeTarget(url: string): { kind: "external" | "internal"; url: string } | null {
  if (url.startsWith("/") && !url.startsWith("//") && !url.startsWith("/\\")) return { kind: "internal", url };
  try {
    return new URL(url).protocol === "https:" ? { kind: "external", url } : null;
  } catch {
    return null;
  }
}

function goTo(url: string, router: { push: (href: string) => void }): boolean {
  const target = safeTarget(url);
  if (!target) return false;
  if (target.kind === "external") window.location.assign(target.url);
  else router.push(target.url);
  return true;
}

/* ---------------------------------------------------------------- the page */

export function AccountingScreen({ provider }: { provider: AccountingProvider }) {
  const { t } = useAccT();
  const { ready } = usePermissions();
  const has = useHas();
  const name = providerLabel(provider);
  useBreadcrumb(name);
  return (
    <SettingsPage screen="SET-13" title={name} description={t("accounting.intro", { provider: name })}>
      {!ready ? <div aria-busy="true" className="skeleton h-[120px] rounded-card" /> : has("finance:read") ? <AccountingBody provider={provider} /> : <NoAccess permission="finance:read" />}
    </SettingsPage>
  );
}

/** Mounted only with `finance:read`, so no accounting operation runs for anyone else. */
function AccountingBody({ provider }: { provider: AccountingProvider }) {
  const { t } = useAccT();
  const has = useHas();
  const canManage = has("integrations:manage");
  const status = useAccountingStatus(provider);
  const s = status.data;
  const live = !!s && isActiveLedger(s);
  return (
    <>
      {!canManage && <ReadOnlyNote>{t("accounting.readOnly")}</ReadOnlyNote>}
      <ReturnNotice provider={provider} />
      <QueryGate query={status} skeleton={<div className="skeleton h-[160px] rounded-card" />}>
        {() => <StatusPanel provider={provider} s={s!} canManage={canManage} />}
      </QueryGate>
      {live && <MappingPanel provider={provider} status={s!} canManage={canManage} />}
      {live && <SyncLog provider={provider} canRetry={canManage} />}
    </>
  );
}

/* ---------------------------------------------------------------- OAuth return */

const RETURN_ERRORS = ["oauth_state_invalid", "oauth_denied", "oauth_exchange_failed", "oauth_failed", "accounting_already_connected", "unknown_provider"];

/** `?connected=1` is a success toast; `?error=<code>` is a readable error. Both are read into state, then dropped from the address. */
function ReturnNotice({ provider }: { provider: AccountingProvider }) {
  const { t, tx } = useAccT();
  const params = useSearchParams();
  const router = useRouter();
  const toast = useRun();
  const name = providerLabel(provider);
  const connected = params.get("connected");
  const errorParam = params.get("error");
  // Read once into state: the address is cleaned right after, the message stays.
  const [error] = useState<string | null>(errorParam);
  const shown = useRef(false);
  useEffect(() => {
    if (shown.current || (!connected && !errorParam)) return;
    shown.current = true;
    if (connected) void toast(async () => undefined, { success: t("accounting.return.connected", { provider: name }) });
    router.replace(`/integrations/accounting/${provider}`);
  }, [connected, errorParam, name, provider, router, t, toast]);
  if (!error) return null;
  // Only the backend's codes get their own words; anything else is the generic text (never echoed).
  const known = RETURN_ERRORS.includes(error);
  return (
    <Callout tone="block" title={t("accounting.return.errorTitle", { provider: name })}>
      <span role="alert">{known ? tx(`accounting.return.errors.${error}`) : t("accounting.return.errors.other")}</span>
    </Callout>
  );
}

/* ---------------------------------------------------------------- status and connect */

function StatusPanel({ provider, s, canManage }: { provider: AccountingProvider; s: AccountingStatus; canManage: boolean }) {
  const { t, tx } = useAccT();
  const name = providerLabel(provider);
  const router = useRouter();
  const connect = useConnectAccounting();
  const disconnect = useDisconnectAccounting();
  const run = useRun();
  const errorText = useErrorText();
  const [confirming, setConfirming] = useState(false);
  const [blocked, setBlocked] = useState<{ current: string | null; text: string } | null>(null);
  const state = s.status === "disconnected" ? "not_connected" : s.status;
  const live = isActiveLedger(s);
  const start = async () => {
    setBlocked(null);
    try {
      const r = await connect.mutateAsync(provider);
      if (!goTo(r.redirect_url, router)) setBlocked({ current: null, text: t("accounting.return.errors.other") });
    } catch (err) {
      if (isApiError(err) && err.status === 409 && isErrorCode(err, "accounting_already_connected")) setBlocked({ current: activeLedgerOf(err), text: errorText(err) });
      else await run(() => Promise.reject(err));
    }
  };
  return (
    <Panel as="section" aria-labelledby="acc-status-h">
      <PanelHead
        title={<span id="acc-status-h">{t("accounting.status.title")}</span>}
        meta={s.last_success_at ? t("accounting.status.lastSuccess", { when: formatRelative(s.last_success_at) }) : t("accounting.status.neverSent")}
        actions={<StatusLabel tone={connectionTone(state)}>{tx(`accounting.state.${state}`)}</StatusLabel>}
      />
      <div className="flex flex-col gap-4 p-4">
        {state === "needs_reconnect" && (
          <Callout
            tone="block"
            title={t("accounting.reconnect.title", { provider: name })}
            action={
              canManage ? (
                <Button size="sm" variant="primary" loading={connect.isPending} onClick={start}>
                  {t("accounting.reconnect.action", { provider: name })}
                </Button>
              ) : undefined
            }
          >
            {t("accounting.reconnect.body", { provider: name })}
          </Callout>
        )}
        {blocked && (
          <Callout
            tone="warn"
            title={blocked.current ? t("accounting.blocked.title", { current: providerLabel(blocked.current) }) : undefined}
            action={
              blocked.current && blocked.current !== "tally" ? (
                <Link href={`/integrations/accounting/${blocked.current}`} className="inline-flex h-8 items-center gap-1 rounded-control bg-ink px-3 text-[13px] font-medium text-on-ink hover:bg-ink-2 touch:h-11">
                  {t("accounting.blocked.open", { current: providerLabel(blocked.current) })}
                </Link>
              ) : blocked.current === "tally" ? (
                <Link href="/integrations/tally" className="inline-flex h-8 items-center gap-1 rounded-control bg-ink px-3 text-[13px] font-medium text-on-ink hover:bg-ink-2 touch:h-11">
                  {t("accounting.blocked.open", { current: "Tally" })}
                </Link>
              ) : undefined
            }
          >
            <span role="alert">{blocked.text}</span>
          </Callout>
        )}
        <dl className="m-0 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <Fact label={t("accounting.status.organisation")} value={s.external_org_name ?? t("accounting.status.notConnected")} wide />
          <Fact label={t("accounting.status.connectedSince")} value={s.connected_at ? formatRelative(s.connected_at) : "-"} />
          <Fact label={t("accounting.status.queued")} value={String(s.counts.pending)} />
          <Fact label={t("accounting.status.waiting")} value={String(s.counts.waiting)} tone={s.counts.waiting ? "warn" : undefined} />
          <Fact label={t("accounting.status.failed")} value={String(s.counts.failed)} tone={s.counts.failed ? "block" : undefined} />
          <Fact label={t("accounting.status.doneToday")} value={String(s.counts.done_today)} />
        </dl>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            {!live && (
              <Button variant="primary" loading={connect.isPending} onClick={start}>
                {t("accounting.connect", { provider: name })}
              </Button>
            )}
            {live && (
              <Button variant="ghost" onClick={() => setConfirming(true)}>
                {t("accounting.disconnect")}
              </Button>
            )}
          </div>
        )}
      </div>
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        tone="danger"
        title={t("accounting.disconnectTitle", { provider: name })}
        confirmLabel={t("accounting.disconnect")}
        onConfirm={async () => {
          setConfirming(false);
          await run(() => disconnect.mutateAsync(provider), { success: t("accounting.disconnected", { provider: name }) });
        }}
      >
        {t("accounting.disconnectBody")}
      </ConfirmDialog>
    </Panel>
  );
}

function Fact({ label, value, tone, wide }: { label: string; value: string; tone?: "warn" | "block"; wide?: boolean }) {
  return (
    <div className={wide ? "col-span-2 flex min-w-0 flex-col gap-0.5 [overflow-wrap:anywhere] md:col-span-1" : "flex min-w-0 flex-col gap-0.5"}>
      <dt className="text-[12px] text-ink-4">{label}</dt>
      <dd className={tone === "block" ? "m-0 text-[15px] font-semibold text-block-ink" : tone === "warn" ? "m-0 text-[15px] font-semibold text-warn-ink" : "m-0 text-[15px] font-semibold text-ink"}>{value}</dd>
    </div>
  );
}

/* ---------------------------------------------------------------- mapping */

interface Row {
  kind: MappingKind;
  key: string;
  label: string;
}

function optionsFor(kind: MappingKind, o: AccountingOptions): Option[] {
  if (kind === "taxes") return o.tax_rates.map((x) => ({ value: x.external_id, label: x.name, hint: x.rate ? `${x.rate}%` : undefined }));
  if (kind === "items") return o.items.map((x) => ({ value: x.external_id, label: x.name, hint: x.code ?? undefined }));
  const banks = kind === "bank_accounts" ? o.accounts.filter((a) => /bank/i.test(a.type ?? "")) : [];
  const accounts = banks.length ? banks : o.accounts;
  return accounts.map((x) => ({ value: x.external_id, label: x.name, hint: x.code ?? undefined }));
}

/** The backend's `missing` entries are codes (`account:export_sales`, `tax:default`, `bank_account:default`, `item:sales`). */
function missingLabel(code: string, tx: Tx): string {
  const [kind, key] = code.split(":");
  if (kind === "account" && (ACCOUNT_KEYS as readonly string[]).includes(key)) return tx(`accounting.map.accountKeys.${key}`);
  if (kind === "tax" && key === DEFAULT_KEY) return tx("accounting.map.taxDefault");
  if (kind === "bank_account" && key === DEFAULT_KEY) return tx("accounting.map.bankDefault");
  if (kind === "item" && (ITEM_KEYS as readonly string[]).includes(key)) return tx(`accounting.map.itemKeys.${key}`);
  return code;
}

function MappingPanel({ provider, status, canManage }: { provider: AccountingProvider; status: AccountingStatus; canManage: boolean }) {
  const { t } = useAccT();
  const name = providerLabel(provider);
  const mappings = useAccountingMappings(provider);
  // The provider's lists need `integrations:manage` and a working sign-in (409 `provider_needs_reconnect`); a read-only member
  // still sees the saved mapping, and a failing list never replaces the form.
  const options = useAccountingOptions(provider, { enabled: canManage && status.status === "connected" });
  const waiting = status.counts.waiting;
  return (
    <Panel as="section" aria-labelledby="acc-map-h" className="min-w-0">
      <PanelHead title={<span id="acc-map-h">{t("accounting.map.title")}</span>} meta={t("accounting.map.meta", { provider: name })} />
      <div className="flex flex-col gap-4 p-4">
        {options.error && canManage && (
          <Callout tone="warn" action={<Button size="sm" variant="secondary" onClick={() => void options.refetch()}>{t("accounting.map.optionsRetry")}</Button>}>
            {t("accounting.map.optionsFailed", { provider: name })}
          </Callout>
        )}
        <QueryGate query={mappings} fields={8}>
          {() => <MappingForm key={mappings.data!.version} provider={provider} m={mappings.data!} options={options.data} waiting={waiting} canManage={canManage} onReload={() => void mappings.refetch()} />}
        </QueryGate>
      </div>
    </Panel>
  );
}

function MappingForm({ provider, m, options, waiting, canManage, onReload }: { provider: AccountingProvider; m: AccountingMappings; options: AccountingOptions | undefined; waiting: number; canManage: boolean; onReload: () => void }) {
  const { t, tx } = useAccT();
  const name = providerLabel(provider);
  const save = useSaveAccountingMappings();
  const run = useRun();
  const errorText = useErrorText();
  const banks = useBankAccounts({}, { enabled: true });
  const original = useMemo(() => mappingsUpdateBody(m), [m]);
  const [v, setV] = useState<AccountingMappingsUpdate>(original);
  const [conflict, setConflict] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const dirty = JSON.stringify(v) !== JSON.stringify(original);
  const ro = !canManage;

  const rows = useMemo<Row[]>(() => {
    const known = new Set<string>();
    const out: Row[] = [];
    const add = (kind: MappingKind, key: string, label: string) => {
      known.add(`${kind}:${key}`);
      out.push({ kind, key, label });
    };
    for (const k of ACCOUNT_KEYS) add("accounts", k, tx(`accounting.map.accountKeys.${k}`));
    add("taxes", DEFAULT_KEY, t("accounting.map.taxDefault"));
    for (const k of ITEM_KEYS) add("items", k, tx(`accounting.map.itemKeys.${k}`));
    add("bank_accounts", DEFAULT_KEY, t("accounting.map.bankDefault"));
    for (const b of banks.data ?? []) add("bank_accounts", b.id, `${b.bank_name} · ${b.label} (${b.currency})`);
    // Keys already in the mapping that this screen has no row for go back unchanged (PUT replaces the whole mapping); show them too.
    for (const kind of ["taxes", "items", "bank_accounts"] as const) for (const key of Object.keys(m[kind])) if (!known.has(`${kind}:${key}`)) add(kind, key, key);
    return out;
  }, [banks.data, m, t, tx]);

  const sections: { kind: MappingKind; title: string }[] = [
    { kind: "accounts", title: t("accounting.map.groups.accounts") },
    { kind: "taxes", title: t("accounting.map.groups.taxes") },
    { kind: "items", title: t("accounting.map.groups.items") },
    { kind: "bank_accounts", title: t("accounting.map.groups.bank_accounts") },
  ];
  const loadedOptions = options ?? { accounts: [], tax_rates: [], items: [] };

  return (
    <form
      noValidate
      aria-label={t("accounting.map.title")}
      className="flex min-w-0 flex-col gap-6"
      onSubmit={async (e) => {
        e.preventDefault();
        if (ro || !dirty) return;
        setFormError(null);
        setConflict(false);
        try {
          await save.mutateAsync({ provider, body: v, version: m.version });
          await run(async () => undefined, { success: t("accounting.map.saved") });
        } catch (err) {
          if (isConflictError(err)) setConflict(true);
          else setFormError(errorText(err));
        }
      }}
    >
      {m.missing.length > 0 && (
        <Callout tone="warn" title={t("accounting.map.missingTitle")}>
          <ul className="m-0 flex list-disc flex-col gap-1 ps-5">
            {m.missing.map((x) => (
              <li key={x}>{missingLabel(x, tx)}</li>
            ))}
          </ul>
        </Callout>
      )}
      {sections.map((sec) => {
        const list = rows.filter((r) => r.kind === sec.kind);
        const opts = optionsFor(sec.kind, loadedOptions);
        return (
          <fieldset key={sec.kind} className="m-0 grid min-w-0 gap-3 border-0 p-0 md:grid-cols-2">
            <legend className="mb-2 p-0 text-[13px] font-semibold text-ink">{sec.title}</legend>
            {list.map((r) => {
              const ref = v[r.kind]?.[r.key];
              // The saved choice shows even when the books no longer list it.
              const own = ref && !opts.some((o) => o.value === ref.external_id) ? [{ value: ref.external_id, label: ref.external_name ?? ref.external_id }] : [];
              return (
                <Combobox
                  key={`${r.kind}:${r.key}`}
                  label={r.label}
                  value={ref?.external_id ?? ""}
                  options={[...own, ...opts]}
                  placeholder={t("accounting.map.choose", { provider: name })}
                  emptyText={t("accounting.map.noOptions", { provider: name })}
                  disabled={ro}
                  clearable
                  onChange={(id, opt) => setV((s) => withMapped(s, r.kind, r.key, id ? { external_id: id, external_name: opt?.label ?? ref?.external_name ?? null } : null))}
                />
              );
            })}
          </fieldset>
        );
      })}
      {waiting > 0 && <p className="m-0 text-[12.5px] text-ink-3">{t("accounting.map.waitingNote", { count: waiting })}</p>}
      {conflict && (
        <Callout
          tone="block"
          action={
            <Button size="sm" variant="secondary" onClick={onReload}>
              {t("accounting.map.reload")}
            </Button>
          }
        >
          <span role="alert">{t("accounting.map.conflict")}</span>
        </Callout>
      )}
      {formError && (
        <Callout tone="block">
          <span role="alert">{formError}</span>
        </Callout>
      )}
      {!ro && (
        <div>
          <Button type="submit" variant="primary" loading={save.isPending} disabled={!dirty}>
            {waiting > 0 ? t("accounting.map.saveWaiting", { count: waiting }) : t("accounting.map.save")}
          </Button>
        </div>
      )}
    </form>
  );
}

/* ---------------------------------------------------------------- sync log */

function SyncLog({ provider, canRetry: allowed }: { provider: AccountingProvider; canRetry: boolean }) {
  const { t, tx } = useAccT();
  const [filter, setFilter] = useState<(typeof STATUS_FILTERS)[number]>("all");
  const q = useAccountingSyncLog(provider, filter === "all" ? null : (filter as AccountingSyncState));
  const retry = useRetryAccountingItem();
  const run = useRun();
  const errorText = useErrorText();
  const [failure, setFailure] = useState<string | null>(null);
  return (
    <Panel as="section" aria-labelledby="acc-log-h" className="min-w-0 overflow-hidden">
      <PanelHead
        title={<span id="acc-log-h">{t("accounting.log.title")}</span>}
        meta={t("accounting.log.meta")}
        actions={<Segmented size="sm" label={t("accounting.log.filter")} value={filter} onChange={setFilter} items={STATUS_FILTERS.map((k) => ({ key: k, label: tx(`accounting.log.filters.${k}`) }))} className="max-w-full overflow-x-auto" />}
      />
      {failure && (
        <div className="px-4 pt-3">
          <Callout tone="block">
            <span role="alert">{failure}</span>
          </Callout>
        </div>
      )}
      {q.query.error ? (
        <ErrorPanel error={q.query.error} onRetry={() => q.query.refetch()} compact />
      ) : q.query.isPending ? (
        <div aria-busy="true" className="skeleton m-4 h-32 rounded-control" />
      ) : q.items.length === 0 ? (
        <p className="m-0 px-4 py-8 text-center text-[13px] text-ink-4">{filter !== "all" ? t("accounting.log.emptyFiltered") : t("accounting.log.empty")}</p>
      ) : (
        <ul className="m-0 list-none divide-y divide-hairline p-0">
          {q.items.map((it) => (
            <LogRow
              key={it.id}
              it={it}
              canRetry={allowed}
              retrying={retry.isPending && retry.variables?.id === it.id}
              onRetry={async () => {
                setFailure(null);
                try {
                  await retry.mutateAsync({ provider, id: it.id });
                  await run(async () => undefined, { success: t("accounting.log.retried", { ref: it.record_ref ?? tx(`accounting.log.recordTypes.${it.record_type}`) }) });
                } catch (err) {
                  setFailure(isErrorCode(err, "item_not_retryable") ? t("accounting.log.notRetryable") : errorText(err));
                }
              }}
            />
          ))}
        </ul>
      )}
      {q.hasMore && (
        <div className="border-t border-line-soft p-3 text-center">
          <Button size="sm" variant="ghost" loading={q.isLoadingMore} onClick={() => q.loadMore()}>
            {t("accounting.log.more")}
          </Button>
        </div>
      )}
    </Panel>
  );
}

function LogRow({ it, canRetry: allowed, retrying, onRetry }: { it: AccountingSyncItem; canRetry: boolean; retrying: boolean; onRetry: () => void }) {
  const { t, tx } = useAccT();
  const retryable = canRetry(it);
  return (
    <li data-testid="accounting-log-row" className="grid min-w-0 gap-x-4 gap-y-1.5 px-4 py-3 md:grid-cols-[minmax(0,1fr)_120px_auto] md:items-start">
      <div className="min-w-0 [overflow-wrap:anywhere]">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px]">
          <span className="font-medium text-ink">{tx(`accounting.log.recordTypes.${it.record_type}`)}</span>
          {it.record_ref && <span className="mono text-ink-3">{it.record_ref}</span>}
          <span className="text-ink-4">{tx(`accounting.log.actions.${it.action}`)}</span>
        </div>
        <div className="text-[12px] text-ink-4">
          {formatRelative(it.updated_at)}
          {it.attempts > 1 ? ` · ${t("accounting.log.attempts", { count: it.attempts })}` : ""}
          {it.external_id ? ` · ${it.external_id}` : ""}
        </div>
        {it.error_message && <p className={it.status === "failed" ? "m-0 mt-1 text-[12.5px] text-block-ink" : "m-0 mt-1 text-[12.5px] text-ink-2"}>{it.error_message}</p>}
      </div>
      <StatusLabel tone={itemTone(it.status)}>{tx(`accounting.log.statuses.${it.status}`)}</StatusLabel>
      <div className="flex flex-wrap gap-2 md:justify-end">
        {allowed && (
          <Button size="sm" variant="secondary" loading={retrying} disabled={!retryable} onClick={onRetry} aria-label={`${t("accounting.log.retry")} ${it.record_ref ?? ""}`.trim()}>
            {t("accounting.log.retry")}
          </Button>
        )}
      </div>
    </li>
  );
}

/* ---------------------------------------------------------------- SET-13 card */

/** One accounting card on the Integrations screen: live status from `get_accounting_status` (only with `finance:read`), linking to the page. */
export function AccountingCard({ entry, hasRead }: { entry: { key: string; label: string; href?: string }; hasRead: boolean }) {
  const { t, tx } = useAccT();
  const provider = entry.key as AccountingProvider;
  const q = useAccountingStatus(provider, { enabled: hasRead });
  const s = q.data;
  const state = !s || s.status === "disconnected" ? "not_connected" : s.status;
  const href = entry.href ?? `/integrations/accounting/${provider}`;
  return (
    <Panel as="article" className="flex h-full flex-col gap-3 p-4">
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-control bg-subtle text-ink-3">
          <IconCash size={16} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="m-0 text-[14px] font-semibold text-ink">{entry.label}</h3>
            {hasRead && !q.isPending && !q.error && <StatusLabel tone={connectionTone(state)}>{tx(`accounting.state.${state}`)}</StatusLabel>}
          </div>
          {hasRead && q.isPending ? (
            <div aria-busy="true" className="skeleton mt-1 h-4 w-40 rounded" />
          ) : s && isActiveLedger(s) ? (
            <p className="m-0 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] leading-[18px] text-ink-4">
              {s.external_org_name && <span>{s.external_org_name}</span>}
              <span>{t("accounting.card.doneToday", { count: s.counts.done_today })}</span>
              {s.counts.waiting > 0 && <span className="text-warn-ink">{t("accounting.card.waiting", { count: s.counts.waiting })}</span>}
              {s.counts.failed > 0 && <span className="text-block-ink">{t("accounting.card.failed", { count: s.counts.failed })}</span>}
            </p>
          ) : (
            <p className="m-0 mt-0.5 text-[12.5px] leading-[18px] text-ink-4">{t("accounting.card.about", { provider: entry.label })}</p>
          )}
        </div>
      </div>
      {state === "needs_reconnect" && <p className="m-0 text-[12.5px] text-block-ink">{t("accounting.reconnect.title", { provider: entry.label })}</p>}
      <div className="mt-auto flex">
        <Link href={href} className="inline-flex h-8 items-center gap-1 rounded-control bg-ink px-3 text-[13px] font-medium text-on-ink hover:bg-ink-2 touch:h-11">
          {state === "not_connected" ? t("accounting.card.setUp", { provider: entry.label }) : t("accounting.card.open")}
          <IconChevronRight size={13} className="rtl:-scale-x-100" />
        </Link>
      </div>
    </Panel>
  );
}
