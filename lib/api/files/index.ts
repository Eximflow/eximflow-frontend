"use client";

/**
 * Files on any record (W-07): `GET/POST /files?subject_type=&subject_id=`, `POST /file-links` (attach an existing
 * document), `PATCH/DELETE /file-links/{id}` (relabel, remove — the document itself stays).
 */
import { useQuery } from "@tanstack/react-query";
import { DAY, HOUR, defineMockOp, fromNow, getApiMode, hasMockOp, mockError, mockPage, mockResponse } from "@/lib/api/core";
import { useInfiniteOp, useOpMutation } from "@/lib/api/core/hooks";
import type { Subject } from "@/lib/api/core/keys";
import { httpDocumentsApi } from "@/lib/api/documents/http";
import type { Schema } from "@/lib/api/core/typed";
import { demoPerson } from "@/lib/auth/demo-person";

export type FileItem = Schema<"FileRead">;

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const ACCEPTED_TYPES = ["application/pdf", "image/png", "image/jpeg", "image/webp", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"];

// Browsers may report CSV files as Excel or leave the MIME type blank.
export function acceptsAttachment(file: Pick<File, "name" | "type">): boolean {
  return !/\.csv$/i.test(file.name.trim()) && (!file.type || ACCEPTED_TYPES.includes(file.type));
}

// ---------- mock adapter ----------

const store = new Map<string, FileItem[]>();
/** Object URLs of files uploaded in this tab (mock previews). */
const blobs = new Map<string, string>();
let seq = 0;

function file(subject: Subject, name: string, mime: string, size: number, ago: number, extra: Partial<FileItem> = {}): FileItem {
  seq += 1;
  return {
    document_id: `doc_mock_${seq}`,
    link_id: `lnk_mock_${seq}`,
    subject_type: subject.type,
    subject_id: subject.id,
    original_filename: name,
    mime_type: mime,
    size_bytes: size,
    page_count: mime === "application/pdf" ? 2 : null,
    label: null,
    doc_number: null,
    document_type_code: "OTHER",
    status: "approved",
    version: 1,
    is_current: true,
    via: "link",
    linked_at: fromNow(-ago),
    linked_by: demoPerson().id,
    ...extra,
  };
}

/** A domain's own demo files for its subject type (e.g. a party's KYC documents), instead of the generic set. */
export type FilesSeeder = (subject: Subject, make: (name: string, mime: string, size: number, ago: number, extra?: Partial<FileItem>) => FileItem) => FileItem[] | null;
const seeders = new Map<Subject["type"], FilesSeeder>();
export function seedFilesMockFor(type: Subject["type"], seeder: FilesSeeder) {
  seeders.set(type, seeder);
}

function filesOf(subject: Subject): FileItem[] {
  const k = `${subject.type}:${subject.id}`;
  const own = !store.has(k) ? seeders.get(subject.type)?.(subject, (...a) => file(subject, ...a)) : null;
  if (own) store.set(k, own);
  if (!store.has(k))
    store.set(k, [
      file(subject, "buyer-po-88213.pdf", "application/pdf", 182_340, 3 * HOUR, { label: "Buyer purchase order", doc_number: "PO-88213", document_type_code: "PO", via: "document" }),
      file(subject, "proforma-invoice-v2.pdf", "application/pdf", 96_512, 1 * DAY, { label: "Proforma invoice", doc_number: "PI-26-0142", document_type_code: "PI", version: 2, via: "document" }),
      file(subject, "packing-photos.jpg", "image/jpeg", 1_204_880, 2 * DAY, { linked_by: "usr_demo_kwame" }),
      file(subject, "rate-sheet-dec.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", 41_200, 5 * DAY, { label: "Freight rate sheet" }),
    ]);
  return store.get(k)!;
}

function findLink(linkId: string): [string, number] {
  for (const [k, list] of store) {
    const i = list.findIndex((f) => f.link_id === linkId);
    if (i >= 0) return [k, i];
  }
  throw mockError(404, "File not found");
}

if (!hasMockOp("list_files"))
  defineMockOp("list_files", ({ query }) => mockResponse(mockPage(filesOf({ type: query!.subject_type, id: query!.subject_id }), { cursor: query?.cursor, limit: query?.limit ?? 50 })));

if (!hasMockOp("upload_file"))
  defineMockOp("upload_file", ({ form }) => {
    const f = form?.get("file");
    const subject = { type: String(form?.get("subject_type")) as Subject["type"], id: String(form?.get("subject_id")) };
    if (!(f instanceof Blob)) throw mockError(422, "Choose a file to upload", undefined, "Validation failed");
    if (f.size > MAX_FILE_BYTES) throw mockError(413, "This file is larger than 25 MB.");
    const name = (f as File).name ?? "upload";
    const list = filesOf(subject);
    // Same name again = a new version of that document.
    const prev = list.find((x) => x.original_filename === name && x.is_current);
    const item = file(subject, name, f.type || "application/octet-stream", f.size, 0, {
      label: (form?.get("label") as string) || prev?.label || null,
      version: prev ? prev.version + 1 : 1,
      ...(prev ? { document_id: prev.document_id } : {}),
    });
    if (prev) prev.is_current = false;
    try {
      blobs.set(item.document_id + ":" + item.version, URL.createObjectURL(f));
    } catch {
      /* jsdom */
    }
    store.set(`${subject.type}:${subject.id}`, [item, ...list.filter((x) => x !== prev)]);
    return mockResponse(item);
  });

if (!hasMockOp("link_file"))
  defineMockOp("link_file", ({ body }) => {
    const subject = { type: body!.subject_type, id: body!.subject_id };
    const item = file(subject, `${body!.document_id}.pdf`, "application/pdf", 64_000, 0, { document_id: body!.document_id, label: body!.label ?? null, via: "link" });
    store.set(`${subject.type}:${subject.id}`, [item, ...filesOf(subject)]);
    return mockResponse(item);
  });

if (!hasMockOp("update_file_link"))
  defineMockOp("update_file_link", ({ path, body }) => {
    const [k, i] = findLink(path!.file_link_id);
    const list = store.get(k)!;
    list[i] = { ...list[i], label: body?.label ?? null };
    return mockResponse(list[i]);
  });

if (!hasMockOp("unlink_file"))
  defineMockOp("unlink_file", ({ path }) => {
    const [k, i] = findLink(path!.file_link_id);
    store.get(k)!.splice(i, 1);
    return mockResponse(undefined);
  });

export function resetFilesMock() {
  store.clear();
}

// ---------- hooks ----------

export function useFiles(subject: Subject, enabled = true) {
  return useInfiniteOp("list_files", { query: { subject_type: subject.type, subject_id: subject.id } }, { enabled, limit: 50 });
}

export function useUploadFile() {
  return useOpMutation("upload_file", { invalidate: ["files"] });
}

export function useUpdateFileLink() {
  return useOpMutation("update_file_link", { invalidate: ["files"] });
}

export function useUnlinkFile() {
  return useOpMutation("unlink_file", { invalidate: ["files"] });
}

export function uploadForm(subject: Subject, f: File, label?: string): FormData {
  const form = new FormData();
  form.set("file", f);
  form.set("subject_type", subject.type);
  form.set("subject_id", subject.id);
  if (label) form.set("label", label);
  return form;
}

export type FileSignedUrl = Schema<"SignedUrlRead">;

/**
 * The short-lived signed link for a file: `GET /documents/{id}/download` (the documents http adapter, imported directly so the documents mock registry stays unloaded).
 * The mock answers the same `{ url, expires_at }` shape: the object URL of a file uploaded in this tab, or
 * `about:blank` for seeded demo files.
 */
export async function fileSignedUrl(item: FileItem): Promise<FileSignedUrl> {
  if (getApiMode() === "mock") {
    return { url: blobs.get(item.document_id + ":" + item.version) ?? "about:blank", expires_at: new Date(Date.now() + 5 * 60_000).toISOString() };
  }
  return httpDocumentsApi.download(item.document_id);
}

/**
 * The link to save a file from: the browser navigates to the signed URL. The backend signs it as an attachment with
 * the file's name, and storage needs no CORS for a navigation. Null when there is nothing to download.
 */
export async function fileDownloadUrl(item: FileItem): Promise<string | null> {
  try {
    const signed = await fileSignedUrl(item);
    return !signed.url || signed.url === "about:blank" ? null : signed.url;
  } catch {
    return null;
  }
}

export interface FilePreviewSource {
  /** Shown inline (an object URL); null when the file can't be read here. */
  src: string | null;
  /** Revoke `src` when the preview closes (only object URLs made by the preview). */
  revoke: boolean;
  /** The signed link, for an "Open file" link when `src` is null. */
  openUrl: string | null;
  /** When the signed link stops working (epoch ms). */
  expiresAt: number;
}

const PREVIEW_MAX_AGE = 10 * 60_000;
const PREVIEW_MARGIN = 30_000;

/**
 * What the preview shows. The file is read from the signed link where storage allows a cross-origin read; where it
 * doesn't, `src` is null and the caller offers `openUrl` as a link (an iframe on an attachment URL would start a
 * download instead of showing the file).
 */
export async function fileObjectUrl(item: FileItem): Promise<FilePreviewSource | null> {
  let signed: FileSignedUrl;
  try {
    signed = await fileSignedUrl(item);
  } catch {
    return null;
  }
  if (!signed.url || signed.url === "about:blank") return null;
  const expiresAt = Date.parse(signed.expires_at) || Date.now() + PREVIEW_MAX_AGE;
  if (signed.url.startsWith("blob:")) return { src: signed.url, revoke: false, openUrl: signed.url, expiresAt };
  try {
    const res = await fetch(signed.url);
    if (res.ok) return { src: URL.createObjectURL(await res.blob()), revoke: true, openUrl: signed.url, expiresAt };
  } catch {
    /* storage refuses a cross-origin read: fall back to a link */
  }
  return { src: null, revoke: false, openUrl: signed.url, expiresAt };
}

/** Fresh for 10 minutes, but never past the signed link's expiry (minus a margin). */
export function previewStaleTime(data: FilePreviewSource | null | undefined, now = Date.now()): number {
  if (!data) return 0;
  return Math.max(0, Math.min(PREVIEW_MAX_AGE, data.expiresAt - now - PREVIEW_MARGIN));
}

export function useFilePreview(item: FileItem | null) {
  return useQuery({
    queryKey: ["files", "preview", item?.document_id, item?.version],
    enabled: !!item,
    staleTime: (q) => previewStaleTime(q.state.data),
    // Object URLs are revoked when the preview closes, so a reopened preview must read the file again.
    gcTime: 0,
    queryFn: () => (item ? fileObjectUrl(item) : null),
  });
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
