"use client";

// DOC-10 Document set
// Put a shipment's documents together for a bank, a buyer, a broker or an insurer: pick them, order them (drag,
// ⌥↑/⌥↓, or the bank's usual order), originals and copies for each, see what the letter of credit still asks for,
// merge into one PDF once every document is final, and send through Approvals (never directly). A set waiting for
// approval or sent can't change; one whose originals are with a courier can't be archived.
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { formatDateTime } from "@/lib/format";
import { ApiError, isApiError } from "@/lib/api/core/errors";
import { usePermission } from "@/lib/permissions";
import { FocusBar, type SaveState } from "@/components/shell/focus-shell";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { ArchiveDialog, ErrorPanel, StatusText } from "@/components/patterns";
import { Button, ButtonLink, Checkbox, Combobox, Dialog, IconButton, NumberInput, Select, TextInput, Textarea, type Option } from "@/components/ui";
import { IconAlert, IconArrowDown, IconArrowUp, IconCheckCircle, IconClose, IconDownload, IconDrag, IconFile, IconLock, IconSend } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import {
  documentsApi, // set reissue
  documentsKeys, // set reissue
  useReissueDocumentSet, // set reissue
  useArchiveDocumentSet,
  useContacts,
  useCreateDocumentSet,
  useDocument,
  useDocumentSet,
  useDocuments,
  useDownloadDocument,
  useMergeDocumentSet,
  useParties,
  useRecordBrief,
  useSendDocumentSet,
  useUpdateDocumentSet,
  type DocumentRead,
  type DocumentSet,
  type DocumentSetItem,
  type DocumentSetPurpose,
  type DocumentSetSendResult,
} from "@/lib/api/documents";
import { lcCoverage, moveItem, notFinal, renumber, setActions, setTotals, suggestedOrder, validateItems } from "@/lib/api/documents/logic";
import { rememberUndo, UndoChip } from "@/components/messages/undo";
import { docTitle, useDocT, useErrorCopy, useTypeNames } from "./shared";
import { OutOfDateBadge, useChangedFieldWords, useOutOfDateFlags } from "./out-of-date"; // set reissue
import { OUT_OF_DATE_VISIBLE, changedFieldLabels } from "@/lib/api/documents/logic"; // set reissue

const PURPOSES: DocumentSetPurpose[] = ["bank_presentation", "buyer", "customs_broker", "insurer", "other"];
const SET_TONE = { draft: "neutral", merged: "info", awaiting_approval: "warn", sent: "ok" } as const;

/** Codes the backend answers set writes with; each has its own sentence in `sets.errors.*`. */
const SET_ERROR_CODES = ["set_document_foreign", "set_item_duplicate", "set_not_merged", "set_has_drafts", "set_item_outdated", "set_item_not_pdf", "set_document_cost_bearing", "set_archived", "set_merge_failed", "pdf_unavailable", "channel_unavailable", "set_sent"] as const;
type SetErrorCode = (typeof SET_ERROR_CODES)[number];
/** Older mock spellings that existing mock tests still pin (follow-up: move the mock to the backend codes). */
const SET_CODE_ALIAS: Record<string, SetErrorCode> = { not_merged: "set_not_merged", documents_not_final: "set_has_drafts" };

/**
 * One sentence for a failed set call: our own words for each code (`set_has_drafts` and friends name the documents
 * the server lists in `document_ids`), else the shared error copy.
 */
function useSetErrorText(label: (documentId: string) => string = () => ""): (e: unknown) => string {
  const t = useDocT();
  const errorText = useErrorCopy();
  return (e) => {
    let raw = isApiError(e) ? e.code : undefined;
    if (raw === "invalid_items") {
      const problems = isApiError(e) && Array.isArray(e.problem.details?.items) ? (e.problem.details.items as { problem?: string }[]) : [];
      raw = problems.some((p) => p.problem === "duplicate") ? "set_item_duplicate" : "set_document_foreign";
    }
    const code = raw ? (SET_CODE_ALIAS[raw] ?? raw) : undefined;
    if (!code || !(SET_ERROR_CODES as readonly string[]).includes(code)) return errorText(e);
    const ids = isApiError(e) && Array.isArray(e.problem.details?.document_ids) ? (e.problem.details.document_ids as string[]) : [];
    const list = ids.map(label).filter(Boolean).join(", ");
    return t(`sets.errors.${code as SetErrorCode}`, { list: list || t("sets.errors.someDocuments") });
  };
}

// set reissue start
/** The refusals a reissue answers with a sentence of their own (the single-document dialog keeps the same list). */
const REISSUE_CODES = new Set(["document_not_issued", "document_superseded", "reissue_not_supported", "reissue_unchanged", "forwarder_required"]);

/** An item whose issued document changed since: the badge and what changed in words (max 6, then "+N more"). */
function ItemOutOfDate({ fields }: { fields: readonly string[] }) {
  const t = useDocT();
  const words = useChangedFieldWords();
  const [all, setAll] = useState(false);
  const listId = useId();
  const labels = useMemo(() => changedFieldLabels(fields, words), [fields, words]);
  const shown = all ? labels : labels.slice(0, OUT_OF_DATE_VISIBLE);
  const hidden = labels.length - shown.length;
  return (
    <div id={listId} data-testid="set-item-out-of-date" className="flex basis-full flex-wrap items-center gap-x-1.5 gap-y-1 text-[12.5px] leading-5 text-ink-2 md:ps-8">
      <OutOfDateBadge />
      {labels.length > 0 && <span className="text-ink-3">{t("outOfDate.changed")}</span>}
      {shown.map((l, i) => (
        <span key={l} className="inline-flex items-center rounded-full bg-panel px-2 ring-1 ring-inset ring-warn-line">
          {l}
          <span className="sr-only">{i < shown.length - 1 ? "," : ""}</span>
        </span>
      ))}
      {hidden > 0 && (
        <button type="button" aria-expanded={false} aria-controls={listId} onClick={() => setAll(true)} className="inline-flex min-h-6 items-center font-medium text-action hover:underline touch:min-h-11">
          {t("outOfDate.more", { count: hidden })}
        </button>
      )}
      {all && labels.length > OUT_OF_DATE_VISIBLE && (
        <button type="button" aria-expanded aria-controls={listId} onClick={() => setAll(false)} className="inline-flex min-h-6 items-center font-medium text-action hover:underline touch:min-h-11">
          {t("outOfDate.fewer")}
        </button>
      )}
    </div>
  );
}

/** Confirm: which documents are redrafted, what is lost, that nothing is sent; the refusal of a failed attempt stays here. */
function ReissueSetDialog({ labels, busy, error, onConfirm, onReload, onClose }: { labels: string[]; busy: boolean; error: { text: string; stale: boolean } | null; onConfirm: () => void; onReload: () => void; onClose: () => void }) {
  const t = useDocT();
  const stale = !!error?.stale;
  // Confirm is replaced by Reload on a stale version: keep focus inside the dialog, on the button that is there now.
  useEffect(() => {
    if (stale) document.querySelector<HTMLElement>("[data-reissue-reload]")?.focus();
  }, [stale]);
  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      dismissible={!busy}
      title={t("sets.reissue.title")}
      description={t("sets.reissue.body", { count: labels.length })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t("common.cancel")}
          </Button>
          {error?.stale ? (
            <Button variant="primary" onClick={onReload} data-reissue-reload="">
              {t("outOfDate.reload")}
            </Button>
          ) : (
            <Button variant="primary" onClick={onConfirm} loading={busy}>
              {t("sets.reissue.confirm")}
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-3 px-5 py-4">
        <ul aria-label={t("sets.reissue.listLabel")} className="m-0 flex list-disc flex-col gap-1 ps-5 text-[13px] text-ink">
          {labels.map((l, i) => (
            <li key={`${i}:${l}`}>{l}</li>
          ))}
        </ul>
        <p className="m-0 text-[12.5px] text-ink-3">{t("sets.reissue.notSent")}</p>
        {error && (
          <p role="alert" className="m-0 flex items-start gap-2 rounded-control border border-block-line bg-block-tint px-3 py-2 text-[13px] text-block-ink">
            <IconAlert size={14} className="mt-0.5 shrink-0" />
            {error.text}
          </p>
        )}
      </div>
    </Dialog>
  );
}
// set reissue end

export function DocumentSetScreen({ id }: { id: string }) {
  const t = useDocT();
  const search = useSearchParams();
  const isNew = id === "new";
  const set = useDocumentSet(isNew ? null : id);
  const shipmentParam = isNew ? search.get("shipment") : (set.data?.shipment_id ?? null);
  const brief = useRecordBrief("shipment", shipmentParam);

  if (!isNew && set.error)
    return (
      <div className="flex min-h-dvh flex-col">
        <FocusBar title={t("sets.screen.title")} doneHref="/documents" />
        <div className="mx-auto w-full max-w-xl p-6">
          <ErrorPanel error={set.error} onRetry={() => set.refetch()} />
        </div>
      </div>
    );
  if ((!isNew && !set.data) || (shipmentParam && !brief.data && !brief.error))
    return (
      <div className="flex min-h-dvh flex-col" aria-busy="true">
        <div className="h-12 border-b border-line bg-panel" />
        <div className="grid flex-1 gap-3 p-3 xl:grid-cols-[320px_minmax(0,1fr)_340px]">
          <span className="skeleton rounded-card" />
          <span className="skeleton min-h-[400px] rounded-card" />
          <span className="skeleton rounded-card max-xl:hidden" />
        </div>
      </div>
    );
  if (!shipmentParam || !brief.data)
    return (
      <div className="flex min-h-dvh flex-col">
        <FocusBar title={t("sets.screen.title")} doneHref="/documents" />
        <p className="m-auto max-w-sm p-6 text-center text-[14px] text-ink-3">{t("sets.screen.needShipment")}</p>
      </div>
    );
  return <SetEditor key={set.data?.id ?? "new"} set={set.data ?? null} shipmentId={brief.data.id} shipmentRef={brief.data.ref} partyName={brief.data.party_name} lcRequired={brief.data.lc_required} />;
}

type Item = DocumentSetItem;

function SetEditor({ set, shipmentId, shipmentRef, partyName, lcRequired }: { set: DocumentSet | null; shipmentId: string; shipmentRef: string; partyName: string | null; lcRequired: string[] | null }) {
  const t = useDocT();
  const router = useRouter();
  const toast = useToast();
  const typeName = useTypeNames();
  const canWrite = usePermission("documents:write");
  const canReadTrade = usePermission("trade:read");
  const { flags } = useOutOfDateFlags(shipmentId, canReadTrade);
  const docs = useDocuments({ shipment_id: shipmentId }, { limit: 100 });
  const create = useCreateDocumentSet();
  const update = useUpdateDocumentSet(set?.id ?? "");
  const merge = useMergeDocumentSet(set?.id ?? "");
  const archiveSet = useArchiveDocumentSet();
  // set reissue start
  const qc = useQueryClient();
  const reissue = useReissueDocumentSet(set?.id ?? "");
  const [reissuing, setReissuing] = useState(false);
  const focusProblem = useRef(false);
  const problemRef = useRef<HTMLParagraphElement>(null);
  const [reissueError, setReissueError] = useState<{ text: string; stale: boolean } | null>(null);
  // The new drafts of the last reissue (by document id), flagged until they are final.
  const [redrafted, setRedrafted] = useState<ReadonlySet<string>>(new Set());
  // set reissue end
  const [partyQ, setPartyQ] = useState("");
  const parties = useParties(partyQ);

  const [name, setName] = useState(set?.name ?? t("sets.screen.defaultName", { ref: shipmentRef }));
  const [purpose, setPurpose] = useState<DocumentSetPurpose>(set?.purpose ?? (lcRequired ? "bank_presentation" : "buyer"));
  const [recipient, setRecipient] = useState(set?.recipient_party_id ?? "");
  const [note, setNote] = useState(set?.note ?? "");
  const [items, setItems] = useState<Item[]>(set?.items ?? []);
  const [dirty, setDirty] = useState(false);
  const [dragging, setDragging] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  // Items changed after the set was merged: the merged file shows the old list until it is merged again.
  const [changedAfterMerge, setChangedAfterMerge] = useState(false);
  // Counts item edits, so a merge that resolves late only clears the flag if nothing was edited while it ran.
  const edits = useRef(0);

  const title = name || t("sets.screen.title");
  useBreadcrumb(title);
  const actions = set ? setActions({ ...set, items }) : { edit: true, merge: false, send: false, archive: false };
  // The backend lets a sent set change (it goes back to draft); only an archived set or one held for approval is locked.
  const canEdit = !set || (!set.archived_at && set.status !== "awaiting_approval");
  const editable = canWrite && canEdit;
  const current = docs.items.filter((d) => d.is_current && !d.archived_at && d.document_type_code !== "OTHER");
  const docById = useMemo(() => new Map(docs.items.map((d) => [d.id, d])), [docs.items]);
  const labelOf = (id: string) => {
    const d = docById.get(id);
    if (d) return docTitle(typeName(d.document_type_code), d);
    const it = set?.items.find((i) => i.document_id === id);
    return it ? docTitle(typeName(it.document_type_code), { doc_number: it.doc_number, original_filename: "" }) : "";
  };
  const errorText = useSetErrorText(labelOf);
  const stale = changedAfterMerge || (!!set && set.status === "draft" && !!set.merged_at) || items.some((i) => i.out_of_date);
  const pending = notFinal(items);
  // Keep unsaved ordering and quantities while a refetch fills in source page counts.
  const totals = setTotals(items.map((it) => ({ ...it, page_count: it.page_count ?? docById.get(it.document_id)?.page_count ?? set?.items.find((s) => s.document_id === it.document_id)?.page_count ?? null })));
  const coverage = lcRequired ? lcCoverage(items, lcRequired) : null;
  const problems = validateItems(items, docs.items, shipmentId);
  const problemOf = (docId: string) => problems.items.find((p) => p.document_id === docId)?.problem;

  // set reissue start
  // The same rule as item changes (`editable`), and a set that was already sent is made anew, not redrafted.
  // The backend flags only issued, current documents out of date (BE #1045), so the flag is the whole rule.
  const dueItems = items.filter((i) => i.out_of_date);
  const canReissue = !!set && editable && set.status !== "sent" && dueItems.length > 0;
  const labelOfItem = (it: Item) => docTitle(typeName(it.document_type_code), { doc_number: it.doc_number, original_filename: docById.get(it.document_id)?.original_filename ?? "" });
  // set reissue end

  const touch = () => {
    edits.current += 1;
    setDirty(true);
  };
  const change = (next: Item[]) => {
    setItems(renumber(next));
    touch();
    // While the merge POST is in flight the set still reads "draft", but the merged file won't include this edit.
    if (set?.status === "merged" || set?.status === "sent" || merge.isPending) setChangedAfterMerge(true);
  };
  const toggle = (d: DocumentRead) => {
    if (!editable) return;
    if (items.some((i) => i.document_id === d.id)) change(items.filter((i) => i.document_id !== d.id));
    else change([...items, { document_id: d.id, document_type_code: d.document_type_code, doc_number: d.doc_number, position: items.length + 1, originals: 1, copies: 0, page_count: d.page_count, final: !!d.locked_at, changed_fields: [], out_of_date: false }]);
  };
  const move = (from: number, to: number) => {
    if (to < 0 || to >= items.length || from === to) return;
    change(moveItem(items, from, to));
  };
  const setCount = (i: number, key: "originals" | "copies", v: string) => change(items.map((x, j) => (j === i ? { ...x, [key]: Math.max(0, Number(v) || 0) } : x)));

  const save = async (): Promise<DocumentSet | null> => {
    setProblem(null);
    const editsAtSave = edits.current;
    if (!name.trim()) {
      setProblem(t("sets.screen.nameRequired"));
      return null;
    }
    const body = { name: name.trim(), purpose, recipient_party_id: recipient || null, note: note.trim() || null, items: items.map((i) => ({ document_id: i.document_id, originals: i.originals, copies: i.copies })) };
    try {
      if (set) {
        const s = await update.mutateAsync({ body, version: set.version });
        // mutateAsync settles after the post-save refetch: an edit made meanwhile stays unsaved.
        if (edits.current === editsAtSave) setDirty(false);
        setSavedAt(Date.now());
        return s;
      }
      const s = await create.mutateAsync({ ...body, shipment_id: shipmentId });
      toast(t("sets.screen.created", { name: s.name }), { tone: "ok" });
      router.replace(`/document-sets/${s.id}`);
      return s;
    } catch (e) {
      setProblem(errorText(e));
      return null;
    }
  };

  const doMerge = async () => {
    const editsAtStart = edits.current;
    let target = set;
    if (dirty) target = await save();
    if (!target) return;
    try {
      await merge.mutateAsync(target.version);
      // mutateAsync settles only after the post-merge refetch; an edit made meanwhile (the cache already shows
      // "merged", so the screen is live) must keep the "changed since the last merge" flag.
      if (edits.current === editsAtStart) setChangedAfterMerge(false);
      toast(t("sets.screen.merged", { name }), { tone: "ok" });
    } catch (e) {
      setProblem(errorText(e));
    }
  };

  // set reissue start
  /** Show the server's set again (after "nothing is out of date" or a stale version); unsaved edits are dropped. */
  const reloadSet = async () => {
    if (!set) return;
    try {
      const fresh = await qc.fetchQuery({ queryKey: documentsKeys.sets.detail(set.id), queryFn: ({ signal }) => documentsApi.documentSet(set.id, { signal }), staleTime: 0 });
      setItems(fresh.items);
      setDirty(false);
    } catch (e) {
      setProblem(errorText(e));
    }
  };

  const doReissue = async () => {
    if (!set) return;
    setReissueError(null);
    // unsaved edits are saved first, so the call sees the same items the person sees (as merge does)
    let target: DocumentSet | null = set;
    if (dirty) target = await save();
    if (!target) {
      setReissuing(false);
      return;
    }
    try {
      const res = await reissue.mutateAsync(target.version);
      setItems(res.document_set.items);
      setRedrafted(new Set(res.reissued.map((r) => r.document_id)));
      setChangedAfterMerge(false);
      setReissuing(false);
      toast(t("sets.reissue.done", { count: res.reissued.length }), { tone: "ok" });
    } catch (e) {
      const code = e instanceof ApiError ? e.code : undefined;
      if (isApiError(e, "precondition_failed")) {
        setReissueError({ text: t("sets.reissue.stale"), stale: true });
      } else if (code === "nothing_out_of_date" || (code === "reissue_unchanged" && !(isApiError(e) && e.problem.details?.document_id))) {
        // set level: nothing to redraft, or every redraft would be identical. Show it on the page, read the set again.
        setReissuing(false);
        setProblem(code === "nothing_out_of_date" ? t("sets.reissue.nothing") : t("sets.reissue.unchanged"));
        focusProblem.current = true;
        await reloadSet();
      } else {
        // a failing item: nothing changed, so the screen stays as it is and the sentence names the document
        const reason = code && REISSUE_CODES.has(code) ? (t as unknown as (k: string) => string)(`outOfDate.errors.${code}`) : errorText(e);
        const failing = isApiError(e) ? e.problem.details?.document_id : undefined;
        const name = typeof failing === "string" ? labelOf(failing) : "";
        setReissueError({ text: name ? t("sets.reissue.itemFailed", { item: name, reason }) : reason, stale: false });
      }
    }
  };
  // set reissue end

  // set reissue: the dialog closed and its trigger is gone, so focus goes to the page alert that says why
  useEffect(() => {
    if (focusProblem.current && problem) {
      focusProblem.current = false;
      problemRef.current?.focus();
    }
  }, [problem]);

  const saveState: SaveState = create.isPending || update.isPending ? { status: "saving" } : dirty ? { status: "dirty" } : savedAt ? { status: "saved", at: savedAt } : { status: "idle" };
  const partyOptions = useMemo<Option[]>(() => (parties.data ?? []).map((p) => ({ value: p.id, label: p.name, hint: p.country ?? undefined })), [parties.data]);
  const selectedParty = set?.recipient_party_id === recipient && set?.recipient_name && !partyOptions.some((o) => o.value === recipient) ? { value: recipient, label: set.recipient_name } : undefined;

  return (
    <div data-screen="DOC-10" className="flex min-h-dvh flex-col xl:h-dvh">
      <FocusBar
        title={title}
        subtitle={[shipmentRef, partyName].filter(Boolean).join(" · ")}
        save={editable ? saveState : undefined}
        doneHref={`/documents?shipment=${shipmentId}`}
        actions={
          editable ? (
            <Button variant="secondary" onClick={() => void save()} loading={create.isPending || update.isPending} disabled={!dirty && !!set} className="max-md:hidden">
              {set ? t("sets.screen.save") : t("sets.screen.create")}
            </Button>
          ) : null
        }
      />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line-soft bg-panel px-4 py-2.5 md:px-5">
        {set ? <StatusText tone={SET_TONE[set.status]}>{t(`sets.status.${set.status}`)}</StatusText> : <StatusText tone="neutral">{t("sets.screen.new")}</StatusText>}
        <span className="text-[13px] text-ink-3 tabular">{totals.pages == null ? `${t("dispatch.totals", { documents: totals.documents, originals: totals.originals, copies: totals.copies })} · ${t("guards.rendering")}` : t("sets.screen.totals", { documents: totals.documents, originals: totals.originals, copies: totals.copies, pages: totals.pages })}</span>
        {set?.merged_at && <span className="text-[12.5px] text-ink-4">{t("sets.screen.mergedAt", { when: formatDateTime(set.merged_at) })}</span>}
        <span className="ms-auto flex flex-wrap items-center gap-2">
          {set && canWrite && actions.archive && (
            <Button variant="ghost" onClick={() => setArchiving(true)}>
              {t("sets.screen.archive")}
            </Button>
          )}
          {set && canWrite && canEdit && (
            <Button variant={set.status === "merged" && !stale && !dirty ? "secondary" : "primary"} onClick={doMerge} loading={merge.isPending || create.isPending || update.isPending} disabled={!items.length || (purpose === "bank_presentation" && pending.length > 0)} title={purpose === "bank_presentation" && pending.length ? t("sets.screen.mergeBlocked", { count: pending.length }) : undefined}>
              {set.status === "merged" && !stale && !dirty ? t("sets.screen.mergeAgain") : t("sets.screen.merge")}
            </Button>
          )}
          {set && canWrite && canEdit && (
            <Button
              variant="primary"
              icon={<IconSend size={14} />}
              onClick={() => setSending(true)}
              disabled={(set.status !== "merged" && set.status !== "sent") || dirty || stale}
              title={(set.status !== "merged" && set.status !== "sent") || dirty || stale ? t("sets.screen.sendNeedsMerge") : undefined}
              aria-label={t("sets.screen.sendTo", { recipient: set.recipient_name ?? t("sets.screen.recipientUnknown") })}
              className="max-w-full"
            >
              <span className="block max-w-[16rem] truncate max-sm:max-w-[10rem]">{t("sets.screen.sendTo", { recipient: set.recipient_name ?? t("sets.screen.recipientUnknown") })}</span>
            </Button>
          )}
          {set?.status === "awaiting_approval" && (
            <ButtonLink href="/approvals" variant="secondary">
              {t("sets.screen.openApproval")}
            </ButtonLink>
          )}
        </span>
      </div>
      {set && !canEdit && (
        <p role="status" className="m-0 flex items-center gap-2 border-b border-warn-line bg-warn-tint px-4 py-2 text-[13px] text-warn-ink md:px-5">
          <IconLock size={13} />
          {set.archived_at ? t("guards.archived") : t("sets.screen.locked")}
        </p>
      )}
      {set && stale && (
        <p role="status" className="m-0 flex items-center gap-2 border-b border-warn-line bg-warn-tint px-4 py-2 text-[13px] text-warn-ink md:px-5">
          <IconAlert size={13} />
          {t("sets.screen.staleMerge")}
        </p>
      )}
      {/* set reissue start */}
      {set && dueItems.length > 0 && (
        <div role="status" data-testid="set-out-of-date" className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-warn-line bg-warn-tint px-4 py-2.5 text-[13px] text-warn-ink md:px-5">
          <IconAlert size={14} className="shrink-0" />
          <span className="min-w-0 flex-1 basis-64 font-medium">{t("sets.reissue.summary", { count: dueItems.length })}</span>
          {canReissue && (
            <Button
              variant="primary"
              onClick={() => {
                setReissueError(null);
                setReissuing(true);
              }}
              className="max-md:min-h-11 max-md:w-full"
            >
              {t("sets.reissue.action")}
            </Button>
          )}
        </div>
      )}
      {/* set reissue end */}
      {problem && (
        <p ref={problemRef} tabIndex={-1} role="alert" className="m-0 flex items-center gap-2 border-b border-block-line bg-block-tint px-4 py-2 text-[13px] text-block-ink md:px-5">
          <IconAlert size={13} />
          {problem}
        </p>
      )}

      <main className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] gap-3 bg-canvas p-3 xl:grid-cols-[minmax(280px,340px)_minmax(0,1fr)_minmax(300px,360px)]">
        <section aria-label={t("sets.screen.available")} className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-card border border-hairline bg-panel shadow-raise">
          <header className="border-b border-line-soft px-4 py-2.5">
            <h2 className="m-0 text-[13.5px] font-semibold">{t("sets.screen.available")}</h2>
            <p className="m-0 text-[12px] text-ink-4">{t("sets.screen.availableHint", { ref: shipmentRef })}</p>
          </header>
          <ul className="m-0 min-h-0 flex-1 list-none overflow-y-auto p-1.5">
            {docs.query.isLoading && [0, 1, 2, 3].map((i) => <li key={i} className="skeleton m-1 h-11 rounded-control" aria-hidden="true" />)}
            {current.map((d) => {
              const on = items.some((i) => i.document_id === d.id);
              return (
                <li key={d.id}>
                  <label className={cn("flex min-h-11 cursor-pointer items-center gap-2.5 rounded-control px-2.5 py-1.5 hover:bg-hover", !editable && "cursor-default opacity-80")}>
                    <Checkbox checked={on} onChange={() => toggle(d)} disabled={!editable} ariaLabel={docTitle(typeName(d.document_type_code), d)} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-ink">{typeName(d.document_type_code)}</span>
                      <span className="mono block truncate text-[11.5px] text-ink-4">{d.doc_number ?? d.original_filename}</span>
                      {flags.has(d.id) && <OutOfDateBadge />}
                    </span>
                    {d.locked_at ? (
                      <span className="inline-flex shrink-0 items-center gap-1 text-[11.5px] text-ok-ink">
                        <IconLock size={11} />
                        {t("sets.screen.final")}
                      </span>
                    ) : (
                      <span className="shrink-0 text-[11.5px] text-warn-ink">{t("sets.screen.draftDoc")}</span>
                    )}
                  </label>
                </li>
              );
            })}
          </ul>
        </section>

        <section aria-label={t("sets.screen.inSet")} className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-card border border-hairline bg-panel shadow-raise">
          <div className="grid gap-3 border-b border-line-soft p-4 md:grid-cols-2">
            <TextInput label={t("sets.screen.name")} value={name} onChange={(v) => (setName(v), touch())} disabled={!editable} />
            <Select label={t("sets.screen.purpose")} value={purpose} onChange={(v) => (setPurpose(v as DocumentSetPurpose), touch())} options={PURPOSES.map((p) => ({ value: p, label: t(`sets.purpose.${p}`) }))} disabled={!editable} />
            <Combobox
              label={t("sets.screen.recipient")}
              value={recipient}
              onChange={(v) => (setRecipient(v), touch())}
              options={partyOptions}
              onQueryChange={setPartyQ}
              serverFiltered
              selectedOption={selectedParty}
              placeholder={t("sets.screen.recipientPlaceholder")}
              disabled={!editable}
              clearable
              className="md:col-span-2"
            />
          </div>
          <div className="flex items-center justify-between gap-2 px-4 pb-1 pt-3">
            <h2 className="m-0 text-[13.5px] font-semibold">{t("sets.screen.inSet")}</h2>
            {editable && items.length > 1 && (
              <Button size="sm" variant="ghost" onClick={() => change(suggestedOrder(items))}>
                {t("sets.screen.bankOrder")}
              </Button>
            )}
          </div>
          {items.length === 0 ? (
            <p className="m-4 rounded-card border border-dashed border-line px-4 py-10 text-center text-[13px] text-ink-4">{t("sets.screen.emptySet")}</p>
          ) : (
            <ol className="m-0 min-h-0 flex-1 list-none overflow-y-auto px-3 pb-3 pt-1" aria-label={t("sets.screen.order")}>
              {items.map((it, i) => {
                const d = docById.get(it.document_id);
                const label = docTitle(typeName(it.document_type_code), { doc_number: it.doc_number, original_filename: d?.original_filename ?? "" });
                const p = problemOf(it.document_id);
                return (
                  <li
                    key={it.document_id}
                    draggable={editable}
                    onDragStart={() => setDragging(i)}
                    onDragOver={(e) => {
                      if (dragging === null) return;
                      e.preventDefault();
                      if (dragging !== i) {
                        move(dragging, i);
                        setDragging(i);
                      }
                    }}
                    onDragEnd={() => setDragging(null)}
                    className={cn("mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-card border bg-panel px-2.5 py-2 transition-shadow", dragging === i ? "border-action shadow-lift" : "border-hairline", p && "border-block-line")}
                  >
                    {editable && <IconDrag size={14} className="shrink-0 cursor-grab text-ink-5 max-md:hidden" aria-hidden="true" />}
                    <span className="mono w-5 shrink-0 text-center text-[12px] text-ink-4 tabular">{it.position}</span>
                    <span
                      className="min-w-0 flex-1 rounded focus-visible:outline-2 focus-visible:outline-action"
                      tabIndex={editable ? 0 : -1}
                      aria-label={t("sets.screen.itemLabel", { label, position: it.position })}
                      onKeyDown={(e) => {
                        if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
                        e.preventDefault();
                        const to = e.key === "ArrowUp" ? i - 1 : i + 1;
                        move(i, to);
                        requestAnimationFrame(() => (document.querySelectorAll<HTMLElement>("[data-set-item]")[to] as HTMLElement | undefined)?.focus());
                      }}
                      data-set-item
                    >
                      <span className="block truncate text-[13px] font-medium text-ink">{label}</span>
                      <span className={cn("block text-[11.5px]", p ? "text-block-ink" : it.final ? "text-ok-ink" : "text-warn-ink")}>{p ? t(`sets.problems.${p}`) : it.final ? t("sets.screen.final") : redrafted.has(it.document_id) ? t("sets.reissue.newDraft") : t("sets.screen.notFinalYet")}</span>
                    </span>
                    <span className="flex items-center gap-2">
                      <NumberInput label={t("sets.screen.originals")} value={String(it.originals)} onChange={(v) => setCount(i, "originals", v)} min="0" max="10" steppers disabled={!editable} className="w-[112px]" />
                      <NumberInput label={t("sets.screen.copies")} value={String(it.copies)} onChange={(v) => setCount(i, "copies", v)} min="0" max="20" steppers disabled={!editable} className="w-[112px]" />
                    </span>
                    {editable && (
                      <span className="flex items-center">
                        <IconButton size="sm" label={t("sets.screen.moveUp")} icon={<IconArrowUp size={13} />} onClick={() => move(i, i - 1)} disabled={i === 0} />
                        <IconButton size="sm" label={t("sets.screen.moveDown")} icon={<IconArrowDown size={13} />} onClick={() => move(i, i + 1)} disabled={i === items.length - 1} />
                        <IconButton size="sm" label={t("sets.screen.remove", { label })} icon={<IconClose size={13} />} onClick={() => change(items.filter((x) => x.document_id !== it.document_id))} />
                      </span>
                    )}
                    {/* Show register warnings on unsaved picks too. Only persisted flags authorize reissue. */}
                    {!it.out_of_date && flags.has(it.document_id) && <OutOfDateBadge />}
                    {it.out_of_date && <ItemOutOfDate fields={it.changed_fields ?? []} />} {/* set reissue */}
                  </li>
                );
              })}
            </ol>
          )}
          {editable && (
            <div className="border-t border-line-soft p-3">
              <Textarea label={t("sets.screen.note")} value={note} onChange={(v) => (setNote(v), touch())} rows={2} />
            </div>
          )}
          {editable && (
            <div className="flex justify-end border-t border-line-soft p-3 md:hidden">
              <Button variant="primary" onClick={() => void save()} loading={create.isPending || update.isPending} disabled={!dirty && !!set}>
                {set ? t("sets.screen.save") : t("sets.screen.create")}
              </Button>
            </div>
          )}
        </section>

        <aside className="flex min-w-0 flex-col gap-3">
          {coverage && (
            <section aria-label={t("sets.screen.coverage")} className="rounded-card border border-hairline bg-panel p-4 shadow-raise">
              <h2 className="m-0 text-[13.5px] font-semibold">{t("sets.screen.coverage")}</h2>
              <p className="m-0 mb-2 text-[12px] text-ink-4">{t("sets.screen.coverageHint")}</p>
              <ul className="m-0 flex list-none flex-col gap-1 p-0">
                {lcRequired!.map((code) => {
                  const ok = coverage.covered.includes(code);
                  return (
                    <li key={code} className="flex items-center gap-2 text-[13px]">
                      {ok ? <IconCheckCircle size={14} className="text-ok" /> : <IconAlert size={14} className="text-warn" />}
                      <span className={ok ? "text-ink-2" : "text-warn-ink"}>{typeName(code)}</span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          <MergedPanel set={set} pending={purpose === "bank_presentation" ? pending.map((x) => docTitle(typeName(docById.get(x)?.document_type_code), docById.get(x) ?? { doc_number: null, original_filename: "" })) : []} dirty={dirty || stale} />
        </aside>
      </main>

      {/* set reissue start */}
      {reissuing && set && canReissue && <ReissueSetDialog labels={dueItems.map(labelOfItem)} busy={reissue.isPending || update.isPending} error={reissueError} onConfirm={() => void doReissue()} onReload={() => void reloadSet().then(() => setReissuing(false))} onClose={() => setReissuing(false)} />}
      {/* set reissue end */}
      {sending && set && <SendSetDialog set={set} defaultParty={set.recipient_party_id ?? recipient} onClose={() => setSending(false)} />}
      {archiving && set && (
        <ArchiveDialog
          open
          onClose={() => setArchiving(false)}
          label={set.name}
          noun={t("sets.screen.noun")}
          onConfirm={async () => {
            await archiveSet.mutateAsync({ id: set.id, version: set.version });
            toast(t("sets.screen.archived", { name: set.name }));
          }}
          onDone={() => router.push(`/documents?shipment=${shipmentId}`)}
          dependentHref={() => `/documents?shipment=${shipmentId}`}
        />
      )}
    </div>
  );
}

function MergedPanel({ set, pending, dirty }: { set: DocumentSet | null; pending: string[]; dirty: boolean }) {
  const t = useDocT();
  const toast = useToast();
  const errorText = useErrorCopy();
  const merged = useDocument(set?.merged_document_id);
  const download = useDownloadDocument();
  return (
    <section aria-label={t("sets.screen.mergedTitle")} className="flex flex-col gap-3 rounded-card border border-hairline bg-panel p-4 shadow-raise">
      <h2 className="m-0 text-[13.5px] font-semibold">{t("sets.screen.mergedTitle")}</h2>
      {set?.merged_document_id && set.status !== "draft" && !dirty ? (
        merged.data ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-3 rounded-control border border-line-soft bg-subtle p-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-control bg-paper text-ink-3 ring-1 ring-hairline">
                <IconFile size={18} />
              </span>
              <span className="min-w-0">
                <span className="mono block truncate text-[12.5px] text-ink">{merged.data.original_filename}</span>
                <span className="block text-[12px] text-ink-4">{merged.data.page_count != null ? t("sets.screen.mergedPages", { count: merged.data.page_count }) : t(merged.data.render_status === "failed" ? "viewer.renderFailed" : "guards.rendering")}</span>
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <ButtonLink size="sm" variant="secondary" href={`/documents/${merged.data.id}`}>
                {t("sets.screen.openMerged")}
              </ButtonLink>
              <Button size="sm" variant="ghost" icon={<IconDownload size={13} />} loading={download.isPending} onClick={() => download.mutate(merged.data!.id, { onSuccess: (s) => window.open(s.url, "_blank", "noopener"), onError: (e) => toast(errorText(e), { tone: "block" }) })}>
                {t("viewer.download")}
              </Button>
            </div>
          </div>
        ) : (
          <span className="skeleton h-16 rounded-control" aria-hidden="true" />
        )
      ) : pending.length ? (
        <div className="flex flex-col gap-1.5 text-[12.5px]">
          <p className="m-0 text-ink-3">{t("sets.screen.finaliseFirst")}</p>
          <ul className="m-0 flex list-disc flex-col gap-0.5 ps-5 text-warn-ink">
            {pending.map((p, i) => (
              <li key={`${i}:${p}`}>{p}</li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="m-0 text-[12.5px] text-ink-4">{set ? t("sets.screen.mergeToSee") : t("sets.screen.saveFirst")}</p>
      )}
      <p className="m-0 text-[12px] leading-[17px] text-ink-4">
        {t("sets.screen.sendNote")}{" "}
        <Link href="/approvals" className="font-medium text-action hover:underline">
          {t("findings.openApprovals")}
        </Link>
      </p>
    </section>
  );
}

function SendSetDialog({ set, defaultParty, onClose }: { set: DocumentSet; defaultParty: string; onClose: () => void }) {
  const t = useDocT();
  const errorText = useSetErrorText();
  const send = useSendDocumentSet(set.id);
  const [q, setQ] = useState("");
  const parties = useParties(q);
  const [party, setParty] = useState(defaultParty);
  const contacts = useContacts(party || null);
  const [picked, setPicked] = useState<string[] | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DocumentSetSendResult | null>(null);
  const [firstContact, setFirstContact] = useState<{ id: string; name: string }[] | null>(null);
  const chosen = picked ?? (contacts.data ?? []).filter((c) => c.is_primary).map((c) => c.id);
  const options = useMemo<Option[]>(() => (parties.data ?? []).map((p) => ({ value: p.id, label: p.name, hint: p.country ?? undefined })), [parties.data]);
  const partyName = options.find((o) => o.value === party)?.label ?? (party === set.recipient_party_id ? set.recipient_name : null);
  const run = async (confirm = false) => {
    setError(null);
    if (!party) return setError(t("findings.recipientRequired"));
    if (chosen.length === 0) return setError(t("sets.screen.contactsRequired"));
    try {
      // Email only: the customer-portal channel isn't available yet.
      const sent = await send.mutateAsync({ recipient_party_id: party, recipient_contact_ids: chosen, channel: "email", note: note.trim() || null, confirm_first_contact: confirm });
      rememberUndo(sent.outbox_item_id, sent.undo_until);
      setFirstContact(null);
      setResult(sent);
    } catch (e) {
      // The backend has never written to these contacts: show who, and send again once the person confirms.
      if (isApiError(e) && e.code === "first_contact_unconfirmed") setFirstContact(((e.problem.details?.contacts as { id: string; name: string }[] | undefined) ?? []).map((c) => ({ id: c.id, name: c.name })));
      else setError(errorText(e));
    }
  };
  if (result) {
    const recipient = result.party_name ?? partyName ?? t("sets.screen.recipientUnknown");
    return (
      <Dialog
        open
        onClose={onClose}
        size="md"
        title={t("sets.screen.sendResultTitle")}
        footer={
          <Button variant="primary" onClick={onClose}>
            {t("sets.screen.sendResultClose")}
          </Button>
        }
      >
        <div role="status" className="flex flex-col gap-2 px-5 py-4 text-[13.5px]">
          <p className="m-0 font-medium text-ink">{t(`sets.sendState.${result.status}`, { recipient, error: result.error ?? t("sets.sendState.failedNoReason") })}</p>
          <p className="m-0 text-ink-3">{t("sets.screen.sendResultRecipient", { recipient })}</p>
          <p className="m-0 text-ink-3">{t("sets.screen.sendResultStatus", { status: result.status_label })}</p>
          <UndoChip outboxItemId={result.outbox_item_id} status={result.status} />
          {result.approval_id && (
            <Link href="/approvals" className="self-start font-medium text-action hover:underline">
              {t("findings.openApprovals")}
            </Link>
          )}
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      title={t("sets.screen.sendTitle", { name: set.name })}
      description={t("sets.screen.sendDescription")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={() => void run()} loading={send.isPending}>
            {t("sets.screen.sendTo", { recipient: partyName ?? t("sets.screen.recipientUnknown") })}
          </Button>
        </>
      }
    >
      <form
        noValidate
        className="flex flex-col gap-4 px-5 py-4"
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        <Combobox label={t("sets.screen.recipient")} value={party} onChange={(v) => (setParty(v), setPicked(null))} options={options} onQueryChange={setQ} serverFiltered selectedOption={party && !options.some((o) => o.value === party) && partyName ? { value: party, label: partyName } : undefined} placeholder={t("sets.screen.recipientPlaceholder")} />
        {party && (
          <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
            <legend className="mb-1 p-0 text-[13px] font-medium text-ink-2">{t("findings.contacts")}</legend>
            {(contacts.data ?? []).map((c) => (
              <Checkbox key={c.id} checked={chosen.includes(c.id)} onChange={(on) => setPicked(on ? [...chosen, c.id] : chosen.filter((x) => x !== c.id))} label={c.name} description={c.email ?? undefined} />
            ))}
            {!contacts.isLoading && (contacts.data ?? []).length === 0 && <p className="m-0 text-[12.5px] text-ink-4">{t("findings.noContacts")}</p>}
          </fieldset>
        )}
        <Select label={t("sets.screen.channel")} value="email" onChange={() => {}} options={[{ value: "email", label: t("sets.screen.channels.email") }]} />
        <Textarea label={t("findings.message")} value={note} onChange={setNote} rows={3} />
        {firstContact && (
          <section role="alertdialog" aria-labelledby="set-first-contact" className="flex flex-col gap-3 rounded-card border border-warn-line bg-warn-tint p-4">
            <div>
              <h3 id="set-first-contact" className="m-0 text-[14px] font-semibold">
                {t("sets.screen.firstContactTitle")}
              </h3>
              <p className="m-0 mt-0.5 text-[13px] text-ink-2">{t("sets.screen.firstContactBody")}</p>
            </div>
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              {firstContact.map((c) => (
                <li key={c.id} className="text-[13.5px] font-medium">
                  {c.name}
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap justify-end gap-2">
              <Button size="sm" variant="secondary" onClick={() => setFirstContact(null)}>
                {t("common.cancel")}
              </Button>
              <Button size="sm" variant="primary" loading={send.isPending} onClick={() => void run(true)}>
                {t("sets.screen.firstContactConfirm")}
              </Button>
            </div>
          </section>
        )}
        {error && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}
