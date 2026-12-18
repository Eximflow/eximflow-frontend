"use client";

// SET-13 Integrations: email, WhatsApp, Tally and what's coming; connect, finish, sync, reconnect, disconnect.
import Link from "next/link";
import { useState } from "react";
import { CATALOGUE, minutesSince, providerState, stateTone, type CatalogueCategory, type CatalogueEntry, type Provider, type ProviderStatus } from "@/lib/api/integrations";
import { useConnectIntegration, useDisconnectIntegration, useIntegrations, useSyncIntegration } from "@/lib/api/integrations/hooks";
import { connectionTone } from "@/lib/api/tally";
import { useTallyStatus } from "@/lib/api/tally/hooks";
import { useT } from "@/lib/i18n";
import { AccountingCard } from "./accounting-screen";
import { ErrorPanel } from "@/components/patterns";
import { Button, ConfirmDialog, Pill } from "@/components/ui";
import { IconChevronRight, IconMail, IconChat, IconCash, IconRefresh, IconPlug, IconFile, IconShip } from "@/components/ui/icons";
import { formatRelative } from "@/lib/format";
import { cn } from "@/lib/cn";
// #151 cloud drives
import { DriveTiles } from "@/components/drives/drive-tiles";
// #151 end
import { Eyebrow, Panel, ReadOnlyNote, SettingsPage, useHas, useRun, useSettingsT, StatusLabel, type Tx } from "@/components/settings/kit";

const ICONS: Record<CatalogueCategory, typeof IconMail> = { email: IconMail, messaging: IconChat, accounting: IconCash, carriers: IconShip, storage: IconFile };
const ORDER: CatalogueCategory[] = ["email", "messaging", "accounting", "storage", "carriers"];

export function IntegrationsScreen() {
  const { t, tx } = useSettingsT();
  const has = useHas();
  const canManage = has("integrations:manage");
  const q = useIntegrations();
  const providers = q.data?.providers ?? [];
  const connected = providers.filter((p) => providerState(p) === "connected").length;
  return (
    <SettingsPage screen="SET-13" title={t("sections.integrations.label")} description={t("integrations.intro", { count: connected })}>
      {!canManage && <ReadOnlyNote>{t("integrations.readOnly")}</ReadOnlyNote>}
      <TallyHero />
      {q.error ? (
        <ErrorPanel error={q.error} onRetry={() => q.refetch()} />
      ) : (
        ORDER.map((cat) => {
          const entries = CATALOGUE.filter((c) => c.category === cat && c.key !== "tally" && c.key !== "google_drive"); // #151 drives have their own tiles
          if (!entries.length && cat !== "storage") return null; // #151
          return (
            <section key={cat} aria-labelledby={`cat-${cat}`} className="flex flex-col gap-2.5">
              <h2 id={`cat-${cat}`} className="eyebrow m-0 text-ink-4">
                {tx(`integrations.categories.${cat}`)}
              </h2>
              <ul className="m-0 grid list-none gap-3 p-0 md:grid-cols-2 ultra:grid-cols-3">
                {entries.filter((e) => e.key !== "whatsapp").map((e) => (
                  <li key={e.key}>
                    {e.via === "accounting" ? (
                      <AccountingCard entry={e} hasRead={has("finance:read")} />
                    ) : q.isPending && e.via === "integrations" ? (
                      <div className="skeleton h-[148px] rounded-card" />
                    ) : (
                      <ProviderCard entry={e} status={providers.find((p) => p.provider === e.key)} canManage={canManage} />
                    )}
                  </li>
                ))}
                {cat === "storage" && <DriveTiles canManage={canManage} />}{/* #151 */}
              </ul>
            </section>
          );
        })
      )}
      <p className="m-0 text-[12.5px] leading-[19px] text-ink-4">{t("integrations.footer")}</p>
    </SettingsPage>
  );
}

/** The Tally tile: name and settings link for everyone; status only with `finance:read` (no Tally call otherwise). */
function TallyHero() {
  const { t } = useSettingsT();
  const has = useHas();
  return (
    <Panel as="section" aria-labelledby="tally-h" className="flex flex-wrap items-center gap-4 p-4">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-card bg-subtle text-ink-2">
        <IconCash size={18} />
      </span>
      <div className="min-w-0 flex-1">
        <h2 id="tally-h" className="m-0 text-[15px] font-semibold text-ink">
          Tally
        </h2>
        {has("finance:read") && <TallyTileStatus />}
      </div>
      <Link href="/integrations/tally" className="inline-flex h-8 items-center gap-1 rounded-control bg-ink px-3 text-[13px] font-medium text-on-ink hover:bg-ink-2 touch:h-11">
        {t("integrations.tally.open")}
        <IconChevronRight size={13} className="rtl:-scale-x-100" />
      </Link>
    </Panel>
  );
}

function TallyTileStatus() {
  const { t } = useSettingsT();
  const td = useT("data") as unknown as Tx;
  const q = useTallyStatus();
  const s = q.data;
  if (q.isPending) return <div aria-busy="true" className="skeleton mt-1 h-4 w-48 rounded" />;
  if (!s) return null;
  const { failed, needs_attention: attention } = s.counts;
  return (
    <p className="m-0 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] text-ink-4">
      <StatusLabel tone={connectionTone(s.connection)}>{td(`tally.connection.${s.connection}`)}</StatusLabel>
      <span>{s.company ? t("integrations.tally.company", { company: s.company }) : t("integrations.tally.noCompany")}</span>
      {failed > 0 && <span className="text-block-ink">{t("integrations.tally.failed", { count: failed })}</span>}
      {attention > 0 && <span className="text-warn-ink">{td("tally.tile.attention", { count: attention })}</span>}
    </p>
  );
}

export function ProviderCard({ entry, status, canManage }: { entry: CatalogueEntry; status?: ProviderStatus; canManage: boolean }) {
  const { t, tx } = useSettingsT();
  const connect = useConnectIntegration();
  const finish = useSyncIntegration();
  const disconnect = useDisconnectIntegration();
  const run = useRun();
  const [confirming, setConfirming] = useState(false);
  const Icon = ICONS[entry.category] ?? IconPlug;
  const planned = entry.via === "planned" || !status;
  const state = planned ? null : providerState(status!);
  const live = status?.connections.filter((c) => c.status !== "disconnected") ?? [];
  const provider = entry.key as Provider;
  const start = async () => {
    const r = await run(() => connect.mutateAsync(provider));
    if (r?.redirect_url && /^https?:/.test(r.redirect_url)) window.open(r.redirect_url, "_blank", "noopener");
  };
  return (
    <Panel as="article" className={cn("flex h-full flex-col gap-3 p-4", planned && "bg-subtle/60 shadow-none")}>
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-control bg-subtle text-ink-3">
          <Icon size={16} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="m-0 text-[14px] font-semibold text-ink">{entry.label}</h3>
            {planned ? <Pill>{t("common.comingSoon")}</Pill> : <StatusLabel tone={stateTone(state!)}>{tx(`integrations.states.${state}`)}</StatusLabel>}
          </div>
          <p className="m-0 mt-0.5 text-[12.5px] leading-[18px] text-ink-4">{status?.description ?? tx(`integrations.planned.${entry.key}`)}</p>
        </div>
      </div>
      {live.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {live.map((c) => {
            const mins = minutesSince(c.last_sync_at ?? c.last_event_at);
            return (
              <li key={c.id} className="rounded-control bg-subtle px-3 py-2 text-[12.5px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium text-ink-2">{c.account_address ?? t("integrations.pendingAccount")}</span>
                  {mins !== null && <span className={cn("shrink-0", mins > 60 ? "text-warn-ink" : "text-ink-4")}>{t("integrations.synced", { when: formatRelative(c.last_sync_at ?? c.last_event_at ?? "") })}</span>}
                </div>
                {c.last_error && <div className="mt-0.5 text-block-ink">{c.last_error}</div>}
              </li>
            );
          })}
        </ul>
      )}
      {!planned && canManage && (
        <div className="mt-auto flex flex-wrap gap-2">
          {state === "not_connected" && (
            <Button size="sm" variant="primary" loading={connect.isPending} onClick={start} disabled={!status?.available}>
              {t("integrations.connect", { name: entry.label })}
            </Button>
          )}
          {state === "connecting" && (
            <Button size="sm" variant="primary" loading={finish.isPending} onClick={() => run(() => finish.mutateAsync(provider), { success: t("integrations.connected", { name: entry.label }) })}>
              {t("integrations.finish")}
            </Button>
          )}
          {state === "needs_attention" && (
            <Button size="sm" variant="primary" loading={connect.isPending} onClick={start}>
              {t("integrations.reconnect")}
            </Button>
          )}
          {(state === "connected" || state === "needs_attention") && (
            <Button size="sm" variant="secondary" icon={<IconRefresh size={13} />} loading={finish.isPending} onClick={() => run(() => finish.mutateAsync(provider), { success: t("integrations.syncStarted") })}>
              {t("integrations.sync")}
            </Button>
          )}
          {state !== "not_connected" && (
            <Button size="sm" variant="ghost" onClick={() => setConfirming(true)}>
              {t("integrations.disconnect")}
            </Button>
          )}
        </div>
      )}
      {state === "unavailable" && <Eyebrow className="mt-auto">{t("integrations.notAvailable")}</Eyebrow>}
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        tone="danger"
        title={t("integrations.disconnectTitle", { name: entry.label })}
        confirmLabel={t("integrations.disconnect")}
        onConfirm={async () => {
          setConfirming(false);
          await run(() => disconnect.mutateAsync(provider), { success: t("integrations.disconnected", { name: entry.label }) });
        }}
      >
        {t("integrations.disconnectBody")}
      </ConfirmDialog>
    </Panel>
  );
}
