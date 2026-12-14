"use client";

// W-06 History — field-level audit trail of one record: who, when, what changed (old → new), filters for
// people / AI / fields; AI changes carry the AI mark and a link to the run.
import Link from "next/link";
import { useMemo, useState } from "react";
import type { Subject } from "@/lib/api/core/keys";
import { cn } from "@/lib/cn";
import { AiMark } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/overlay";
import { useAudit, type AuditEntry } from "@/lib/api/audit";
import { useMembers, memberName } from "@/lib/api/comments";
import { Avatar, DiffView } from "../_adapters/display";
import { usePatternsT } from "../i18n";
import { ErrorPanel } from "../states/states";
import { DateText, formatAbsolute } from "../table/cells";

type Source = "all" | "human" | "ai" | "system";

function dayLabel(iso: string): string {
  return formatAbsolute(iso, false);
}

export function HistoryList({ subject, runHref = (id) => `/ai/activity/${encodeURIComponent(id)}`, className }: { subject: Subject; runHref?: (runId: string) => string; className?: string }) {
  const t = usePatternsT();
  const [source, setSource] = useState<Source>("all");
  const [person, setPerson] = useState<string>("");
  const [field, setField] = useState<string>("");
  const members = useMembers();
  const audit = useAudit(subject, { actorId: person || null });

  const entries = useMemo(
    () =>
      audit.items.filter((e) => (source === "all" || e.actor_type === source) && (!field || (e.diffs ?? []).some((d) => d.field === field))),
    [audit.items, source, field],
  );
  const fieldOptions = useMemo(() => {
    const m = new Map<string, string>();
    for (const e of audit.items) for (const d of e.diffs ?? []) m.set(d.field, d.label);
    return [...m.entries()];
  }, [audit.items]);

  const groups = useMemo(() => {
    const out: { day: string; items: AuditEntry[] }[] = [];
    for (const e of entries) {
      const d = dayLabel(e.created_at);
      const last = out.at(-1);
      if (last && last.day === d) last.items.push(e);
      else out.push({ day: d, items: [e] });
    }
    return out;
  }, [entries]);

  const who = (e: AuditEntry) => (e.actor_type === "ai" ? t("history.ai") : e.actor_type === "system" ? t("history.system") : (memberName(members.data, e.actor_id) ?? t("history.someone")));
  const select = "h-8 rounded-control border border-control bg-panel px-2 text-[12.5px] text-ink-2 outline-none focus:border-action touch:h-11";

  return (
    <div data-screen="W-06" className={cn("flex flex-col gap-4", className)}>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("history.filters")}>
        <div role="radiogroup" aria-label={t("history.source")} className="flex rounded-control bg-canvas p-[3px]">
          {(["all", "human", "ai", "system"] as const).map((s) => (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={source === s}
              onClick={() => setSource(s)}
              className={cn("flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[12.5px] touch:h-11", source === s ? "bg-panel font-medium text-ink shadow-tab" : "text-ink-3 hover:text-ink")}
            >
              {s === "ai" && <AiMark size={10} className="rounded-[3px]" />}
              {t(`history.sources.${s}`)}
            </button>
          ))}
        </div>
        <select aria-label={t("history.person")} value={person} onChange={(e) => setPerson(e.target.value)} className={select}>
          <option value="">{t("history.everyone")}</option>
          {members.data?.map((m) => (
            <option key={m.user_id} value={m.user_id}>
              {m.full_name}
            </option>
          ))}
        </select>
        {fieldOptions.length > 0 && (
          <select aria-label={t("history.field")} value={field} onChange={(e) => setField(e.target.value)} className={select}>
            <option value="">{t("history.allFields")}</option>
            {fieldOptions.map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        )}
      </div>

      {audit.query.error ? (
        <ErrorPanel error={audit.query.error} onRetry={() => audit.query.refetch()} compact />
      ) : audit.query.isLoading ? (
        <div aria-hidden="true" className="flex flex-col gap-4">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex gap-3">
              <span className="size-7 shrink-0 animate-pulse rounded-full bg-canvas" />
              <span className="flex flex-1 flex-col gap-2">
                <span className="h-3 w-1/2 animate-pulse rounded bg-canvas" />
                <span className="h-3 w-3/4 animate-pulse rounded bg-canvas" />
              </span>
            </div>
          ))}
        </div>
      ) : entries.length === 0 ? (
        <p className="m-0 py-6 text-center text-[13px] text-ink-4">{audit.items.length ? t("history.noneMatch") : t("history.empty")}</p>
      ) : (
        <ol className="m-0 flex list-none flex-col gap-5 p-0">
          {groups.map((g) => (
            <li key={g.day} className="flex flex-col gap-3">
              <h3 className="m-0 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-ink-4">{g.day}</h3>
              <ol className="relative m-0 flex list-none flex-col gap-4 p-0 before:absolute before:bottom-2 before:start-[13px] before:top-2 before:w-px before:bg-line-soft">
                {g.items.map((e) => (
                  <li key={e.id} className="relative flex gap-3">
                    <span className="relative z-[1] flex size-7 shrink-0 items-center justify-center rounded-full bg-panel ring-4 ring-panel">
                      {e.actor_type === "ai" ? <AiMark size={18} /> : e.actor_type === "system" ? <span className="size-2 rounded-full bg-ink-5" /> : <Avatar name={who(e)} size={26} />}
                    </span>
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5 pt-0.5">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-[13px]">
                        <span>
                          <span className="font-medium">{who(e)}</span>{" "}
                          <span className="text-ink-3">
                            {e.action === "create" ? t("history.created") : e.action === "archive" ? t("history.archived") : e.action === "restore" ? t("history.restored") : t("history.changed", { count: e.diffs?.length ?? 0 })}
                          </span>
                        </span>
                        <DateText value={e.created_at} mode="relative" className="text-[12px] text-ink-4" />
                      </div>
                      {e.summary && <p className={cn("m-0 text-[12.5px]", e.actor_type === "ai" ? "text-ink-2" : "text-ink-3")}>{e.summary}</p>}
                      {(e.diffs?.length ?? 0) > 0 && <DiffView items={e.diffs!.map((d) => ({ field: d.field, label: d.label, old: d.old, new: d.new, masked: d.masked }))} className="rounded-control bg-subtle px-3 py-2" />}
                      {e.ai_run_id && (
                        <Link href={runHref(e.ai_run_id)} className="inline-flex w-fit items-center gap-1 text-[12.5px] max-md:min-h-11 pointer-coarse:min-h-11">
                          {t("history.viewRun")}
                        </Link>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            </li>
          ))}
        </ol>
      )}
      {audit.hasMore && (
        <button type="button" onClick={() => void audit.loadMore()} disabled={audit.isLoadingMore} className="h-9 self-center rounded-control px-3 text-[13px] text-ink-3 hover:bg-hover touch:h-11">
          {audit.isLoadingMore ? t("common.loading") : t("history.older")}
        </button>
      )}
    </div>
  );
}

/** The History drawer (W-06), opened from a record's more menu or "History" button. */
export function HistoryDrawer({ open, onClose, subject, title }: { open: boolean; onClose: () => void; subject: Subject; title?: string }) {
  const t = usePatternsT();
  return (
    <Sheet open={open} onClose={onClose} title={title ?? t("history.title")} width={560}>
      <div className="p-5">
        <HistoryList subject={subject} />
      </div>
    </Sheet>
  );
}
