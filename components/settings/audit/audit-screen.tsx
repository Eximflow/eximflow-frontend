"use client";

// SET-14 Audit log: every change by a person, AI or the system, grouped by day, with field-level diffs.
import Link from "next/link";
import { useMemo, useState } from "react";
import { auditToCsv, groupByDay, matchesAudit, showValue, SUBJECT_LABELS, type ActorType, type AuditEntry } from "@/lib/api/workspace-audit";
import { useAuditLog } from "@/lib/api/workspace-audit/hooks";
import { useMembers } from "@/lib/api/members/hooks";
import { getLocaleContext } from "@/lib/locale-context";
import { subjectHref } from "@/components/shell/subject-links";
import { ErrorPanel } from "@/components/patterns";
import { AiMark } from "@/components/ai";
import { Avatar, Button, DiffView, EmptyState, Segmented, Select, TextInput } from "@/components/ui";
import { IconDownload, IconSearch, IconChevronDown, IconSettings } from "@/components/ui/icons";
import { formatDate, formatTime } from "@/lib/format";
import { cn } from "@/lib/cn";
import { DATE_Y, Panel, SettingsPage, useLabel, useSettingsT } from "../kit";

type Kind = "all" | ActorType;

export function AuditScreen() {
  const { t } = useSettingsT();
  const label = useLabel();
  const members = useMembers();
  const [kind, setKind] = useState<Kind>("all");
  const [actor, setActor] = useState("");
  const [subject, setSubject] = useState("");
  const [q, setQ] = useState("");
  const log = useAuditLog({ ...(actor ? { actor_id: actor } : {}), ...(subject ? { subject_type: subject } : {}) });
  const names = useMemo(() => Object.fromEntries((members.data ?? []).map((m) => [m.user_id, m.full_name])), [members.data]);
  const rows = useMemo(() => log.items.filter((e) => matchesAudit(e, { q, actor_type: kind }, names)), [log.items, q, kind, names]);
  const zone = getLocaleContext().timeZone || "UTC";
  const days = useMemo(() => groupByDay(rows, zone), [rows, zone]);
  const subjectName = (s: string) => label("audit.subjects", s, SUBJECT_LABELS[s] ?? s.replace(/_/g, " "));
  const filtered = !!(q || kind !== "all" || actor || subject);

  const exportCsv = () => {
    const csv = auditToCsv(rows, names);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = `eximflow-audit-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  return (
    <SettingsPage
      screen="SET-14"
      title={t("sections.audit.label")}
      description={t("audit.intro")}
      actions={
        <Button variant="secondary" size="sm" icon={<IconDownload size={13} />} onClick={exportCsv} disabled={!rows.length}>
          {t("audit.export")}
        </Button>
      }
    >
      <Panel className="flex flex-wrap items-end gap-3 p-3">
        <TextInput label={t("audit.search")} labelHidden value={q} onChange={setQ} placeholder={t("audit.searchPlaceholder")} leading={<IconSearch size={14} />} clearable className="w-full md:w-[260px]" />
        <Segmented
          label={t("audit.kind")}
          value={kind}
          onChange={setKind}
          size="sm"
          items={[
            { key: "all", label: t("audit.kinds.all") },
            { key: "human", label: t("audit.kinds.human") },
            { key: "ai", label: t("audit.kinds.ai") },
            { key: "system", label: t("audit.kinds.system") },
          ]}
        />
        <Select size="sm" label={t("audit.person")} labelHidden value={actor} onChange={setActor} options={[{ value: "", label: t("audit.anyone") }, ...(members.data ?? []).map((m) => ({ value: m.user_id, label: m.full_name }))]} className="w-[180px]" />
        <Select size="sm" label={t("audit.record")} labelHidden value={subject} onChange={setSubject} options={[{ value: "", label: t("audit.anyRecord") }, ...Object.keys(SUBJECT_LABELS).map((s) => ({ value: s, label: subjectName(s) }))]} className="w-[180px]" />
        {filtered && (
          <Button size="sm" variant="ghost" onClick={() => (setQ(""), setKind("all"), setActor(""), setSubject(""))}>
            {t("audit.clear")}
          </Button>
        )}
      </Panel>
      {(q || kind !== "all") && log.hasMore && <p className="m-0 -mt-3 text-[12px] text-ink-4">{t("audit.loadedOnly")}</p>}

      {log.query.error ? (
        <ErrorPanel error={log.query.error} onRetry={() => log.query.refetch()} />
      ) : log.query.isPending ? (
        <div className="flex flex-col gap-2" aria-busy="true">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="skeleton h-14 rounded-card" />
          ))}
        </div>
      ) : days.length === 0 ? (
        <Panel>
          <EmptyState title={filtered ? t("audit.noMatch") : t("audit.empty")} />
        </Panel>
      ) : (
        <div className="flex flex-col gap-5">
          {days.map((d) => (
            <section key={d.day} aria-labelledby={`day-${d.day}`} className="flex flex-col gap-2">
              <h2 id={`day-${d.day}`} className="eyebrow m-0 text-ink-4">
                {formatDate(`${d.day}T12:00:00Z`, { weekday: "short", ...DATE_Y }, "UTC")}
              </h2>
              <Panel className="overflow-hidden">
                <ul className="m-0 list-none divide-y divide-hairline p-0">
                  {d.items.map((e) => (
                    <Entry key={e.id} entry={e} who={e.actor_id ? (names[e.actor_id] ?? t("audit.someone")) : null} subjectName={subjectName(e.subject_type)} />
                  ))}
                </ul>
              </Panel>
            </section>
          ))}
          {log.hasMore && (
            <Button variant="secondary" className="self-center" loading={log.isLoadingMore} onClick={() => log.loadMore()}>
              {t("audit.loadMore")}
            </Button>
          )}
        </div>
      )}
    </SettingsPage>
  );
}

function Entry({ entry: e, who, subjectName }: { entry: AuditEntry; who: string | null; subjectName: string }) {
  const { t } = useSettingsT();
  const [open, setOpen] = useState(false);
  const href = subjectHref(e.subject_type, e.subject_id);
  const diffs = e.diffs ?? [];
  const val = (v: unknown, masked: boolean) => (masked ? t("audit.hidden") : v === null || v === undefined || v === "" ? t("common.notStated") : typeof v === "boolean" ? (v ? t("common.yes") : t("common.no")) : showValue(v));
  return (
    <li className="px-4 py-3">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 shrink-0">
          {e.actor_type === "ai" ? (
            <span className="flex size-7 items-center justify-center rounded-full bg-subtle">
              <AiMark size={14} />
            </span>
          ) : e.actor_type === "system" ? (
            <span className="flex size-7 items-center justify-center rounded-full bg-subtle text-ink-4">
              <IconSettings size={13} />
            </span>
          ) : (
            <Avatar name={who ?? "?"} size="sm" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="m-0 text-[13px] font-medium leading-5 text-ink">{e.summary ?? e.action}</p>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12px] text-ink-4">
            <span className="text-ink-3">{e.actor_type === "ai" ? t("audit.ai") : e.actor_type === "system" ? t("audit.system") : who}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular">{formatTime(e.created_at)}</span>
            <span aria-hidden="true">·</span>
            {href ? (
              <Link href={href} className="hit-y text-action hover:underline">
                {subjectName}
              </Link>
            ) : (
              <span>{subjectName}</span>
            )}
            {e.ai_run_id && (
              <>
                <span aria-hidden="true">·</span>
                <Link href={`/ai/activity/${encodeURIComponent(e.ai_run_id)}`} className="hit-y text-action hover:underline">
                  {t("audit.seeRun")}
                </Link>
              </>
            )}
          </div>
        </div>
        {diffs.length > 0 && (
          <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="inline-flex h-7 shrink-0 items-center gap-1 rounded-control px-2 text-[12px] text-ink-3 hover:bg-subtle hover:text-ink touch:h-11">
            {t("audit.changes", { count: diffs.length })}
            <IconChevronDown size={12} className={cn("transition-transform duration-200", open && "rotate-180")} />
          </button>
        )}
      </div>
      {open && diffs.length > 0 && (
        <div className="ms-10 mt-2 rounded-control border border-hairline bg-subtle p-2">
          <DiffView changes={diffs.map((d) => ({ field: d.field, label: d.label, before: val(d.old, d.masked), after: val(d.new, d.masked) }))} />
        </div>
      )}
    </li>
  );
}
