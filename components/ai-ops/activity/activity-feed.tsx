"use client";

/**
 * A record's AI activity (plan §6.6): what AI read, checked, decided and proposed, and what happened. Mounted in the
 * record page's right rail (`rail.ai`) and in the shell assist panel's "AI activity" tab while a record is open.
 *
 *   <RecordPage rail={{ ai: <AiActivityFeed subject={{ type: "shipment", id }} /> }} />
 *   useAiActivityTab({ type: "shipment", id });     // or mount <AiActivityAssist /> once (it reads the URL)
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAiEnabled } from "@/lib/api/me";
import { isUuid, toActivityItem, useAiActivity } from "@/lib/api/ai-runs";
import { useQuery } from "@tanstack/react-query";
import { shipmentsKeys } from "@/lib/api/shipments/keys";
import { isShipmentId } from "@/lib/api/shipments/shipment-key";
import { AiActivityItem } from "@/components/ai";
import { useAssistTab } from "@/components/shell/assist-panel";
import { Button } from "@/components/ui";
import { IconChevronRight } from "@/components/ui/icons";
import { useAiT } from "../shared";

/**
 * A shipment route's key (UUID or reference) as its UUID. Same cache entry as the shipments module's
 * `useShipmentKey`, but the shipments client loads only when a reference needs resolving: this feed is mounted in
 * the shell on every page, and importing `@/lib/api/shipments` registers the shipments and parties mocks, which
 * would take over `list_parties` from the reference pickers' demo parties everywhere.
 */
function useShipmentUuid(key: string): { id: string | null; isLoading: boolean } {
  const direct = isShipmentId(key);
  const ref = decodeURIComponent(key).trim().toUpperCase();
  const q = useQuery({
    queryKey: [...shipmentsKeys.all, "resolve", ref],
    queryFn: async ({ signal }) => (await import("@/lib/api/shipments/client")).shipmentsApi.resolveRef(ref, { signal }),
    enabled: !direct && !!ref,
    staleTime: Infinity,
    gcTime: Infinity,
  });
  if (direct) return { id: key, isLoading: false };
  return { id: q.data ?? null, isLoading: q.isLoading };
}

export interface ActivitySubject {
  type: string;
  id: string;
}

export function AiActivityFeed({ subject, limit, compact }: { subject: ActivitySubject; limit?: number; compact?: boolean }) {
  const { t } = useAiT();
  const ai = useAiEnabled();
  // The API takes a record's UUID. A shipment route may carry its reference (EXP-0418): resolve it once. Other
  // records without a UUID have no feed to ask for.
  const shipment = useShipmentUuid(subject.type === "shipment" ? subject.id : "");
  const subjectId = subject.type === "shipment" ? shipment.id : isUuid(subject.id) ? subject.id : null;
  const feed = useAiActivity(ai.enabled ? subject.type : null, subjectId);
  if (!ai.loading && !ai.enabled) return null;
  const items = limit ? feed.items.slice(0, limit) : feed.items;
  return (
    <div className="flex flex-col" data-ai-activity={`${subject.type}:${subject.id}`}>
      {feed.query.isLoading || shipment.isLoading ? (
        <div className="flex flex-col gap-3 py-2" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex gap-3">
              <div className="skeleton size-6 rounded-full" />
              <div className="flex flex-1 flex-col gap-1.5">
                <div className="skeleton h-3 w-1/3 rounded" />
                <div className="skeleton h-4 w-4/5 rounded" />
              </div>
            </div>
          ))}
        </div>
      ) : feed.query.error ? (
        <p className="m-0 py-3 text-[12.5px] text-ink-4">
          {t("common.loadFailed")}{" "}
          <button type="button" className="font-medium text-action" onClick={() => feed.query.refetch()}>
            {t("common.retry")}
          </button>
        </p>
      ) : !items.length ? (
        <p className="m-0 py-3 text-[12.5px] text-ink-4">{t("runs.activityEmpty")}</p>
      ) : (
        <ul className="m-0 list-none divide-y divide-hairline p-0">
          {items.map((e) => {
            const m = toActivityItem(e);
            return (
              <li key={m.id}>
                <AiActivityItem item={{ ...m, text: m.text }} />
              </li>
            );
          })}
        </ul>
      )}
      {!compact && feed.hasMore && !limit && (
        <Button variant="ghost" size="sm" onClick={() => feed.loadMore()} loading={feed.isLoadingMore} className="mt-1 self-start">
          {t("common.loadMore")}
        </Button>
      )}
      <Link href={`/ai/activity?subject_type=${encodeURIComponent(subject.type)}&subject_id=${encodeURIComponent(subjectId ?? subject.id)}`} className="mt-2 inline-flex items-center gap-1 text-[12.5px] font-medium">
        {t("runs.allForRecord")}
        <IconChevronRight size={10} className="rtl:-scale-x-100" />
      </Link>
    </div>
  );
}

/** Register the record's feed as the assist panel's "AI activity" tab while the record is open. */
export function useAiActivityTab(subject: ActivitySubject | null): void {
  const { t } = useAiT();
  useAssistTab(
    subject
      ? {
          id: "activity",
          order: 20,
          ai: true,
          icon: "aiActivity",
          label: t("runs.activity"),
          render: () => (
            <div className="px-5 py-4">
              <AiActivityFeed subject={subject} />
            </div>
          ),
        }
      : null,
  );
}

/** Record routes → subject (route params may be ids or references; the API accepts either for display). */
const RECORD_ROUTES: [RegExp, string][] = [
  [/^\/shipments\/([^/]+)/, "shipment"],
  [/^\/sales\/enquiries\/([^/]+)/, "requirement"],
  [/^\/sales\/quotations\/([^/]+)/, "quotation"],
  [/^\/sales\/orders\/([^/]+)/, "sales_order"],
  [/^\/purchasing\/orders\/([^/]+)/, "purchase_order"],
  [/^\/documents\/([^/]+)/, "document"],
  [/^\/letters-of-credit\/([^/]+)/, "letter_of_credit"],
  [/^\/payments\/invoices\/([^/]+)/, "invoice"],
  [/^\/parties\/([^/]+)/, "party"],
  [/^\/products\/([^/]+)/, "product"],
];

export function subjectFromPath(pathname: string | null): ActivitySubject | null {
  if (!pathname) return null;
  for (const [re, type] of RECORD_ROUTES) {
    const m = pathname.match(re);
    if (m && m[1] !== "new") return { type, id: decodeURIComponent(m[1]) };
  }
  return null;
}

/** Mounted once in the app shell: fills the "AI activity" assist tab for whichever record page is open. */
export function AiActivityAssist() {
  const pathname = usePathname();
  useAiActivityTab(subjectFromPath(pathname));
  return null;
}
