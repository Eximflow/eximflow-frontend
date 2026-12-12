"use client";

// "My calls and meetings": what I logged across every record, with kind and date filters (tab on /activity, HOM-03).
import { useMemo, useState, type ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { usePermission } from "@/lib/permissions";
import type { InteractionKind } from "@/lib/api/messages";
import { useInteractionList } from "@/lib/api/messages/hooks";
import { Button, Checkbox, DateInput, EmptyState, ErrorState, Select, Skeleton } from "@/components/ui";
import { InteractionRow } from "./interaction-row";

const KINDS: InteractionKind[] = ["call", "meeting", "visit", "email", "whatsapp", "follow_up", "note"];

export function MyCallsPanel({ tabs }: { tabs: ReactNode }) {
  const t = useT("home");
  const inbox = useT("inbox");
  const [kind, setKind] = useState("");
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [archived, setArchived] = useState(false);
  const canSeeArchived = usePermission("records:archived");
  const filter = useMemo(() => ({ created_by: "me", kind: kind ? [kind as InteractionKind] : undefined, from: from ?? undefined, to: to ?? undefined, include_archived: (canSeeArchived && archived) || undefined }), [kind, from, to, archived, canSeeArchived]);
  const list = useInteractionList(filter);

  return (
    <div data-screen="HOM-03" data-view="my-calls" className="mx-auto flex w-full max-w-[880px] flex-col gap-4 px-4 py-4">
      <header className="flex flex-col gap-1">
        <h1 className="m-0 text-[20px] font-semibold text-ink">{t("activityPage.title")}</h1>
        <p className="m-0 text-[13px] text-ink-4">{t("myCalls.meta")}</p>
      </header>
      <div className="flex flex-wrap items-end justify-between gap-3">{tabs}</div>
      <div className="flex flex-wrap items-end gap-3">
        <Select label={t("myCalls.kind")} value={kind} onChange={setKind} options={[{ value: "", label: t("myCalls.allKinds") }, ...KINDS.map((k) => ({ value: k, label: inbox(`log.kindLabels.${k}`) }))]} />
        <DateInput label={t("myCalls.from")} value={from} onChange={setFrom} max={to ?? undefined} hint={t("myCalls.utcHint")} />
        <DateInput label={t("myCalls.to")} value={to} onChange={setTo} min={from ?? undefined} hint={t("myCalls.utcHint")} />
        {canSeeArchived && <Checkbox checked={archived} onChange={setArchived} label={inbox("interaction.showArchived")} />}
        {(kind || from || to || archived) && (
          <Button
            variant="ghost"
            onClick={() => {
              setKind("");
              setFrom(null);
              setTo(null);
              setArchived(false);
            }}
          >
            {t("myCalls.clear")}
          </Button>
        )}
      </div>
      {list.query.isLoading ? (
        <div className="flex flex-col gap-2" aria-busy="true">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      ) : list.query.error ? (
        <ErrorState error={list.query.error} onRetry={() => list.query.refetch()} />
      ) : list.items.length === 0 ? (
        <EmptyState title={t("myCalls.empty")}>{t("myCalls.emptyBody")}</EmptyState>
      ) : (
        <ul className="m-0 flex list-none flex-col rounded-card border border-hairline bg-panel p-1.5 shadow-raise">
          {list.items.map((i) => (
            <InteractionRow key={i.id} interaction={i} showRecord />
          ))}
        </ul>
      )}
      {list.hasMore && (
        <div className="flex justify-center">
          <Button variant="secondary" loading={list.isLoadingMore} onClick={() => list.loadMore()}>
            {t("activityPage.loadMore")}
          </Button>
        </div>
      )}
    </div>
  );
}
