// HOM-03 Activity feed
"use client";

import { useMemo, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useT } from "@/lib/i18n";
import { useNow } from "@/lib/use-now";
import { getLocaleContext } from "@/lib/locale-context";
import { useAiEnabled } from "@/lib/api/me";
import { ListPage, useListState, type FilterField, type QuickFilter } from "@/components/patterns";
import { Button, Segmented } from "@/components/ui";
import { MyCallsPanel } from "@/components/messages/my-calls-panel";
import { activityByDay, isAiEvent, type ActivityEvent } from "@/lib/api/operations";
import { useActivity, useWorkspacePeople } from "@/lib/api/operations/hooks";
import { ActivityRow } from "./activity-row";
import { dayLabel } from "./shared";

const RECORD_TYPES = ["shipment", "sales_order", "purchase_order", "quotation", "invoice", "party", "document", "message_thread", "task", "letter_of_credit", "payment", "approval"] as const;

/** HOM-03: the activity feed, plus a "My calls and meetings" tab (`?tab=calls`) listing what I logged across records. */
export function ActivityScreen() {
  const t = useT("home");
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const tab = params.get("tab") === "calls" ? "calls" : "feed";
  const tabs = (
    <Segmented
      label={t("activityPage.tabsLabel")}
      value={tab}
      onChange={(k) => router.replace(k === "calls" ? `${pathname}?tab=calls` : pathname, { scroll: false })}
      items={[
        { key: "feed", label: t("activityPage.tabFeed") },
        { key: "calls", label: t("myCalls.tab") },
      ]}
    />
  );
  return tab === "calls" ? <MyCallsPanel tabs={tabs} /> : <ActivityFeed tabs={tabs} />;
}

function ActivityFeed({ tabs }: { tabs: ReactNode }) {
  const t = useT("home");
  const ai = useAiEnabled();
  const people = useWorkspacePeople();
  const now = useNow(30_000);
  const [mountedAt] = useState(() => Date.now());
  const tz = (getLocaleContext().workspaceTimeZone ?? getLocaleContext().timeZone);

  const fields = useMemo<FilterField<ActivityEvent>[]>(
    () => [
      {
        id: "actor",
        label: t("activityPage.fields.person"),
        type: "user",
        options: [
          ...(ai.enabled ? [{ value: "ai", label: t("activity.ai") }] : []),
          { value: "system", label: t("activity.system") },
          ...(people.data ?? []).map((p) => ({ value: p.id, label: p.name })),
        ],
        value: (e) => (e.actor_type === "human" ? e.actor_id : e.actor_type),
      },
      {
        id: "record",
        label: t("activityPage.fields.record"),
        type: "enum",
        options: RECORD_TYPES.map((k) => ({ value: k, label: t(`activity.subject.${k}`) })),
        value: (e) => e.subject_type,
      },
      { id: "when", label: t("activityPage.fields.when"), type: "date", value: (e) => e.created_at },
    ],
    [t, ai.enabled, people.data],
  );
  const quick = useMemo<QuickFilter[]>(
    () => [
      ...(ai.enabled ? [{ id: "ai", label: t("activityPage.quick.ai"), clauses: [{ field: "actor", op: "in" as const, values: ["ai"] }] }] : []),
      { id: "people", label: t("activityPage.quick.people"), clauses: [{ field: "actor", op: "not_in" as const, values: ["ai", "system"] }] },
      { id: "shipments", label: t("activityPage.quick.shipments"), clauses: [{ field: "record", op: "in" as const, values: ["shipment"] }] },
      { id: "week", label: t("activityPage.quick.week"), clauses: [{ field: "when", op: "last_days" as const, values: ["7"] }] },
    ],
    [t, ai.enabled],
  );
  const list = useListState<ActivityEvent>({ page: "activity", fields, quickFilters: quick });
  const feed = useActivity({}, 50);
  const visible = useMemo(() => {
    const rows = feed.items.filter((e) => ai.enabled || !isAiEvent(e));
    return list.apply(rows, { search: (e) => `${e.line} ${e.payload?.ref ?? ""}` });
  }, [feed.items, ai.enabled, list]);
  const days = useMemo(() => activityByDay(visible, tz), [visible, tz]);

  return (
    <ListPage
      list={list}
      screen="HOM-03"
      title={t("activityPage.title")}
      noun={t("activityPage.noun")}
      meta={t("activityPage.meta")}
      archivable={false}
      savedViews={false}
      rememberView={false}
      searchPlaceholder={t("activityPage.search")}
      toolbarExtra={tabs}
      loading={feed.query.isLoading}
      error={feed.query.error}
      onRetry={() => feed.query.refetch()}
      isEmpty={visible.length === 0}
      empty={{ title: t("activityPage.empty"), body: t("activityPage.emptyBody") }}
    >
      <div className="mx-auto flex w-full max-w-[880px] flex-col gap-6">
        {days.map((d) => (
          <section key={d.day} aria-labelledby={`day-${d.day}`} className="flex flex-col gap-1">
            <h2 id={`day-${d.day}`} className="eyebrow sticky top-14 z-[1] m-0 bg-panel/90 py-1.5 backdrop-blur">
              {dayLabel(d.day, now, tz, t)}
            </h2>
            <ul className="m-0 flex list-none flex-col rounded-card border border-hairline bg-panel p-1.5 shadow-raise">
              {d.items.map((e) => (
                <ActivityRow key={e.id} event={e} people={people.data} now={now} live={Date.parse(e.created_at) > mountedAt} />
              ))}
            </ul>
          </section>
        ))}
        {feed.hasMore && (
          <div className="flex justify-center">
            <Button variant="secondary" loading={feed.isLoadingMore} onClick={() => feed.loadMore()}>
              {t("activityPage.loadMore")}
            </Button>
          </div>
        )}
        {list.isFiltered && feed.hasMore && <p className="m-0 text-center text-[12px] text-ink-4">{t("activityPage.filteredNote")}</p>}
      </div>
    </ListPage>
  );
}


