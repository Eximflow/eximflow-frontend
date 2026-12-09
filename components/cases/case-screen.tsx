"use client";

// CASE-02 Case record: header (status, priority, owner, due), description, linked records, linked conversation,
// transitions, and comments / files / tasks / history through the record framework.
import Link from "next/link";
import { notFound } from "next/navigation";
import { useState } from "react";
import { Banner, CommentsPanel, DateText, FieldList, FilesPanel, HistoryList, InlineField, RecordPage, TasksPanel, useRecordWrite } from "@/components/patterns";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { IconButton, Select, useToast } from "@/components/ui";
import { IconInbox, IconPlus, IconClose } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import { useErrorText } from "@/lib/i18n/errors";
import { usePermission } from "@/lib/permissions";
import { isApiError } from "@/lib/api/core/errors";
import { useNow } from "@/lib/use-now";
import { CASE_PRIORITIES, caseDue, caseMoves, recordLinks, type CaseLink, type CaseMove, type CasePriority, type CaseRead, type CaseStatus, type CaseUpdate } from "@/lib/api/cases";
import { casesApi } from "@/lib/api/cases";
import { useAddCaseLink, useCase, useRemoveCaseLink, useTransitionCase, useUpdateCase } from "@/lib/api/cases/hooks";
import { recordHref } from "@/lib/api/operations/logic";
import { useWorkspacePeople } from "@/lib/api/operations/hooks";
import { LinkRecordDialog, ResolveDialog } from "./link-dialogs";
import { CaseStatusText, useCasesT } from "./shared";

function Section({ title, actions, children }: { title: string; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-card border border-hairline bg-panel">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line-soft px-4 py-2.5 md:px-5">
        <h2 className="m-0 text-[14px] font-semibold">{title}</h2>
        {actions}
      </header>
      <div className="px-4 py-3 md:px-5">{children}</div>
    </section>
  );
}

export function CaseScreen({ id }: { id: string }) {
  const { c } = useCasesT();
  const toast = useToast();
  const errorText = useErrorText();
  const canWrite = usePermission("trade:write");
  const people = useWorkspacePeople();
  const now = useNow(60_000);
  const q = useCase(id);
  const update = useUpdateCase();
  const transition = useTransitionCase();
  const addLink = useAddCaseLink();
  const removeLink = useRemoveCaseLink();
  const [dialog, setDialog] = useState<null | "resolve" | "link">(null);
  const r = q.data;
  useBreadcrumb(r ? `${r.ref} · ${r.subject}` : null);

  const write = useRecordWrite<CaseRead>({
    record: r,
    noun: c("record.noun"),
    fields: [
      { key: "owner_id", label: c("record.owner"), format: (v) => people.data?.find((p) => p.id === v)?.name ?? c("unassigned") },
      { key: "priority", label: c("record.priority"), format: (v) => c(`priority.${v as CasePriority}`) },
      { key: "description", label: c("record.description") },
      { key: "subject", label: c("col.subject") },
    ],
    save: (patch, ifMatch) => update.mutateAsync({ id, version: Number(/\d+/.exec(ifMatch)?.[0] ?? r?.version ?? 0), patch: patch as CaseUpdate }),
    reload: () => casesApi.get(id),
  });
  const save = (patch: Partial<CaseRead>) => write.save(patch).catch((err) => toast(errorText(err), { tone: "block" }));

  if (isApiError(q.error, "not_found")) notFound();

  const closed = r?.status === "closed";
  const editable = canWrite && !!r && !closed && !r.archived_at;
  const moves = r ? caseMoves(r.status) : [];
  const move = (m: CaseMove) => {
    if (!r) return;
    if (m.needsNote) return setDialog("resolve");
    return runTransition(r.status === "closed" ? "reopened" : m.to);
  };
  const runTransition = (to: CaseStatus, note?: string) =>
    transition.mutateAsync({ id, version: r?.version ?? 0, body: { to, resolution_note: note ?? null } }).then((next) => toast(c("record.moved", { ref: next.ref, status: c(`status.${next.status}`) }), { tone: "ok" }));
  const act = (m: CaseMove) => ({
    label: c(`move.${m.to}`),
    hidden: !canWrite || !!r?.archived_at,
    onClick: () => void Promise.resolve(move(m))?.catch((err) => toast(errorText(err), { tone: "block" })),
  });
  const primaryMove = moves.find((m) => m.primary);
  const due = r ? caseDue(r, now) : null;
  const subject = { type: "case" as const, id };
  const owners = (people.data ?? []).filter((p) => p.canTrade);

  return (
    <>
      <RecordPage
        screen="CASE-02"
        noun={c("record.noun")}
        loading={q.isLoading}
        error={q.error}
        onRetry={() => void q.refetch()}
        back={{ label: c("record.back"), href: "/cases" }}
        header={
          r
            ? {
                ref: r.ref,
                title: r.subject,
                party: r.party_name ? { name: r.party_name, href: `/parties/${r.party_id}` } : null,
                status: <CaseStatusText status={r.status} />,
                facts: [
                  {
                    label: c("record.priority"),
                    value: (
                      <Select
                        size="sm"
                        label={c("record.priority")}
                        labelHidden
                        value={r.priority}
                        disabled={!editable}
                        onChange={(v) => void save({ priority: v as CasePriority })}
                        options={CASE_PRIORITIES.map((p) => ({ value: p, label: c(`priority.${p}`) }))}
                      />
                    ),
                  },
                  {
                    label: c("record.owner"),
                    value: (
                      <Select
                        size="sm"
                        label={c("record.owner")}
                        labelHidden
                        value={r.owner_id ?? ""}
                        disabled={!editable}
                        onChange={(v) => void save({ owner_id: v || null })}
                        options={[{ value: "", label: c("unassigned") }, ...owners.map((p) => ({ value: p.id, label: p.name }))]}
                      />
                    ),
                  },
                  {
                    label: c("record.due"),
                    value:
                      due && due.kind !== "none" ? (
                        <span data-tone={due.tone} data-overdue={due.kind === "overdue" ? "true" : undefined} className={cn(due.kind === "overdue" ? "font-semibold text-block-ink" : due.kind === "today" ? "text-warn-ink" : "")}>
                          <DateText value={r.due_at} mode="relative" now={now} />
                        </span>
                      ) : (
                        "—"
                      ),
                  },
                  { label: c("record.category"), value: c(`category.${r.category}`) },
                  { label: c("record.opened"), value: <DateText value={r.created_at} mode="relative" now={now} /> },
                ],
                primary: primaryMove ? act(primaryMove) : null,
                secondary: moves.filter((m) => m !== primaryMove).map((m) => ({ ...act(m), tone: undefined })),
              }
            : { ref: "", title: "" }
        }
        banners={
          r ? (
            <div className="flex flex-col gap-2">
              {closed && <Banner tone="neutral">{c("record.closedBanner")}</Banner>}
              {!canWrite && <Banner tone="neutral">{c("record.readOnly")}</Banner>}
            </div>
          ) : undefined
        }
        tabs={
          r
            ? [
                {
                  id: "overview",
                  label: c("record.overview"),
                  content: (
                    <div className="flex flex-col gap-5">
                      <Section title={c("record.description")}>
                        <FieldList>
                          <InlineField
                            label={c("record.description")}
                            value={r.description ?? ""}
                            display={r.description ? <span className="whitespace-pre-wrap" dir="auto">{r.description}</span> : <span className="text-ink-4">{c("record.descriptionEmpty")}</span>}
                            readOnly={!editable}
                            field={{ type: "textarea", maxLength: 10000 }}
                            onSave={(v) => save({ description: v || null })}
                          />
                        </FieldList>
                        {r.resolution_note && (
                          <div className="mt-3 rounded-control bg-ok-tint px-3 py-2 text-[13px] text-ok-ink">
                            <div className="text-[12px] font-semibold">{c("record.resolution")}</div>
                            <p className="m-0 whitespace-pre-wrap" dir="auto">
                              {r.resolution_note}
                            </p>
                          </div>
                        )}
                      </Section>
                      <Section
                        title={c("links.title")}
                        actions={
                          editable ? (
                            <button type="button" onClick={() => setDialog("link")} className="press inline-flex h-8 items-center gap-1.5 rounded-control border border-control bg-panel px-2.5 text-[12.5px] text-ink-2 hover:bg-subtle touch:h-11">
                              <IconPlus size={12} />
                              {c("links.add")}
                            </button>
                          ) : undefined
                        }
                      >
                        <LinkedRecords
                          links={recordLinks(r)}
                          canEdit={editable}
                          onRemove={(l) =>
                            removeLink
                              .mutateAsync({ id, linkId: l.id })
                              .then(() => toast(c("links.removed", { ref: l.ref ?? c(`links.kind.${l.subject_type}`) }), { tone: "ok" }))
                              .catch((err) => toast(errorText(err), { tone: "block" }))
                          }
                        />
                      </Section>
                      <Section title={c("links.conversation")}>
                        {r.message_thread_id ? (
                          <Link href={`/inbox?thread=${encodeURIComponent(r.message_thread_id)}`} className="inline-flex items-center gap-1.5 text-[13px] text-action hover:text-action-hover">
                            <IconInbox size={13} />
                            {c("links.openConversation")}
                          </Link>
                        ) : (
                          <p className="m-0 text-[13px] text-ink-4">{c("links.noConversation")}</p>
                        )}
                      </Section>
                    </div>
                  ),
                },
                { id: "tasks", label: c("record.tasks"), content: <TasksPanel subject={subject} readOnly={!canWrite || closed} /> },
                { id: "files", label: c("record.files"), content: <FilesPanel subject={subject} readOnly={!canWrite || closed} /> },
                { id: "history", label: c("record.history"), content: <HistoryList subject={subject} /> },
              ]
            : []
        }
        rail={r ? { comments: <CommentsPanel subject={subject} compact readOnly={!canWrite} /> } : undefined}
      />
      {write.dialog}
      {dialog === "resolve" && r && (
        <ResolveDialog caseRecord={r} onClose={() => setDialog(null)} onResolve={(note) => runTransition("resolved", note)} />
      )}
      {dialog === "link" && r && (
        <LinkRecordDialog
          caseRecord={r}
          onClose={() => setDialog(null)}
          onPick={(o) => addLink.mutateAsync({ id, body: { subject_type: o.type, subject_id: o.id } }).then(() => toast(c("links.added", { ref: o.label }), { tone: "ok" }))}
        />
      )}
    </>
  );
}

function LinkedRecords({ links, canEdit, onRemove }: { links: CaseLink[]; canEdit: boolean; onRemove: (l: CaseLink) => void }) {
  const { c } = useCasesT();
  if (links.length === 0) return <p className="m-0 text-[13px] text-ink-4">{c("links.empty")}</p>;
  return (
    <ul aria-label={c("links.title")} className="m-0 flex list-none flex-wrap gap-2 p-0">
      {links.map((l) => {
        const href = recordHref(l.subject_type, l.subject_id);
        const label = l.ref ?? c(`links.kind.${l.subject_type}`);
        return (
          <li key={l.id} className="inline-flex items-center gap-1 rounded-[6px] border border-line bg-subtle ps-2 pe-1">
            <span className="text-[11.5px] text-ink-4">{c(`links.kind.${l.subject_type}`)}</span>
            {href ? (
              <Link href={href} className="mono inline-flex h-7 items-center px-1 text-[12.5px] text-action hover:text-action-hover max-md:h-11 pointer-coarse:h-11">
                {label}
              </Link>
            ) : (
              <span className="mono px-1 text-[12.5px]">{label}</span>
            )}
            {canEdit && <IconButton label={c("links.remove", { ref: label })} icon={<IconClose size={12} />} size="sm" onClick={() => onRemove(l)} />}
          </li>
        );
      })}
    </ul>
  );
}
