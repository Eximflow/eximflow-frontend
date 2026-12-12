"use client";

// W-08 Comments — notes with @mentions and edit history. ⌘Enter posts; @ opens people to mention.
import { Fragment, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { etagFor } from "@/lib/api/core/etag";
import { errorMessage } from "@/lib/api/core/errors";
import type { Subject } from "@/lib/api/core/keys";
import { useCurrentPerson } from "@/lib/auth/use-current-person";
import { cn } from "@/lib/cn";
import { useToast } from "@/components/ui/toast";
import { touchTarget } from "@/components/ui/styles";
import { mentionsIn, useArchiveComment, useCommentRevisions, useComments, useCreateComment, useMembers, useUpdateComment, memberName, type Comment, type Member } from "@/lib/api/comments";
import { Avatar } from "../_adapters/display";
import { Menu, Popover } from "../_adapters/menu";
import { usePatternsT } from "../i18n";
import { IconMore, IconSend } from "@/components/ui/icons";
import { ErrorPanel } from "../states/states";
import { DateText, formatAbsolute } from "../table/cells";

/** Body with "@Name" of mentioned people highlighted. */
export function CommentBody({ body, members, mentioned }: { body: string; members: Member[]; mentioned: string[] }) {
  const names = members.filter((m) => mentioned.includes(m.user_id)).map((m) => m.full_name);
  if (!names.length) return <>{body}</>;
  const re = new RegExp(`(@(?:${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")}))`, "g");
  const parts = body.split(re);
  return (
    <>
      {parts.map((p, i) =>
        names.some((n) => p === `@${n}`) ? (
          <span key={i} className="rounded-[4px] bg-action-tint px-0.5 font-medium text-action-hover">
            {p}
          </span>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </>
  );
}

/** Text area with @mention suggestions (↑/↓ to choose, Enter or Tab to insert). */
export function MentionInput({
  value,
  onChange,
  onSubmit,
  members,
  placeholder,
  label,
  autoFocus,
  rows = 2,
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  members: Member[];
  placeholder: string;
  label: string;
  autoFocus?: boolean;
  rows?: number;
}) {
  const t = usePatternsT();
  const ref = useRef<HTMLTextAreaElement>(null);
  const [query, setQuery] = useState<{ at: number; text: string } | null>(null);
  const [active, setActive] = useState(0);
  // Caret to restore after inserting a mention: applied before paint, so the next keystroke lands after the name.
  const caret = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (caret.current === null || !ref.current) return;
    ref.current.focus();
    ref.current.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  }, [value]);
  const matches = useMemo(() => (query ? members.filter((m) => m.full_name.toLowerCase().includes(query.text.toLowerCase())).slice(0, 6) : []), [query, members]);

  const detect = (v: string, caret: number) => {
    const before = v.slice(0, caret);
    const m = /(^|\s)@([\p{L}\p{M}.'-]*(?: [\p{L}\p{M}.'-]*)?)$/u.exec(before);
    if (m) {
      setQuery({ at: caret - m[2].length - 1, text: m[2] });
      setActive(0);
    } else setQuery(null);
  };

  const insert = (m: Member) => {
    if (!query) return;
    const at = ref.current?.selectionStart ?? value.length;
    const next = `${value.slice(0, query.at)}@${m.full_name} ${value.slice(at)}`;
    caret.current = query.at + m.full_name.length + 2;
    onChange(next);
    setQuery(null);
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (query && matches.length) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setActive((a) => (a + (e.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        insert(matches[active]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setQuery(null);
        return;
      }
    }
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      onSubmit();
    }
  };

  return (
    <div className="relative">
      <textarea
        ref={ref}
        value={value}
        rows={rows}
        autoFocus={autoFocus}
        onChange={(e) => {
          onChange(e.target.value);
          detect(e.target.value, e.target.selectionStart);
        }}
        onKeyDown={onKey}
        onBlur={() => setTimeout(() => setQuery(null), 120)}
        aria-label={label}
        aria-autocomplete="list"
        placeholder={placeholder}
        className="block w-full resize-none rounded-control border border-control bg-panel px-3 py-2 text-[13.5px] leading-5 text-ink outline-none placeholder:text-ink-4 focus:border-action focus:shadow-[0_0_0_3px_var(--color-action-tint)]"
      />
      {query && matches.length > 0 && (
        <ul id="mention-list" role="listbox" aria-label={t("comments.mention")} className="absolute bottom-full start-0 z-30 mb-1 w-64 overflow-hidden rounded-card border border-line bg-panel p-1 shadow-lift">
          {matches.map((m, i) => (
            <li
              key={m.user_id}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                insert(m);
              }}
              onMouseEnter={() => setActive(i)}
              className={cn("flex min-h-9 cursor-pointer items-center gap-2 rounded-control px-2 text-[13px]", i === active ? "bg-hover" : "")}
            >
              <Avatar name={m.full_name} size={22} />
              <span className="min-w-0 flex-1 truncate">{m.full_name}</span>
              <span className="text-[11.5px] capitalize text-ink-4">{m.role}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Revisions({ comment, members }: { comment: Comment; members: Member[] }) {
  const t = usePatternsT();
  const revs = useCommentRevisions(comment.id);
  return (
    <div className="flex w-[min(340px,calc(100vw-32px))] flex-col gap-2 p-3">
      <h3 className="m-0 text-[12px] font-semibold uppercase tracking-[0.06em] text-ink-4">{t("comments.editHistory")}</h3>
      {revs.isLoading && <span className="text-[12.5px] text-ink-4">{t("common.loading")}</span>}
      {revs.data?.map((r) => (
        <div key={r.id} className="flex flex-col gap-0.5 border-t border-line-soft pt-2 text-[12.5px]">
          <span className="text-ink-4">{t("comments.before", { when: formatAbsolute(r.created_at), who: memberName(members, r.edited_by) ?? "" })}</span>
          <span className="text-ink-2 line-through decoration-ink-6">{r.body}</span>
        </div>
      ))}
    </div>
  );
}

function CommentItem({ c, members, readOnly }: { c: Comment; members: Member[]; readOnly?: boolean }) {
  const t = usePatternsT();
  const toast = useToast();
  const update = useUpdateComment();
  const archive = useArchiveComment();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(c.body);
  const name = memberName(members, c.author_id) ?? t("history.someone");
  const meId = useCurrentPerson()?.id;
  const mine = !!meId && c.author_id === meId;

  const save = () =>
    update.mutate(
      { path: { comment_id: c.id }, body: { body: draft.trim(), mentioned_user_ids: mentionsIn(draft, members) }, ifMatch: etagFor(c.version) },
      { onSuccess: () => setEditing(false), onError: (e) => toast(errorMessage(e), { tone: "block" }) },
    );

  return (
    <li className="group/c flex gap-2.5">
      <Avatar name={name} size={26} className="mt-0.5" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-baseline gap-2 text-[12.5px]">
          <span className="font-medium text-ink">{mine ? `${name} (${t("common.you")})` : name}</span>
          <DateText value={c.created_at} mode="relative" className="text-ink-4" />
          {c.edited_at && (
            <Popover
              label={t("comments.editHistory")}
              trigger={(p) => (
                <button {...p} type="button" className={cn("hit-y text-[12px] text-ink-4 underline decoration-dotted underline-offset-2 hover:text-ink", touchTarget)}>
                  {t("comments.edited")}
                </button>
              )}
            >
              <Revisions comment={c} members={members} />
            </Popover>
          )}
          {mine && !readOnly && !editing && (
            <Menu
              label={t("comments.actions")}
              items={[
                { id: "edit", label: t("comments.edit"), onSelect: () => (setDraft(c.body), setEditing(true)) },
                { id: "delete", label: t("comments.delete"), tone: "danger", onSelect: () => archive.mutate({ path: { comment_id: c.id }, ifMatch: etagFor(c.version) }, { onError: (e) => toast(errorMessage(e), { tone: "block" }) }) },
              ]}
              trigger={(p) => (
                <button {...p} type="button" aria-label={t("comments.actions")} className="ms-auto flex size-6 items-center justify-center rounded text-ink-4 opacity-0 hover:bg-hover group-hover/c:opacity-100 focus-visible:opacity-100 touch:size-11 touch:opacity-100">
                  <IconMore size={14} />
                </button>
              )}
            />
          )}
        </div>
        {editing ? (
          <div className="flex flex-col gap-1.5">
            <MentionInput value={draft} onChange={setDraft} onSubmit={save} members={members} label={t("comments.edit")} placeholder="" autoFocus />
            <div className="flex gap-1.5">
              <button type="button" onClick={save} disabled={!draft.trim() || update.isPending} className="h-8 rounded-control bg-ink px-3 text-[12.5px] font-medium text-on-ink disabled:opacity-50 touch:h-11">
                {t("record.save")}
              </button>
              <button type="button" onClick={() => setEditing(false)} className="h-8 rounded-control px-2.5 text-[12.5px] text-ink-3 hover:bg-hover touch:h-11">
                {t("common.cancel")}
              </button>
            </div>
          </div>
        ) : (
          <p className="m-0 whitespace-pre-wrap break-words text-[13.5px] leading-5 text-ink-2">
            <CommentBody body={c.body} members={members} mentioned={c.mentioned_user_ids} />
          </p>
        )}
      </div>
    </li>
  );
}

export function CommentsPanel({ subject, readOnly, compact, className }: { subject: Subject; readOnly?: boolean; compact?: boolean; className?: string }): ReactNode {
  const t = usePatternsT();
  const toast = useToast();
  const comments = useComments(subject);
  const members = useMembers();
  const create = useCreateComment();
  const [draft, setDraft] = useState("");
  const list = useMemo(() => [...comments.items].sort((a, b) => a.created_at.localeCompare(b.created_at)), [comments.items]);
  const shown = compact ? list.slice(-3) : list;
  const all = members.data ?? [];

  const post = () => {
    const body = draft.trim();
    if (!body) return;
    create.mutate(
      { body: { subject_type: subject.type, subject_id: subject.id, body, mentioned_user_ids: mentionsIn(body, all) } },
      {
        onSuccess: () => setDraft(""),
        onError: (e) => toast(errorMessage(e), { tone: "block" }),
      },
    );
  };

  return (
    <div data-screen="W-08" className={cn("flex flex-col gap-3", className)}>
      {comments.query.error ? (
        <ErrorPanel error={comments.query.error} onRetry={() => comments.query.refetch()} compact />
      ) : comments.query.isLoading ? (
        <span className="h-12 animate-pulse rounded-control bg-canvas" aria-hidden="true" />
      ) : list.length === 0 ? (
        <p className="m-0 text-[13px] text-ink-4">{t("comments.empty")}</p>
      ) : (
        <>
          {compact && list.length > shown.length && <span className="text-[12px] text-ink-4">{t("comments.earlier", { count: list.length - shown.length })}</span>}
          <ul className="m-0 flex list-none flex-col gap-3.5 p-0">
            {shown.map((c) => (
              <CommentItem key={c.id} c={c} members={all} readOnly={readOnly} />
            ))}
          </ul>
        </>
      )}
      {!readOnly && (
        <form noValidate
          className="flex flex-col gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            post();
          }}
        >
          <MentionInput value={draft} onChange={setDraft} onSubmit={post} members={all} label={t("comments.write")} placeholder={t("comments.placeholder")} />
          <div className="flex items-center justify-between">
            <span className="text-[11.5px] text-ink-4 max-md:hidden">{t("comments.hint")}</span>
            <button type="submit" disabled={!draft.trim() || create.isPending} className="ms-auto inline-flex h-8 items-center gap-1.5 rounded-control bg-ink px-3 text-[12.5px] font-medium text-on-ink disabled:opacity-40 touch:h-11">
              <IconSend size={13} />
              {create.isPending ? t("common.saving") : t("comments.post")}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
