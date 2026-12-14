"use client";

// SCR-01 Screening detail: the run's context and one card per potential match (list and version, listed name,
// programmes, countries, matched-name kind, entry reference), where an owner or finance person clears or confirms
// it with a reason and an owner authorises a confirmed one. Deterministic matching only; nothing is decided by AI.
import { useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Button, Callout, Drawer, Flag, KeyValueList, PartyChip, Pill, Skeleton, SkeletonText, Tag, useToast } from "@/components/ui";
import { IconCheckCircle, IconRefresh, IconShield, IconXCircle } from "@/components/ui/icons";
import { ErrorPanel, usePhone, StatusText } from "@/components/patterns";
import { useT } from "@/lib/i18n";
import { usePermission } from "@/lib/permissions";
import { formatDate, formatDateTime } from "@/lib/format";
import { isApiError, isConflictError } from "@/lib/api/core/errors";
import { usePersonName } from "@/lib/api/parties";
import { useDecideMatch, useScreeningLists, useRunScreening, useScreening, type MatchDecide, type MatchDecision, type ScreeningMatch } from "@/lib/api/risk";
import { contextHref, coverageIncomplete, missingLists, decisionsFor, matchTone, normaliseName, scorePercent, screenedName, screeningTone, sortMatches } from "@/lib/api/risk/logic";
import { DecideDialog, useDecisionRights } from "./decide";

/** Words of `name` whose normalised form appears in `other`: those are what made it a match. */
function Highlighted({ name, other }: { name: string; other: string }) {
  const shared = useMemo(() => new Set(normaliseName(other).tokens), [other]);
  const parts = name.split(/(\s+)/);
  return (
    <span dir="auto">
      {parts.map((w, i) => {
        const tok = normaliseName(w).tokens[0];
        return tok && shared.has(tok) ? (
          <mark key={i} className="rounded-[3px] bg-warn-tint px-0.5 text-ink">
            {w}
          </mark>
        ) : (
          <span key={i}>{w}</span>
        );
      })}
    </span>
  );
}

function MatchCard({
  m,
  rights,
  active,
  onFocus,
  onDecide,
}: {
  m: ScreeningMatch;
  rights: Record<MatchDecision, boolean>;
  active: boolean;
  onFocus: () => void;
  onDecide: (d: MatchDecision) => void;
}) {
  const t = useT("risk");
  const personName = usePersonName();
  const pending = m.status === "pending";
  const open = decisionsFor(m);
  const canDecide = rights.cleared && pending;
  const canAuthorise = rights.authorised && open.includes("authorised");
  const tone = matchTone(m);
  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    if (!canDecide || e.target !== e.currentTarget || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "c" || e.key === "C") {
      e.preventDefault();
      onDecide("cleared");
    } else if (e.key === "f" || e.key === "F") {
      e.preventDefault();
      onDecide("confirmed");
    }
  };
  const statusTone = m.status === "pending" ? (tone === "block" ? "block" : "warn") : tone;
  return (
    <article
      tabIndex={0}
      onFocus={onFocus}
      onKeyDown={onKey}
      aria-label={t("screening.matchLabel", { name: m.matched_name, score: scorePercent(m.score) })}
      aria-keyshortcuts={canDecide ? "C F" : undefined}
      data-match={m.id}
      className={cn(
        "flex flex-col gap-3 rounded-card border bg-panel p-4 shadow-raise outline-none transition-shadow duration-150 focus-visible:ring-2 focus-visible:ring-action/50",
        pending || m.status === "confirmed" ? (tone === "block" ? "border-block-line" : "border-warn-line") : "border-hairline",
        active && pending && "ring-2 ring-action/30",
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Pill tone={tone}>{t(`screening.matchType.${m.match_type}`)}</Pill>
        <span className="tabular text-[13px] font-medium text-ink-2">{t("screening.score", { score: scorePercent(m.score) })}</span>
        <span className="ms-auto">
          <StatusText tone={statusTone}>{t(`screening.matchStatus.${m.status}`)}</StatusText>
        </span>
      </div>
      <div className="grid gap-2 rounded-control bg-subtle p-3 sm:grid-cols-2 sm:gap-4">
        <div className="min-w-0">
          <div className="text-[11.5px] font-medium text-ink-4">{t("screening.compare.ours")}</div>
          <div className="mt-0.5 break-words text-[14px] font-medium text-ink">
            <Highlighted name={m.screened_name} other={m.matched_name} />
          </div>
        </div>
        <div className="min-w-0">
          <div className="text-[11.5px] font-medium text-ink-4">{t(`screening.nameKind.${m.matched_name_kind}`)}</div>
          <div className={cn("mt-0.5 break-words text-[14px] font-medium text-ink", m.matched_name_kind === "original_script" && "text-[15px]")}>
            <Highlighted name={m.matched_name} other={m.screened_name} />
          </div>
          {m.matched_name !== m.listed_name && (
            <div className="mt-0.5 text-[12px] text-ink-4" dir="auto">
              {t("screening.listedAs", { name: m.listed_name })}
            </div>
          )}
        </div>
      </div>
      <KeyValueList
        items={[
          { key: "list", label: t("screening.col.list"), value: t("screening.listVersion", { list: m.list_name || t(`screening.lists.${m.list_code}`), version: m.version_label }) },
          { key: "sub", label: t("screening.subList"), value: m.sub_list },
          { key: "type", label: t("screening.entityTypeLabel"), value: t(`screening.entityType.${m.entity_type}`) },
          { key: "programmes", label: t("screening.programmes"), value: m.programmes.length ? m.programmes.join(", ") : null },
          {
            key: "countries",
            label: t("screening.countries"),
            value: m.countries.length ? (
              <span className="flex flex-wrap gap-2">
                {m.countries.map((c) => (
                  <span key={c} className="inline-flex items-center gap-1">
                    <Flag country={c} size={14} />
                    <span className="mono text-[12px]">{c}</span>
                  </span>
                ))}
              </span>
            ) : null,
          },
          { key: "listed", label: t("screening.listedOn"), value: m.listed_on ? formatDate(m.listed_on, { day: "numeric", month: "short", year: "numeric" }) : null },
          { key: "entry", label: t("screening.entryRef"), value: <span className="mono text-[12.5px]">{m.entry_ref}</span> },
        ]}
      />
      {!pending && m.status !== "superseded" && (
        <div className="border-t border-hairline pt-3 text-[13px]">
          <div className="text-ink-3">
            {t("screening.decidedBy", { status: t(`screening.matchStatus.${m.status}`), name: personName(m.decided_by) ?? t("screening.system"), when: m.decided_at ? formatDateTime(m.decided_at) : "" })}
          </div>
          {m.carried_from_id && <div className="mt-0.5 text-[12px] text-ink-4">{t("screening.carried")}</div>}
          {m.decision_reason && <p className="m-0 mt-1 text-ink-2">“{m.decision_reason}”</p>}
          {m.authorisation_reference && <p className="m-0 mt-1 text-ink-3">{t("screening.authorisation", { ref: m.authorisation_reference })}</p>}
        </div>
      )}
      {pending &&
        (rights.cleared ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-hairline pt-3 max-md:hidden">
            <Button size="sm" icon={<IconCheckCircle size={14} />} onClick={() => onDecide("cleared")} aria-keyshortcuts="C">
              {t("screening.actions.clear")}
            </Button>
            <Button size="sm" variant="danger" icon={<IconXCircle size={14} />} onClick={() => onDecide("confirmed")} aria-keyshortcuts="F">
              {t("screening.actions.confirm")}
            </Button>
            {canAuthorise && (
              <Button size="sm" variant="ghost" icon={<IconShield size={14} />} onClick={() => onDecide("authorised")}>
                {t("screening.actions.authorise")}
              </Button>
            )}
            <span className="ms-auto text-[12px] text-ink-4">{t("screening.keysHint")}</span>
          </div>
        ) : (
          <p className="m-0 border-t border-hairline pt-3 text-[12.5px] text-ink-4">{t("screening.noPermission")}</p>
        ))}
      {m.status === "confirmed" &&
        (canAuthorise ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-hairline pt-3">
            <Button size="sm" icon={<IconShield size={14} />} onClick={() => onDecide("authorised")}>
              {t("screening.actions.authorise")}
            </Button>
          </div>
        ) : (
          <p className="m-0 border-t border-hairline pt-3 text-[12.5px] text-ink-4">{t("screening.noAuthorise")}</p>
        ))}
    </article>
  );
}

export function ScreeningDrawer({ id, onClose, onOpen }: { id: string | null; onClose: () => void; onOpen: (id: string) => void }) {
  const t = useT("risk");
  const toast = useToast();
  const personName = usePersonName();
  const q = useScreening(id);
  const decide = useDecideMatch(id ?? "");
  const rerun = useRunScreening();
  const rights = useDecisionRights();
  const canScreen = usePermission("master:write");
  const [deciding, setDeciding] = useState<{ match: ScreeningMatch; decision: MatchDecision } | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const phone = usePhone();
  const s = q.data;
  const sources = useScreeningLists();
  const incomplete = s && coverageIncomplete(s, sources.data?.lists);
  const missing = s ? missingLists(s, sources.data?.lists) : [];
  const party = s ? screenedName(s) : "";
  const matches = useMemo(() => sortMatches(s?.matches ?? []), [s?.matches]);
  const pending = matches.filter((m) => m.status === "pending");
  const active = pending.find((m) => m.id === activeId) ?? pending[0] ?? null;
  // On phone the sticky footer also authorises: the focused pending match, else the first confirmed one.
  const authorisable = active ?? matches.find((m) => m.status === "confirmed") ?? null;
  const footerMatch = rights.cleared && active ? active : authorisable;
  const href = s ? contextHref(s) : null;

  const confirm = async (body: MatchDecide) => {
    if (!deciding) return;
    try {
      await decide.mutateAsync({ matchId: deciding.match.id, body, version: deciding.match.version });
      const text =
        body.decision === "cleared"
          ? t("screening.decide.clearedToast", { party })
          : body.decision === "authorised"
            ? t("screening.decide.authorisedToast", { party })
            : t("screening.decide.confirmedToast", { party });
      toast(text, { tone: body.decision === "confirmed" ? "warn" : "ok" });
    } catch (err) {
      if (isConflictError(err) || (isApiError(err) && (err.code === "already_decided" || err.code === "match_superseded"))) {
        toast(isApiError(err) && err.code === "match_superseded" ? err.problem.detail || t("screening.issues.already_decided") : t("screening.issues.already_decided"), { tone: "warn" });
        void q.refetch();
        return;
      }
      // 403 / 422: the dialog shows the backend's text under the field.
      throw err;
    }
  };

  const rescreen = async () => {
    if (!s) return;
    const r = await rerun.mutateAsync({ partyId: s.party_id }).catch(() => null);
    if (r) {
      const name = screenedName(r);
      if (r.status === "clear" && coverageIncomplete(r, sources.data?.lists)) toast(t("screening.partial"), { tone: "warn" });
      else toast(r.status === "clear" ? t("screening.screenDialog.clearToast", { party: name }) : t("screening.screenDialog.matchToast", { party: name, count: r.pending_count }), { tone: r.status === "clear" ? "ok" : "warn" });
      onOpen(r.id);
    }
  };

  let body: ReactNode;
  if (q.isLoading)
    body = (
      <div className="flex flex-col gap-4 p-5">
        <Skeleton className="h-20" rounded="card" />
        <Skeleton className="h-64" rounded="card" />
        <SkeletonText lines={3} />
      </div>
    );
  else if (q.error || !s)
    body = (
      <div className="p-5">
        <ErrorPanel error={q.error} onRetry={() => q.refetch()} />
      </div>
    );
  else
    body = (
      <div className="flex flex-col gap-4 p-5">
        {missing.length > 0 && <Callout tone="warn" title={t("screening.partial")}>{t("screening.unchecked", { lists: missing.map((code) => t(`screening.listShort.${code}`)).join(", ") })}</Callout>}
        {s.pending_count > 0 && (
          <Callout tone="warn" title={t("screening.hold.title")}>
            {t("screening.hold.body", { party })}
          </Callout>
        )}
        {s.confirmed_count > 0 && (
          <Callout tone="block" title={t("screening.confirmedHold.title")}>
            {t("screening.confirmedHold.body", { party })}
          </Callout>
        )}
        <KeyValueList
          items={[
            { key: "party", label: t("screening.col.party"), value: <PartyChip name={party} country={s.screened_country ?? undefined} href={`/parties/${s.party_id}`} />, wide: true },
            {
              key: "trigger",
              label: t("screening.col.trigger"),
              value: href ? (
                <a href={href} className="text-action hover:underline">
                  {t(`screening.trigger.${s.trigger}`)}
                </a>
              ) : (
                t(`screening.trigger.${s.trigger}`)
              ),
            },
            { key: "when", label: t("screening.col.when"), value: formatDateTime(s.screened_at, { year: true }) },
            { key: "by", label: t("screening.col.by"), value: personName(s.screened_by) ?? t("screening.system") },
            { key: "result", label: t("screening.col.result"), value: s.status === "clear" && incomplete ? <StatusText tone="warn">{t("screening.partial")}</StatusText> : <StatusText tone={screeningTone(s)}>{t(`screening.status.${s.status}`)}</StatusText> },
            { key: "names", label: t("screening.namesScreened"), value: <span dir="auto">{s.screened_names.join(" · ")}</span>, wide: true },
            {
              key: "lists",
              label: t("screening.col.lists"),
              wide: true,
              value: (
                <span className="flex flex-wrap gap-1.5">
                  {s.lists.map((l) => (
                    <Tag key={l.list_code}>
                      {t(`screening.listShort.${l.list_code}`)} <span className="mono text-ink-4">{l.version_label}</span>
                    </Tag>
                  ))}
                </span>
              ),
            },
          ]}
        />
        <section aria-label={t("screening.matchesTitle")} className="flex flex-col gap-3">
          <h3 className="m-0 text-[13px] font-semibold text-ink">{matches.length ? t("screening.matchesCount", { count: matches.length }) : incomplete ? t("screening.noMatches") : t("screening.noMatchesLong")}</h3>
          {matches.map((m) => (
            <MatchCard key={m.id} m={m} rights={rights} active={active?.id === m.id} onFocus={() => setActiveId(m.id)} onDecide={(d) => setDeciding({ match: m, decision: d })} />
          ))}
        </section>
      </div>
    );

  return (
    <Drawer
      open={!!id}
      onClose={onClose}
      size="md"
      title={s ? <span dir="auto">{party}</span> : t("screening.drawerTitle")}
      description={s ? t("screening.drawerSubtitle", { when: formatDateTime(s.screened_at) }) : undefined}
      actions={
        canScreen && s ? (
          <Button size="sm" variant="ghost" icon={<IconRefresh size={14} />} loading={rerun.isPending} onClick={rescreen}>
            {t("screening.actions.screenNow")}
          </Button>
        ) : undefined
      }
      footer={
        phone && ((rights.cleared && active) || (rights.authorised && authorisable)) ? (
          <div className="flex w-full flex-col gap-2">
            <span className="truncate text-[12px] text-ink-4" dir="auto">
              {t("screening.decidingFor", { name: (footerMatch as ScreeningMatch).matched_name })}
            </span>
            {rights.cleared && active && (
              <div className="grid grid-cols-2 gap-2">
                <Button size="lg" onClick={() => setDeciding({ match: active, decision: "cleared" })}>
                  {t("screening.actions.clear")}
                </Button>
                <Button size="lg" variant="danger" onClick={() => setDeciding({ match: active, decision: "confirmed" })}>
                  {t("screening.actions.confirm")}
                </Button>
              </div>
            )}
            {rights.authorised && authorisable && (
              <Button size="lg" variant="ghost" icon={<IconShield size={14} />} onClick={() => setDeciding({ match: authorisable, decision: "authorised" })}>
                {t("screening.actions.authorise")}
              </Button>
            )}
          </div>
        ) : undefined
      }
    >
      {body}
      {/* Inside the drawer's content so Radix's modal layer doesn't hide it from clicks and screen readers. */}
      <DecideDialog open={!!deciding} match={deciding?.match ?? null} decision={deciding?.decision ?? null} party={party} onClose={() => setDeciding(null)} onDecide={confirm} />
    </Drawer>
  );
}
