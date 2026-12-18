"use client";

// AI-10 Next steps — a record's plan from its desk (shipment, invoice, enquiry), for the record page's right rail.
// With the desk off it is the same list as a by-hand checklist (the manual twin).
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { orderItems, useNextSteps } from "@/lib/api/desks";
import { cn } from "@/lib/cn";
import { useNow } from "@/lib/use-now";
import { Button } from "@/components/ui";
import { AiMark } from "@/components/ai";
import { IconChevronRight } from "@/components/ui/icons";
import { useAiT, useDeskName } from "./shared";
import { PlanItemRow } from "./desks/parts";

export function NextStepsPanel({ subjectType, subjectId, limit = 6, className }: { subjectType: "shipment" | "invoice" | "requirement"; subjectId: string; limit?: number; className?: string }) {
  const { t } = useAiT();
  const deskName = useDeskName();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const q = useNextSteps(subjectType, subjectId);
  const now = useNow(60_000);
  const items = useMemo(() => orderItems(q.data?.items ?? []), [q.data]);
  const deskOfItem = useMemo(() => new Map((q.data?.items ?? []).map((i) => [i.id, i.desk])), [q.data]);
  const desks = new Set((q.data?.items ?? []).map((i) => i.desk));
  const title = !q.data ? t("desks.nextSteps") : !q.data.ai_planning ? t("desks.nextStepsManual") : desks.size === 1 ? t("desks.plannedBy", { desk: deskName([...desks][0]) }) : t("desks.plannedByDesks");
  const open = items.filter((i) => i.state !== "done");
  // --- #367 the panel mounts after the invoice loads, so the browser's own jump to #next-steps has already missed it
  const ref = useRef<HTMLElement>(null);
  const loaded = !!q.data;
  useEffect(() => {
    if (subjectType === "invoice" && loaded && window.location.hash === "#next-steps") ref.current?.scrollIntoView({ block: "start" });
  }, [subjectType, loaded]);
  // --- end #367
  return (
    <section ref={ref} aria-labelledby={`next-steps-${subjectId}`} id={subjectType === "invoice" ? "next-steps" : undefined} className={cn("flex flex-col scroll-mt-20", className)} data-next-steps={q.data?.ai_planning ? "ai" : "manual"}>
      <h2 id={`next-steps-${subjectId}`} className="m-0 flex items-center gap-1.5 text-[13px] font-semibold text-ink">
        {q.data?.ai_planning && <AiMark size={12} />}
        {title}
        {open.length > 0 && <span className="font-normal tabular-nums text-ink-4">{open.length}</span>}
      </h2>
      {q.isLoading ? (
        <div className="mt-2 flex flex-col gap-2" aria-hidden="true">
          <div className="skeleton h-4 w-4/5 rounded" />
          <div className="skeleton h-4 w-3/5 rounded" />
        </div>
      ) : q.error ? (
        <p className="m-0 mt-2 text-[12.5px] text-ink-4">{t("common.loadFailed")}</p>
      ) : !items.length ? (
        <p className="m-0 mt-2 text-[12.5px] text-ink-4">{t("desks.nothingNext")}</p>
      ) : (
        <ol className="m-0 list-none divide-y divide-hairline p-0">
          {items.slice(0, expandedId === subjectId ? undefined : limit).map((it) => (
            <PlanItemRow key={it.id} item={it} all={items} now={now} deskLabel={deskName(deskOfItem.get(it.id))}>
              {it.approval_id && it.state === "waiting_for_you" && (
                <Link href={`/approvals?id=${it.approval_id}`} className="mt-1 inline-flex items-center gap-1 text-[12px] font-medium">
                  {t("approvals.openToDecide")}
                  <IconChevronRight size={10} className="rtl:-scale-x-100" />
                </Link>
              )}
            </PlanItemRow>
          ))}
        </ol>
      )}
      {items.length > limit && expandedId !== subjectId && (
        <Button variant="ghost" onClick={() => setExpandedId(subjectId)}>{t("common.loadMore")}</Button>
      )}
    </section>
  );
}
