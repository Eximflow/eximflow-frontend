// AIA-03 Regulatory watch
"use client";

import { useMemo } from "react";
import { cn } from "@/lib/cn";
import { formatDate, formatRelative } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { supportsServiceRead } from "@/lib/api/core/service-availability";
import { useAiEnabled } from "@/lib/api/me";
import { daysUntilEffective, diffValue, effectiveState, groupByPack, statusTone, usePackProposals, useRegSources, type PackChangeProposal, type ProposalStatus } from "@/lib/api/regulatory-watch";
import { EmptyState, Flag, Segmented } from "@/components/ui";
import { IconChevronRight, IconExternal } from "@/components/ui/icons";
import { ErrorPanel, StatusText } from "@/components/patterns";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { AiOffPanel, CardsSkeleton, ScrollRail, useParam } from "../shared";
import { ProposalDrawer } from "./proposal-drawer";
import { DiffInline } from "./value";

const STATUSES: ProposalStatus[] = ["proposed", "approved", "applied", "rejected", "superseded"];

function ProposalRow({ p, onOpen, i }: { p: PackChangeProposal; onOpen: () => void; i: number }) {
  const t = useT("purser");
  const diff = diffValue(p);
  const state = effectiveState(p);
  const days = daysUntilEffective(p);
  const unverified = p.citations.some((c) => !c.quote_verified);
  return (
    <li style={{ ["--i" as string]: i }} className="stagger">
      <button
        type="button"
        onClick={onOpen}
        className="group/row grid w-full grid-cols-1 items-center gap-x-5 gap-y-2 px-4 py-3.5 text-start transition-colors hover:bg-hover/50 focus-visible:bg-hover/60 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1.2fr)_minmax(0,0.8fr)_auto_16px] md:px-5"
      >
        <span className="min-w-0">
          <span className="block truncate text-[13.5px] font-medium text-ink">{p.target_label}</span>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12px] text-ink-4">
            <span>{t(`regwatch.kind.${p.kind}`)}</span>
            <span aria-hidden="true">·</span>
            <span>{t("regwatch.detected", { date: formatRelative(p.detected_at) })}</span>
            {unverified && p.status === "proposed" && <span className="text-warn-ink">· {t("regwatch.quoteUnverified")}</span>}
            {!p.second_opinion.agrees && p.status === "proposed" && <span className="text-warn-ink">· {t("regwatch.disagrees")}</span>}
          </span>
        </span>
        <DiffInline p={p} diff={diff} className="min-w-0" />
        <span className="text-[12.5px] text-ink-3">
          {formatDate(p.effective_from, { day: "numeric", month: "short", year: "numeric" })}
          {/* A rejected or replaced reading never reached the pack: its date isn't a countdown any more. */}
          {p.status !== "rejected" && p.status !== "superseded" && (
            <span className={cn("block text-[12px]", state === "future" && days <= 14 ? "text-warn-ink" : "text-ink-4")}>{state === "future" ? t("regwatch.effectiveIn", { days }) : t(`regwatch.effective.${state}`)}</span>
          )}
        </span>
        <span className="flex items-center gap-3 md:justify-end">
          <StatusText tone={statusTone(p.status)}>{t(`regwatch.status.${p.status}`)}</StatusText>
          {p.impact.open_count > 0 && <span className="text-[12px] text-ink-4 md:hidden">{t("regwatch.impact", { count: p.impact.open_count })}</span>}
        </span>
        <IconChevronRight size={14} className="hidden text-ink-5 transition-transform group-hover/row:translate-x-0.5 md:block rtl:-scale-x-100" />
      </button>
    </li>
  );
}

function SourcesView({ enabled }: { enabled: boolean }) {
  const t = useT("purser");
  const [pack] = useParam("pack");
  const q = useRegSources(pack, enabled);
  if (!enabled && !q.data?.length) return null;
  if (q.isLoading) return <CardsSkeleton rows={6} />;
  if (enabled && q.error) return <ErrorPanel error={q.error} onRetry={() => void q.refetch()} />;
  const rows = q.data ?? [];
  const tone = (s: string) => (s === "ok" ? "ok" : s === "failing" ? "block" : "warn") as "ok" | "block" | "warn";
  return (
    <div className="overflow-hidden rounded-panel border border-hairline bg-panel shadow-raise">
      <table className="w-full border-collapse text-[13px] max-md:hidden">
        <thead>
          <tr className="border-b border-line-soft text-start text-[12px] text-ink-4">
            {["source", "kind", "schedule", "checked", "changed", "state"].map((k) => (
              <th key={k} scope="col" className="px-4 py-2.5 text-start font-medium">
                {t(`regwatch.sourceCol.${k as "source"}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.id} className="border-b border-line-soft last:border-0">
              <td className="px-4 py-3">
                <span className="flex items-center gap-2">
                  <Flag country={s.pack} size={14} />
                  <span className="font-medium text-ink">{s.regulator}</span>
                  <a href={s.url} target="_blank" rel="noreferrer noopener" aria-label={t("regwatch.openSourceOf", { name: s.regulator })} className="text-ink-4 hover:text-ink">
                    <IconExternal size={12} />
                  </a>
                </span>
              </td>
              <td className="mono px-4 py-3 text-[12px] uppercase text-ink-3">{s.kind}</td>
              <td className="px-4 py-3 text-ink-3">{s.schedule}</td>
              <td className="px-4 py-3 text-ink-3">{s.last_checked_at ? formatRelative(s.last_checked_at) : t("regwatch.never")}</td>
              <td className="px-4 py-3 text-ink-3">{s.last_change_at ? formatRelative(s.last_change_at) : t("regwatch.never")}</td>
              <td className="px-4 py-3">
                <StatusText tone={tone(s.status)}>{t(`regwatch.sourceStatus.${s.status}`)}</StatusText>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="m-0 flex list-none flex-col divide-y divide-line-soft p-0 md:hidden">
        {rows.map((s) => (
          <li key={s.id} className="flex flex-col gap-1 px-4 py-3">
            <span className="flex items-center gap-2 text-[13.5px] font-medium">
              <Flag country={s.pack} size={14} />
              {s.regulator}
            </span>
            <span className="text-[12px] text-ink-4">
              {s.schedule} · {t("regwatch.checked", { date: s.last_checked_at ? formatRelative(s.last_checked_at) : t("regwatch.never") })}
            </span>
            <StatusText tone={tone(s.status)}>{t(`regwatch.sourceStatus.${s.status}`)}</StatusText>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function RegulatoryWatchScreen() {
  const t = useT("purser");
  const settings = useT("settings");
  const ai = useAiEnabled();
  // Keep mock and paused views intact. Tenant routes differ from platform operations.
  if (ai.enabled && !ai.loading && (!supportsServiceRead("/regulatory-watch/proposals") || !supportsServiceRead("/regulatory-watch/sources"))) {
    return (
      <div data-screen="AIA-03" className="flex flex-1 flex-col">
        <PageHeader title={t("regwatch.title")} meta={t("regwatch.subtitle")} />
        <PageBody width="narrow">
          <p role="status">{settings("integrations.notAvailable")}</p>
        </PageBody>
      </div>
    );
  }
  return <WatchContent ai={ai} />;
}

function WatchContent({ ai }: { ai: ReturnType<typeof useAiEnabled> }) {
  const t = useT("purser");
  const [view, setView] = useParam("view");
  const [statusParam, setStatus] = useParam("status");
  const [pack, setPack] = useParam("pack");
  const [openId, setOpenId] = useParam("id");
  const status = (STATUSES as string[]).includes(statusParam ?? "") ? (statusParam as ProposalStatus) : "proposed";
  // These tenant endpoints are absent when watch is paused. Preserve any cached rows.
  const enabled = !ai.loading && ai.enabled;
  const list = usePackProposals({ status, pack }, enabled);
  const all = usePackProposals({}, enabled);
  const counts = list.counts;
  const packs = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of all.items) m.set(p.pack, p.pack_name);
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [all.items]);
  const groups = useMemo(() => groupByPack(list.items), [list.items]);
  const sources = view === "sources";

  return (
    <div data-screen="AIA-03" className="flex flex-1 flex-col">
      <PageHeader
        title={t("regwatch.title")}
        meta={t("regwatch.subtitle")}
        actions={
          <Segmented
            label={t("regwatch.views")}
            value={sources ? "sources" : "proposals"}
            onChange={(k) => setView(k === "sources" ? "sources" : null)}
            items={[
              { key: "proposals", label: t("regwatch.proposals") },
              { key: "sources", label: t("regwatch.watchedSources") },
            ]}
          />
        }
      />
      <PageBody>
        {!ai.loading && !ai.enabled && (
          <AiOffPanel title={t("regwatch.aiOffTitle")} body={t("regwatch.aiOff")} className="py-8" />
        )}
        <p className="m-0 -mt-1 text-[13px] text-ink-4 md:hidden">{t("regwatch.subtitle")}</p>
        <div className="flex flex-wrap items-center gap-3">
          {!sources && (
            <ScrollRail active={status} className="-mx-4 max-w-[calc(100%+32px)] px-4 md:mx-0 md:max-w-full md:px-0">
              <Segmented
                label={t("regwatch.statusFilter")}
                value={status}
                onChange={(s) => setStatus(s === "proposed" ? null : s)}
                className="w-max max-w-none! flex-nowrap!"
                items={STATUSES.map((s) => ({ key: s, label: t(`regwatch.statusTab.${s}`), count: counts?.[s] }))}
              />
            </ScrollRail>
          )}
          <ScrollRail active={pack} className="-mx-4 max-w-[calc(100%+32px)] px-4 md:mx-0 md:max-w-full md:px-0">
          <div role="group" aria-label={t("regwatch.packFilter")} className="flex w-max items-center gap-1.5">
            <button
              type="button"
              aria-pressed={!pack}
              onClick={() => setPack(null)}
              className={cn("h-8 shrink-0 rounded-full border px-3 text-[12.5px] transition-colors max-md:h-11 pointer-coarse:h-11", !pack ? "border-ink bg-ink text-on-ink" : "border-line text-ink-3 hover:border-ink-6 hover:text-ink")}
            >
              {t("regwatch.allPacks")}
            </button>
            {packs.map(([code, name]) => (
              <button
                key={code}
                type="button"
                aria-pressed={pack === code}
                title={name}
                onClick={() => setPack(pack === code ? null : code)}
                className={cn(
                  "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[12.5px] transition-colors max-md:h-11 pointer-coarse:h-11",
                  pack === code ? "border-ink bg-ink text-on-ink" : "border-line text-ink-3 hover:border-ink-6 hover:text-ink",
                )}
              >
                <Flag country={code} size={14} />
                {code}
              </button>
            ))}
          </div>
          </ScrollRail>
        </div>

        {sources ? (
          <SourcesView enabled={enabled} />
        ) : !enabled && !groups.length ? null : list.query.isLoading ? (
          <CardsSkeleton />
        ) : enabled && list.query.error ? (
          <ErrorPanel error={list.query.error} onRetry={() => void list.query.refetch()} />
        ) : groups.length === 0 ? (
          <EmptyState drawing="check" title={status === "proposed" ? t("regwatch.emptyTitle") : t("regwatch.emptyStatus", { status: t(`regwatch.statusTab.${status}`) })} className="rounded-panel border border-dashed border-line">
            {t("regwatch.empty")}
          </EmptyState>
        ) : (
          <div className="flex flex-col gap-4">
            {groups.map((g) => (
              <section key={g.pack} aria-labelledby={`pack-${g.pack}`} className="overflow-hidden rounded-panel border border-hairline bg-panel shadow-raise">
                <header className="flex items-center gap-2.5 border-b border-line-soft bg-subtle/60 px-4 py-2.5 md:px-5">
                  <Flag country={g.pack} size={18} />
                  <h2 id={`pack-${g.pack}`} className="m-0 text-[13.5px] font-semibold text-ink">
                    {g.packName}
                  </h2>
                  <span className="text-[12px] tabular-nums text-ink-4">{g.items.length}</span>
                </header>
                <ul className="m-0 flex list-none flex-col divide-y divide-line-soft p-0">
                  {g.items.map((p, i) => (
                    <ProposalRow key={p.id} p={p} i={i} onOpen={() => setOpenId(p.id, { push: true })} />
                  ))}
                </ul>
              </section>
            ))}
            {enabled && list.hasMore && (
              <button type="button" onClick={() => void list.loadMore()} className="self-center text-[13px] font-medium text-action">
                {t("regwatch.loadMore")}
              </button>
            )}
          </div>
        )}
      </PageBody>
      <ProposalDrawer cached={enabled ? undefined : list.items.find((p) => p.id === openId)} id={enabled || list.items.some((p) => p.id === openId) ? openId : null} onClose={() => setOpenId(null)} onOpen={(id) => setOpenId(id)} />
    </div>
  );
}
