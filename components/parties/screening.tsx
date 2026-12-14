"use client";

// PTY-03 Screenings: the party's sanctions / denied-party screenings from the backend (list_party_screenings),
// "Screen now" (screen_party, master:write), and the rail card with where the party stands (Not screened · Clear ·
// On hold · Confirmed match · Re-screen due). Matches are decided on the screening log (SCR-01), linked by URL.
import Link from "next/link";
import { Button, ButtonLink, SkeletonText, useToast } from "@/components/ui";
import { IconRefresh, IconShield } from "@/components/ui/icons";
import { ErrorPanel, StatusText } from "@/components/patterns";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { formatDateTime } from "@/lib/format";
import { usePermission } from "@/lib/permissions";
import { usePersonName } from "@/lib/api/parties";
import { usePartyScreenings, useRunScreening, useScreeningLists, type Screening, type ScreeningDetail } from "@/lib/api/risk";
import { coverageIncomplete, partyScreeningState, screeningTone, type PartyScreeningState } from "@/lib/api/risk/logic";
import { Section } from "./shared";

const STATE_TONE: Record<PartyScreeningState, "ok" | "warn" | "block" | "neutral"> = { never: "neutral", clear: "ok", outdated: "warn", held: "warn", confirmed: "block" };

/** Where one screening opens: the log's drawer, where its matches are decided. */
export const screeningHref = (id: string) => `/compliance/screening?screening=${encodeURIComponent(id)}`;

/** The party's screening state from its newest run and the current list versions. */
export function usePartyScreeningState(partyId: string): PartyScreeningState {
  const list = usePartyScreenings(partyId);
  const lists = useScreeningLists();
  return partyScreeningState(list.items, lists.data?.lists);
}

/** "Screen now" with the result's toast; returns the run so the caller can show it. */
export function useScreenNow(partyId: string) {
  const rt = useT("risk");
  const toast = useToast();
  const errorText = useErrorText();
  const run = useRunScreening();
  const sources = useScreeningLists();
  const screen = async (name: string): Promise<ScreeningDetail | null> => {
    try {
      const s = await run.mutateAsync({ partyId });
      if (s.status === "clear" && coverageIncomplete(s, sources.data?.lists)) toast(rt("screening.partial"), { tone: "warn" });
      else toast(s.status === "clear" ? rt("screening.screenDialog.clearToast", { party: name }) : rt("screening.screenDialog.matchToast", { party: name, count: s.pending_count }), {
        tone: s.status === "clear" ? "ok" : "warn",
      });
      return s;
    } catch (err) {
      toast(errorText(err), { tone: "block" });
      return null;
    }
  };
  return { screen, pending: run.isPending };
}

function RunCounts({ s }: { s: Screening }) {
  const rt = useT("risk");
  if (s.match_count === 0) return <span className="text-ink-4">{rt("screening.noMatches")}</span>;
  return (
    <span className="flex flex-wrap gap-x-2">
      {s.pending_count > 0 ? (
        <span className="font-medium text-warn-ink">{rt("screening.pendingOf", { pending: s.pending_count, count: s.match_count })}</span>
      ) : s.confirmed_count === 0 ? (
        <span className="text-ink-3">{rt("screening.allDecided", { count: s.match_count })}</span>
      ) : null}
      {s.confirmed_count > 0 && <span className="font-medium text-block-ink">{rt("screening.confirmedOf", { count: s.confirmed_count })}</span>}
    </span>
  );
}

/** Rail card: where the party stands, the newest run, and "Screen now". */
export function ScreeningCard({ partyId, partyName, readOnly }: { partyId: string; partyName: string; readOnly?: boolean }) {
  const rt = useT("risk");
  const list = usePartyScreenings(partyId);
  const state = usePartyScreeningState(partyId);
  const person = usePersonName();
  const canScreen = usePermission("master:write") && !readOnly;
  const now = useScreenNow(partyId);
  const last = list.items[0];
  return (
    <section aria-label={rt("screening.tab.state")} className="flex flex-col gap-2.5 border-b border-line-soft px-4 py-4 last:border-b-0">
      <h2 className="m-0 flex items-center gap-1.5 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-ink-4">
        <IconShield size={12} aria-hidden="true" />
        {rt("screening.tab.state")}
      </h2>
      <StatusText tone={STATE_TONE[state]}>{rt(`screening.partyState.${state}`)}</StatusText>
      {last ? (
        <p className="m-0 text-[12.5px] text-ink-3">
          {rt(`screening.trigger.${last.trigger}`)} · {person(last.screened_by) ?? rt("screening.system")} · {formatDateTime(last.screened_at)}
          <span className="mt-0.5 block">
            <RunCounts s={last} />
          </span>
          <Link href={screeningHref(last.id)} className="mt-0.5 block text-action hover:underline">
            {rt("screening.tab.open")}
          </Link>
        </p>
      ) : (
        !list.query.isLoading && <p className="m-0 text-[12.5px] text-ink-4">{rt("screening.partyState.never")}</p>
      )}
      {canScreen && (
        <button
          type="button"
          disabled={now.pending}
          onClick={() => void now.screen(partyName)}
          className="self-start rounded-control text-[12.5px] font-medium text-action hover:underline disabled:opacity-60 max-md:min-h-11"
        >
          {rt("screening.actions.screenNow")}
        </button>
      )}
    </section>
  );
}

/** PTY-03 Screenings tab: the party's runs, newest first, each opening on the log. */
export function PartyScreenings({ partyId, partyName, readOnly }: { partyId: string; partyName: string; readOnly?: boolean }) {
  const rt = useT("risk");
  const list = usePartyScreenings(partyId);
  const sources = useScreeningLists();
  const person = usePersonName();
  const canScreen = usePermission("master:write") && !readOnly;
  const now = useScreenNow(partyId);
  return (
    <Section
      title={rt("screening.tab.title")}
      count={list.items.length || null}
      actions={
        canScreen && (
          <Button size="sm" variant="ghost" icon={<IconRefresh size={13} />} loading={now.pending} onClick={() => void now.screen(partyName)}>
            {rt("screening.actions.screenNow")}
          </Button>
        )
      }
    >
      {list.query.isLoading ? (
        <div className="px-4 py-4 md:px-5">
          <SkeletonText lines={3} />
        </div>
      ) : list.query.error ? (
        <div className="px-4 py-4 md:px-5">
          <ErrorPanel error={list.query.error} onRetry={() => void list.query.refetch()} />
        </div>
      ) : list.items.length === 0 ? (
        <p className="m-0 px-4 py-6 text-[13px] text-ink-4 md:px-5">{rt("screening.tab.empty")}</p>
      ) : (
        <ul className="m-0 list-none divide-y divide-line-soft p-0" aria-label={rt("screening.tab.title")}>
          {list.items.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-[13px] md:px-5">
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex flex-wrap items-center gap-2">
                  {s.status === "clear" && coverageIncomplete(s, sources.data?.lists) ? <StatusText tone="warn">{rt("screening.partial")}</StatusText> : <StatusText tone={screeningTone(s)}>{rt(`screening.status.${s.status}`)}</StatusText>}
                  {s.is_latest && <span className="text-[11.5px] font-medium text-ink-4">{rt("screening.tab.latest")}</span>}
                </span>
                <span className="text-[12.5px] text-ink-3">
                  {rt(`screening.trigger.${s.trigger}`)} · {person(s.screened_by) ?? rt("screening.system")} · {formatDateTime(s.screened_at, { year: true })}
                </span>
              </span>
              <span className="text-[12.5px]">
                <RunCounts s={s} />
              </span>
              <ButtonLink size="sm" variant="ghost" href={screeningHref(s.id)}>
                {rt("screening.tab.open")}
              </ButtonLink>
            </li>
          ))}
        </ul>
      )}
      {list.hasMore && (
        <div className="border-t border-line-soft px-4 py-2 md:px-5">
          <Button size="sm" variant="ghost" loading={list.isLoadingMore} onClick={() => void list.loadMore()}>
            {rt("screening.tab.more")}
          </Button>
        </div>
      )}
    </Section>
  );
}
