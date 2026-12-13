"use client";

// One event in the activity feed (HOM-01 recent activity, HOM-03): who, what, which record, when.
import Link from "next/link";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n";
import { Avatar } from "@/components/ui";
import { AiMark } from "@/components/ai";
import { IconSettings } from "@/components/ui/icons";
import { recordHref, type ActivityEvent } from "@/lib/api/operations";
import { personName, type WorkspacePerson } from "@/lib/api/operations/hooks";
import { When } from "./shared";

export function ActivityRow({ event: e, people, now, dense, live }: { event: ActivityEvent; people: readonly WorkspacePerson[] | undefined; now: number; dense?: boolean; live?: boolean }) {
  const t = useT("home");
  const who = e.actor_type === "human" ? (personName(people, e.actor_id) ?? t("activity.someone")) : e.actor_type === "ai" ? t("activity.ai") : t("activity.system");
  const href = recordHref(e.subject_type, e.subject_id);
  const runId = typeof e.payload?.ai_run_id === "string" ? e.payload.ai_run_id : null;
  const ref = typeof e.payload?.ref === "string" ? e.payload.ref : null;
  return (
    <li className={cn("flex items-start gap-2.5 rounded-control", dense ? "py-1.5" : "px-2 py-2.5 hover:bg-subtle", live && "animate-live-once")}>
      <span className="mt-px flex size-6 shrink-0 items-center justify-center">
        {e.actor_type === "ai" ? (
          <AiMark size={18} title={t("activity.ai")} />
        ) : e.actor_type === "system" ? (
          <span className="flex size-6 items-center justify-center rounded-full bg-canvas text-ink-4" aria-label={t("activity.system")} role="img">
            <IconSettings size={13} />
          </span>
        ) : (
          <Avatar name={who} size="sm" />
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={cn("text-ink-2", dense ? "line-clamp-2 text-[12.5px] leading-[18px]" : "text-[13.5px] leading-5")}>
          {e.actor_type === "human" && !e.line.startsWith(who.split(" ")[0]) && <span className="font-medium text-ink">{who} </span>}
          {e.line}
        </span>
        <span className="flex flex-wrap items-center gap-x-2 text-[11.5px] text-ink-4">
          <When at={e.created_at} now={now} />
          {href && (
            <Link href={href} className={cn("text-[11.5px] text-ink-3 hover:text-action max-md:min-h-6 pointer-coarse:min-h-6", ref && "mono")}>
              {ref ?? t(`activity.subject.${subjectKey(e.subject_type)}`)}
            </Link>
          )}
          {runId && (
            <Link href={`/ai/activity/${encodeURIComponent(runId)}`} className="text-[11.5px] text-ink-4 hover:text-action">
              {t("activity.viewRun")}
            </Link>
          )}
        </span>
      </span>
    </li>
  );
}

const KNOWN = ["shipment", "sales_order", "purchase_order", "quotation", "invoice", "party", "document", "message_thread", "task", "letter_of_credit", "payment", "approval"] as const;
type SubjectKey = (typeof KNOWN)[number] | "other";
export function subjectKey(type: string | null | undefined): SubjectKey {
  return (KNOWN as readonly string[]).includes(type ?? "") ? (type as SubjectKey) : "other";
}
