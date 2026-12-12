"use client";

/**
 * Comments with @mentions and edit history (W-08): `GET/POST /comments?subject_type=&subject_id=`,
 * `PATCH/DELETE /comments/{id}` (If-Match), `GET /comments/{id}/revisions`. Mentions travel as
 * `mentioned_user_ids`; the body keeps the readable "@Name".
 */
import { HOUR, MIN, DAY, defineMockOp, fromNow, hasMockOp, mockError, mockPage, mockResponse } from "@/lib/api/core";
import { useInfiniteOp, useOp, useOpMutation } from "@/lib/api/core/hooks";
import type { Subject } from "@/lib/api/core/keys";
import type { Schema } from "@/lib/api/core/typed";
import { versionOf } from "@/lib/api/core/etag";
import { demoPerson } from "@/lib/auth/demo-person";

export type Comment = Schema<"CommentRead">;
export type CommentRevision = Schema<"CommentRevisionRead">;
export type Member = Schema<"MemberRead">;

// ---------- members (for mentions) ----------

const members = (): Member[] => {
  const me = demoPerson();
  return [
    { user_id: me.id, membership_id: "mem_1", full_name: me.name, email: me.email, role: me.role, status: "active", approval_limit_amount: null, approval_limit_currency: null },
    { user_id: "usr_demo_arjun", membership_id: "mem_2", full_name: "Arjun Mehta", email: "arjun@demo-exports.example", role: "sales", status: "active", approval_limit_amount: "50000.00", approval_limit_currency: "USD" },
    { user_id: "usr_demo_sofia", membership_id: "mem_3", full_name: "Sofia Lindqvist", email: "sofia@demo-exports.example", role: "operations", status: "active", approval_limit_amount: null, approval_limit_currency: null },
    { user_id: "usr_demo_kwame", membership_id: "mem_4", full_name: "Kwame Mensah", email: "kwame@demo-exports.example", role: "finance", status: "active", approval_limit_amount: "25000.00", approval_limit_currency: "USD" },
    { user_id: "usr_demo_lucia", membership_id: "mem_5", full_name: "Lucía Fernández", email: "lucia@demo-exports.example", role: "purchasing", status: "active", approval_limit_amount: null, approval_limit_currency: null },
  ];
};

// F0-STANDIN: the workspace members mock belongs to the shell/settings domain; registered here only if missing.
if (!hasMockOp("list_members")) defineMockOp("list_members", () => mockResponse(members()));

/** Workspace members (mentions, owners, assignees). */
export function useMembers() {
  return useOp("list_members", undefined, { staleTime: 5 * 60_000 });
}

export function memberName(members: Member[] | undefined, id: string | null | undefined): string | null {
  if (!id) return null;
  return members?.find((m) => m.user_id === id)?.full_name ?? null;
}

// ---------- mock adapter ----------

const store = new Map<string, Comment[]>();
const revisions = new Map<string, CommentRevision[]>();
let seq = 0;

function c(subject: Subject, author: string, body: string, ago: number, mentions: string[] = [], edited = false): Comment {
  seq += 1;
  return { id: `cmt_mock_${seq}`, subject_type: subject.type, subject_id: subject.id, author_id: author, body, mentioned_user_ids: mentions, created_at: fromNow(-ago), edited_at: edited ? fromNow(-ago + 10 * MIN) : null, version: edited ? 2 : 1 };
}

function commentsOf(subject: Subject): Comment[] {
  const k = `${subject.type}:${subject.id}`;
  if (!store.has(k)) {
    const edited = c(subject, "usr_demo_sofia", "Booked on the 14 Dec sailing from Nhava Sheva. @Kwame Mensah can you raise the proforma today?", 5 * HOUR, ["usr_demo_kwame"], true);
    revisions.set(edited.id, [{ id: `rev_${edited.id}`, body: "Booked on the 12 Dec sailing. @Kwame Mensah can you raise the proforma?", created_at: fromNow(-5 * HOUR), edited_by: "usr_demo_sofia", mentioned_user_ids: ["usr_demo_kwame"], replaced_by_version: 2 }]);
    store.set(k, [
      c(subject, "usr_demo_kwame", "Proforma is out. Buyer confirmed the LC opening by Friday.", 40 * MIN),
      edited,
      c(subject, "usr_demo_arjun", "Buyer wants CIF instead of FOB — I updated the terms, margin still above 18%.", 1 * DAY),
    ]);
  }
  return store.get(k)!;
}

function findComment(id: string): [Comment[], number] {
  for (const list of store.values()) {
    const i = list.findIndex((x) => x.id === id);
    if (i >= 0) return [list, i];
  }
  throw mockError(404, "Comment not found");
}

if (!hasMockOp("list_comments"))
  defineMockOp("list_comments", ({ query }) => mockResponse(mockPage([...commentsOf({ type: query!.subject_type, id: query!.subject_id })].sort((a, b) => a.created_at.localeCompare(b.created_at)), { cursor: query?.cursor, limit: query?.limit ?? 50 })));
if (!hasMockOp("create_comment"))
  defineMockOp("create_comment", ({ body }) => {
    if (!body?.body.trim()) throw mockError(422, "Write something first", undefined, "Validation failed");
    const subject = { type: body.subject_type, id: body.subject_id };
    const item = c(subject, demoPerson().id, body.body.trim(), 0, body.mentioned_user_ids ?? []);
    store.set(`${subject.type}:${subject.id}`, [item, ...commentsOf(subject)]);
    return mockResponse(item);
  });
if (!hasMockOp("update_comment"))
  defineMockOp("update_comment", ({ path, body, ifMatch }) => {
    const [list, i] = findComment(path!.comment_id);
    const cur = list[i];
    if (ifMatch && versionOf(ifMatch) !== cur.version) throw mockError(412, "Someone changed this comment after you loaded it.", { current_version: cur.version });
    revisions.set(cur.id, [{ id: `rev_${cur.id}_${cur.version}`, body: cur.body, created_at: cur.edited_at ?? cur.created_at, edited_by: cur.author_id, mentioned_user_ids: cur.mentioned_user_ids, replaced_by_version: cur.version + 1 }, ...(revisions.get(cur.id) ?? [])]);
    list[i] = { ...cur, body: body!.body, mentioned_user_ids: body!.mentioned_user_ids ?? cur.mentioned_user_ids, edited_at: new Date().toISOString(), version: cur.version + 1 };
    return mockResponse(list[i]);
  });
if (!hasMockOp("archive_comment"))
  defineMockOp("archive_comment", ({ path }) => {
    const [list, i] = findComment(path!.comment_id);
    list.splice(i, 1);
    return mockResponse(undefined);
  });
if (!hasMockOp("list_comment_revisions")) defineMockOp("list_comment_revisions", ({ path }) => mockResponse(revisions.get(path!.comment_id) ?? []));

export function resetCommentsMock() {
  store.clear();
  revisions.clear();
}

// ---------- hooks ----------

export function useComments(subject: Subject, enabled = true) {
  return useInfiniteOp("list_comments", { query: { subject_type: subject.type, subject_id: subject.id } }, { enabled, limit: 50 });
}
export const useCreateComment = () => useOpMutation("create_comment", { invalidate: ["comments"] });
export const useUpdateComment = () => useOpMutation("update_comment", { invalidate: ["comments"] });
export const useArchiveComment = () => useOpMutation("archive_comment", { invalidate: ["comments"] });
export function useCommentRevisions(id: string | null) {
  return useOp("list_comment_revisions", { path: { comment_id: id ?? "" } }, { enabled: !!id });
}

/** "@Kwame Mensah can you…" → ids of members mentioned by full name. */
export function mentionsIn(body: string, members: Member[]): string[] {
  return members.filter((m) => body.includes(`@${m.full_name}`)).map((m) => m.user_id);
}

void DAY;
