"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { formatDate, formatDateTime } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { useMe } from "@/lib/api/me";
import { useAnyAiFeature } from "@/lib/api/ai-admin";
import {
  acceptBlocker,
  acceptOutcome,
  billedMinutes,
  proposalProgress,
  segmentAt,
  transcriptTone,
  useAcceptProposal,
  useArchiveVoiceNote,
  useRejectProposal,
  useTranscribeVoiceNote,
  useUpdateTranscript,
  useVoiceNote,
  type VoiceNote,
  type VoiceProposal,
} from "@/lib/api/voice-notes";
import { AiLabel, Confidence } from "@/components/ai";
import { Button, DateInput, Drawer, DropdownMenu, IconButton, PartyChip, Segmented, Skeleton, SkeletonText, Textarea, useToast } from "@/components/ui";
import { IconAlert, IconArchive, IconCheck, IconEdit, IconMore, IconOutside, IconRestore, IconSpark } from "@/components/ui/icons";
import { ArchiveDialog, ErrorPanel } from "@/components/patterns";
import { CitationChip } from "@/components/purser/citation-chip";
import { citationHref } from "@/lib/api/purser";
import { DrawerSection, StaleDialog, isStale } from "../shared";
import { VoicePlayer, clock, type PlayerHandle } from "./player";
import { languageName } from "./upload-dialog";

function ProposalCard({ note, p, onSeek, canDecide }: { note: VoiceNote; p: VoiceProposal; onSeek: (ms: number) => void; canDecide: (p: VoiceProposal, text?: string) => string | null }) {
  const t = useT("purser");
  const router = useRouter();
  const toast = useToast();
  const errorText = useErrorText();
  const accept = useAcceptProposal(note.id);
  const reject = useRejectProposal(note.id);
  const [text, setText] = useState(p.text);
  const [due, setDue] = useState<string | null>(p.due_at ? p.due_at.slice(0, 10) : null);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const open = p.status === "proposed";
  const blocker = canDecide(p, text);

  const save = () =>
    accept.mutate(
      { proposalId: p.id, text: text.trim() !== p.text ? text.trim() : undefined, due_at: p.kind === "task" && due ? `${due}T12:00:00Z` : undefined },
      {
        onSuccess: (n) => {
          const done = n.proposals.find((x) => x.id === p.id);
          const href = done?.result ? (done.result.type === "approval" ? `/approvals?id=${encodeURIComponent(done.result.id)}` : done.result.type === "task" ? `/tasks?id=${encodeURIComponent(done.result.id)}` : citationHref(done.result.type, done.result.id)) : null;
          toast(t(`voice.outcome.${acceptOutcome(p.kind)}`), { tone: "ok", action: href ? { label: t("voice.openResult"), onClick: () => router.push(href) } : undefined });
        },
        onError: (e) => toast(errorText(e), { tone: "block" }),
      },
    );
  const no = () =>
    reject.mutate(
      { proposalId: p.id, reason: reason.trim() || null },
      {
        onSuccess: () => {
          setRejecting(false);
          toast(t("voice.rejected"));
        },
        onError: (e) => toast(errorText(e), { tone: "block" }),
      },
    );

  return (
    <li className={cn("rounded-card border bg-panel p-4 transition-colors", open ? "border-line shadow-raise" : "border-line-soft bg-subtle/60")}>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="rounded-chip bg-subtle px-1.5 py-0.5 text-[11.5px] font-medium text-ink-3">{t(`voice.kind.${p.kind}`)}</span>
        <Confidence value={p.confidence} />
        {p.subject && <CitationChip type={p.subject.type} label={p.subject.label} href={citationHref(p.subject.type, p.subject.id)} className="mx-0" />}
        {!open && (
          <span className={cn("ms-auto inline-flex items-center gap-1 text-[12px] font-medium", p.status === "accepted" ? "text-ok-ink" : "text-ink-4")}>
            {p.status === "accepted" ? <IconCheck size={12} /> : null}
            {p.status === "accepted" ? t(`voice.outcome.${acceptOutcome(p.kind)}`) : t("voice.notThis")}
          </span>
        )}
      </div>
      {open ? (
        <Textarea label={t("voice.suggestionText")} labelHidden value={text} onChange={setText} rows={2} maxRows={6} />
      ) : (
        <p className="m-0 text-[13.5px] leading-[21px] text-ink-2">{p.text}</p>
      )}
      {p.kind === "task" && open && (
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <DateInput label={t("voice.due")} value={due} onChange={setDue} />
          <div className="flex flex-col gap-1">
            <span className="text-[12.5px] font-medium text-ink-3">{t("voice.assignee")}</span>
            <span className="flex h-9 items-center text-[13px] text-ink-2">{p.assignee?.name ?? t("voice.assignToMe")}</span>
          </div>
        </div>
      )}
      {p.status === "rejected" && p.reject_reason && <p className="m-0 mt-1.5 text-[12.5px] text-ink-4">“{p.reject_reason}”</p>}
      <button
        type="button"
        onClick={() => onSeek(p.evidence.start_ms)}
        className="mt-3 flex w-full items-start gap-2 rounded-control border-s-2 border-ai-blue/50 bg-subtle px-3 py-2 text-start text-[12.5px] italic leading-[18px] text-ink-3 hover:bg-hover"
        aria-label={t("voice.playEvidence", { at: clock(p.evidence.start_ms) })}
      >
        <span className="mono shrink-0 not-italic text-ink-4">{clock(p.evidence.start_ms)}</span>
        <span dir="auto">“{p.evidence.quote}”</span>
      </button>
      {open && (
        <div className="mt-3 flex flex-col gap-2">
          {rejecting ? (
            <div className="flex flex-col gap-2 rounded-control bg-subtle p-3">
              <Textarea label={t("voice.rejectReason")} value={reason} onChange={setReason} rows={2} maxLength={500} autoFocus />
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="ghost" onClick={() => setRejecting(false)}>
                  {t("common.cancel")}
                </Button>
                <Button size="sm" variant="secondary" onClick={no} loading={reject.isPending}>
                  {t("voice.rejectConfirm")}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-end gap-2">
              {blocker && <span className="me-auto text-[12px] text-ink-4">{blocker}</span>}
              <Button size="sm" variant="ghost" onClick={() => setRejecting(true)} disabled={!!blocker && blocker !== t("voice.blocked.empty")}>
                {t("voice.reject")}
              </Button>
              <Button size="sm" variant="primary" icon={<IconCheck size={13} />} onClick={save} disabled={!!blocker} loading={accept.isPending}>
                {p.kind === "task" ? t("voice.saveTask") : p.kind === "record_note" ? t("voice.addNote") : t("voice.sendToApprovals")}
              </Button>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function Transcript({ note, position, onSeek, canEdit, aiOn }: { note: VoiceNote; position: number; onSeek: (ms: number) => void; canEdit: boolean; aiOn: boolean }) {
  const t = useT("purser");
  const toast = useToast();
  const errorText = useErrorText();
  const [editVersion, setEditVersion] = useState(note.version);
  const update = useUpdateTranscript(note.id, editVersion);
  const transcribe = useTranscribeVoiceNote(note.id);
  const note$ = useVoiceNote(note.id);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [view, setView] = useState<"original" | "translated">("original");
  const [stale, setStale] = useState(false);
  const tr = note.transcript;
  const active = tr && position > 0 ? segmentAt(tr.segments, position) : -1;

  const save = () =>
    update.mutate(draft, {
      onSuccess: () => {
        setEditing(false);
        toast(t("voice.transcriptSaved"), { tone: "ok" });
      },
      onError: (e) => (isStale(e) ? setStale(true) : toast(errorText(e), { tone: "block" })),
    });

  if (note.status === "transcribing" || transcribe.isPending)
    return (
      <div className="flex flex-col gap-3" role="status">
        <p className="ai-shimmer m-0 text-[13px] font-medium">{t("voice.status.transcribing")}</p>
        <SkeletonText lines={4} />
      </div>
    );

  return (
    <div className="flex flex-col gap-3">
      {editing ? null : !tr ? (
        <div className="flex flex-col items-start gap-3 rounded-card border border-dashed border-line px-4 py-4">
          <p className="m-0 text-[13px] leading-5 text-ink-3">{note.status === "failed" ? (note.failure_reason ?? t("voice.status.failed")) : aiOn ? t("voice.notTranscribed") : t("voice.aiOff")}</p>
          {canEdit && (
            <div className="flex flex-wrap gap-2">
              {aiOn && (
                <Button variant="ai" size="sm" icon={<IconSpark size={13} />} loading={transcribe.isPending} onClick={() => transcribe.mutate(undefined, { onError: (e) => toast(errorText(e), { tone: "block" }) })}>
                  {t("voice.transcribe")}
                </Button>
              )}
              <Button
                size="sm"
                variant="secondary"
                icon={<IconEdit size={13} />}
                onClick={() => {
                  setDraft("");
                  setEditVersion(note.version);
                  setEditing(true);
                }}
              >
                {t("voice.typeIt")}
              </Button>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {tr.edited_by_person ? <span className="rounded-chip bg-subtle px-1.5 py-0.5 text-[11.5px] text-ink-3">{t("voice.editedByPerson")}</span> : <AiLabel>{t("voice.transcribedByAi")}</AiLabel>}
            {tr.translated_text && (
              <Segmented
                size="sm"
                label={t("voice.transcript")}
                value={view}
                onChange={setView}
                items={[
                  { key: "original", label: languageName(note.language) },
                  { key: "translated", label: t("voice.translation") },
                ]}
              />
            )}
            {canEdit && !note.untrusted && !note.archived_at && (
              <Button
                size="sm"
                variant="ghost"
                icon={<IconEdit size={13} />}
                className="ms-auto"
                onClick={() => {
                  setDraft(tr.text);
                  setEditVersion(note.version);
                  setEditing(true);
                }}
              >
                {t("voice.editTranscript")}
              </Button>
            )}
          </div>
          {transcriptTone(tr.confidence) === "warn" && !tr.edited_by_person && (
            <p className="m-0 flex items-center gap-2 rounded-control bg-warn-tint px-3 py-2 text-[12.5px] text-warn-ink">
              <IconAlert size={13} />
              {t("voice.lowConfidence")}
            </p>
          )}
          {view === "translated" && tr.translated_text ? (
            <div>
              <p className="m-0 mb-1 text-[11.5px] text-ink-4">{t("voice.translated", { language: languageName(note.language) })}</p>
              <p dir="auto" className="m-0 text-[14px] leading-[23px] text-ink">
                {tr.translated_text}
              </p>
            </div>
          ) : (
            <p dir="auto" className="m-0 text-[14px] leading-[23px] text-ink">
              {tr.segments.length
                ? tr.segments.map((s, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => onSeek(s.start_ms)}
                      className={cn("me-1 inline rounded-[4px] px-0.5 text-start transition-colors hover:bg-hover", i === active && "bg-highlight text-ink")}
                    >
                      {s.text}
                    </button>
                  ))
                : tr.text}
            </p>
          )}
        </>
      )}
      {editing && (
        <div className="flex flex-col gap-2">
          <Textarea label={t("voice.transcript")} value={draft} onChange={setDraft} rows={5} maxRows={14} autoFocus placeholder={t("voice.typePlaceholder")} />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
              {t("common.cancel")}
            </Button>
            <Button size="sm" variant="primary" onClick={save} loading={update.isPending} disabled={!draft.trim()}>
              {t("voice.saveTranscript")}
            </Button>
          </div>
        </div>
      )}
      <StaleDialog open={stale} onClose={() => setStale(false)} onReload={() => { setEditing(false); void note$.refetch(); }} noun={t("voice.noun")} />
    </div>
  );
}

/** AIA-02 drawer: one voice note, its recording, transcript and what AI understood. */
export function VoiceNoteDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const t = useT("purser");
  const toast = useToast();
  const note = useVoiceNote(id);
  const { data: me } = useMe();
  const perms = me?.permissions ?? [];
  const canWrite = perms.includes("trade:write");
  const ai = useAnyAiFeature("voice_notes");
  const archive = useArchiveVoiceNote(id ?? "");
  const [archiving, setArchiving] = useState(false);
  const [position, setPosition] = useState(0);
  const player = useRef<PlayerHandle>(null);
  const n = note.data;
  const progress = n ? proposalProgress(n.proposals) : null;
  const who = n ? (n.party?.name ?? n.recorded_by?.name ?? t("voice.someone")) : "";

  const canDecide = (p: VoiceProposal, text?: string) => {
    if (!n) return null;
    const b = acceptBlocker(n, p, perms, { text });
    return b ? t(`voice.blocked.${b}`) : null;
  };

  const restore = () => archive.mutate(false, { onSuccess: () => toast(t("voice.restored"), { tone: "ok" }) });

  return (
    <Drawer
      open={!!id}
      onClose={onClose}
      size="md"
      title={n ? t("voice.drawerTitle", { who }) : t("voice.title")}
      description={n ? `${formatDateTime(n.created_at)} · ${t(`voice.origin.${n.origin}`)}${n.language ? ` · ${languageName(n.language)}` : ""}` : undefined}
      actions={
        n && canWrite ? (
          <DropdownMenu
            label={t("voice.actions")}
            trigger={<IconButton label={t("voice.actions")} icon={<IconMore size={16} />} />}
            items={[
              n.archived_at
                ? { key: "restore", label: t("voice.restore"), icon: <IconRestore size={14} />, onSelect: restore }
                : { key: "archive", label: t("voice.archive"), icon: <IconArchive size={14} />, onSelect: () => setArchiving(true) },
            ]}
          />
        ) : undefined
      }
    >
      <div data-screen="AIA-02" className="flex flex-col">
        {note.isLoading && (
          <div className="flex flex-col gap-4 p-5">
            <Skeleton className="h-14" />
            <SkeletonText lines={5} />
            <Skeleton className="h-28" />
          </div>
        )}
        {note.error ? <ErrorPanel error={note.error} onRetry={() => void note.refetch()} compact /> : null}
        {n && (
          <>
            {n.archived_at && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-soft bg-subtle px-5 py-3 text-[13px] text-ink-3">
                <span>{t("voice.archivedNote", { date: formatDate(n.archived_at) })}</span>
                {canWrite && (
                  <Button size="sm" variant="secondary" icon={<IconRestore size={13} />} onClick={restore} loading={archive.isPending}>
                    {t("voice.restore")}
                  </Button>
                )}
              </div>
            )}
            {n.untrusted && (
              <div className="flex items-start gap-2.5 border-b border-line-soft bg-warn-tint/60 px-5 py-3 text-[13px] leading-5 text-warn-ink">
                <IconOutside size={14} className="mt-0.5 shrink-0" />
                <span>
                  {t("voice.untrustedNote", { party: n.party?.name ?? who })}{" "}
                  <Link href="/inbox" className="font-medium">
                    {t("voice.openInbox")}
                  </Link>
                </span>
              </div>
            )}
            <DrawerSection title={t("voice.recording")} aside={n.party ? <PartyChip name={n.party.name} country={n.party.country} size="sm" outside /> : n.subject ? <CitationChip type={n.subject.type} label={n.subject.label} href={citationHref(n.subject.type, n.subject.id)} className="mx-0" /> : null}>
              <VoicePlayer ref={player} src={n.audio_url} durationMs={Math.round(Number(n.duration_seconds) * 1000)} onTime={setPosition} label={t("voice.position")} />
            </DrawerSection>
            <DrawerSection title={t("voice.transcript")}>
              <Transcript note={n} position={position} onSeek={(ms) => player.current?.seek(ms)} canEdit={canWrite} aiOn={ai.enabled} />
            </DrawerSection>
            {!n.untrusted && n.proposals.length > 0 && (
              <DrawerSection
                title={
                  <span className="inline-flex items-center gap-2">
                    <IconSpark size={13} className="text-ai-blue" />
                    {t("voice.readBack")}
                  </span>
                }
                aside={progress && <span className="text-[12px] text-ink-4 tabular-nums">{t("voice.progress", { decided: progress.decided, total: progress.total })}</span>}
              >
                <ul className="m-0 flex list-none flex-col gap-3 p-0">
                  {n.proposals.map((p) => (
                    <ProposalCard key={p.id} note={n} p={p} onSeek={(ms) => player.current?.seek(ms)} canDecide={canDecide} />
                  ))}
                </ul>
                <p className="m-0 mt-3 text-[12px] leading-[18px] text-ink-4">{t("voice.neverAutomatic")}</p>
              </DrawerSection>
            )}
            <p className="m-0 px-5 py-4 text-[12px] text-ink-4">
              {n.billed_minutes ? t("voice.billed", { minutes: n.billed_minutes }) : t("voice.notBilledYet", { minutes: billedMinutes(n.duration_seconds) })}
            </p>
          </>
        )}
      </div>
      {n && (
        <ArchiveDialog
          open={archiving}
          onClose={() => setArchiving(false)}
          noun={t("voice.noun")}
          label={t("voice.drawerTitle", { who })}
          onConfirm={() => archive.mutateAsync(true)}
          dependentHref={(d, ref) => (d.subject_type === "task" ? `/tasks?id=${encodeURIComponent(ref)}` : undefined)}
        />
      )}
    </Drawer>
  );
}
