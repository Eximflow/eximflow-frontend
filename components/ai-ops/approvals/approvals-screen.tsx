"use client";

// AI-02 Approvals "Waiting for you" (Approvals 2.0, plan §6.4) · AI-03 detail · AI-04 reject · AI-05 phone (< 900 px).
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { isApiError } from "@/lib/api/core/errors";
import { useAiEnabled } from "@/lib/api/me";
import {
  useApproval,
  useApprovalLimits,
  useApprovalQueue,
  useApprove,
  useBatchApprove,
  useReject,
  useUndoApproval,
  type Approval,
  type ApprovalTab,
} from "@/lib/api/approvals";
import { approveBlock, changedEdits, groupQueue, limitRefusal, matchesSearch, messageOf, nextAfterRemoval, partitionBatch, risksOf, stepSelection, validateEdits, type QueueGroupBy } from "@/lib/api/approvals/logic";
import { useAutomations } from "@/lib/api/automations";
import { APPROVAL_TABS, type RejectReasonCode } from "@/lib/api/autonomy/catalogue";
import { useErrorText } from "@/lib/i18n/errors";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/cn";
import { PageHeader } from "@/components/shell/panel";
import { useShortcut } from "@/components/shell/shortcuts";
import { usePaletteAction } from "@/components/shell/palette-actions";
import { ErrorPanel, ListSearch, useMediaQuery } from "@/components/patterns";
import { Button, ButtonLink, Callout, Dialog, DialogBody, Drawer, EmptyState, Segmented, useToast } from "@/components/ui";
import { IconAlert, IconCheck, IconHistory } from "@/components/ui/icons";
import { useActor, useAiT, usePeople } from "../shared";
import { ApprovalDetail, DetailSkeleton } from "./approval-detail";
import { BatchDialog, RejectDialog } from "./dialogs";
import { SwipeCard } from "./phone-queue";
import { draftFrom, type MessageDraft } from "./preview";
import { QueueGroups, QueueSkeleton, UndoTray, type RecentDecision } from "./queue-list";

type View = "waiting" | "history";

function setParams(patch: Record<string, string | null>) {
  const url = new URL(window.location.href);
  for (const [k, v] of Object.entries(patch)) {
    if (v === null || v === "") url.searchParams.delete(k);
    else url.searchParams.set(k, v);
  }
  window.history.replaceState(null, "", url.pathname + url.search);
}

export function ApprovalsScreen() {
  const { t, tx } = useAiT();
  const params = useSearchParams();
  const urlId = params.get("id");
  const tab = (APPROVAL_TABS as readonly string[]).includes(params.get("tab") ?? "") ? (params.get("tab") as ApprovalTab) : "all";
  const view: View = params.get("view") === "history" ? "history" : "waiting";
  const ai = useAiEnabled();
  const aiOn = ai.enabled;
  const groupBy: QueueGroupBy = aiOn && params.get("group") !== "urgency" ? "desk" : "urgency";
  const [q, setQ] = useState(params.get("q") ?? "");
  const phone = useMediaQuery("(max-width: 899px)");
  const now = useNow(30_000);
  const toast = useToast();
  const errorText = useErrorText();
  const actor = useActor();
  const people = usePeople();
  const limits = useApprovalLimits(actor.permissions.includes("settings:manage") || actor.permissions.includes("finance:read"));
  const automations = useAutomations(aiOn);

  const queue = useApprovalQueue({ tab: view === "history" ? "all" : tab, status: view === "history" ? "all" : "pending" });
  const items = useMemo(() => (view === "history" ? queue.items.filter((a) => a.status !== "pending") : queue.items), [queue.items, view]);
  const visible = useMemo(() => items.filter((a) => matchesSearch(a, q)), [items, q]);
  const [skipped, setSkipped] = useState<string[]>([]);
  const groups = useMemo(() => (view === "history" ? [] : groupQueue(visible, groupBy, now)), [visible, groupBy, now, view]);
  const order = useMemo(() => {
    const ids = view === "history" ? visible.map((a) => a.id) : groups.flatMap((g) => g.items.map((a) => a.id));
    if (!phone) return ids;
    return [...ids.filter((id) => !skipped.includes(id)), ...ids.filter((id) => skipped.includes(id))];
  }, [groups, visible, view, phone, skipped]);
  const byId = useMemo(() => new Map(items.map((a) => [a.id, a])), [items]);

  const [selectedId, setSelectedId] = useState<string | null>(urlId);
  const inList = selectedId ? byId.get(selectedId) : undefined;
  const single = useApproval(selectedId && !inList ? selectedId : null);
  const fallbackId = !phone && !urlId ? (order[0] ?? null) : null;
  const effectiveId = selectedId ?? fallbackId;
  const selected: Approval | undefined = (effectiveId ? byId.get(effectiveId) : undefined) ?? (selectedId ? single.data : undefined);
  const notFound = !!selectedId && !inList && isApiError(single.error, "not_found");

  const [editing, setEditing] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, MessageDraft>>({});
  const [allow, setAllow] = useState<Record<string, boolean>>({});
  const [rejecting, setRejecting] = useState<Approval | null>(null);
  const [rejectError, setRejectError] = useState<string | null>(null);
  const [batchOpen, setBatchOpen] = useState(false);
  const [confirming, setConfirming] = useState<Approval | null>(null);
  const [phoneOpen, setPhoneOpen] = useState(!!urlId);
  const [recent, setRecent] = useState<RecentDecision[]>([]);

  const approve = useApprove();
  const reject = useReject();
  const batch = useBatchApprove(actor.id);
  const undo = useUndoApproval();

  const select = useCallback((id: string | null) => {
    setEditing(false);
    setSelectedId(id);
    setParams({ id });
  }, []);

  const pushRecent = (a: Approval) => setRecent((r) => [...r.filter((x) => x.approval.id !== a.id), { approval: a, at: Date.now() }]);
  const dismissRecent = useCallback((id: string) => setRecent((r) => r.filter((x) => x.approval.id !== id)), []);

  const limitFor = (a: Approval) => limitRefusal(a, { role: actor.role, limit: actor.limit }, limits.data ?? null);

  const doApprove = async (a: Approval, opts: { fromSwipe?: boolean } = {}) => {
    if (a.status !== "pending" || approve.isPending) return;
    const msg = messageOf(a.payload);
    let edits = null;
    if (editing && msg && !opts.fromSwipe) {
      const d = drafts[a.id];
      edits = d ? changedEdits(msg, d) : null;
      const errs = validateEdits(a.action_type, edits);
      if (errs.length) {
        toast(tx(`approvals.editErrors.${errs[0]}`), { tone: "block" });
        return;
      }
    }
    const next = nextAfterRemoval(order, a.id);
    if (!phone) select(next);
    else setPhoneOpen(false);
    try {
      const done = await approve.mutateAsync({ approval: a, body: { edits, allow_similar: !!allow[a.id] } });
      pushRecent(done);
      if (allow[a.id]) toast(t("approvals.allowSimilarDone", { name: a.recipient.party_name ?? "" }), { tone: "ok" });
    } catch (err) {
      toast(errorText(err), { tone: "block" });
      if (!phone) select(a.id);
    }
  };

  const doReject = async (reason: string, code: RejectReasonCode | null) => {
    const a = rejecting;
    if (!a) return;
    setRejectError(null);
    try {
      const done = await reject.mutateAsync({ approval: a, reason, reasonCode: code });
      setRejecting(null);
      pushRecent(done);
      if (phone) setPhoneOpen(false);
      else select(nextAfterRemoval(order, a.id));
    } catch (err) {
      if (isApiError(err, "validation")) setRejectError(errorText(err));
      else {
        setRejecting(null);
        toast(errorText(err), { tone: "block" });
      }
    }
  };

  const doUndo = async (a: Approval) => {
    if (!a.outbox_item_id) return;
    try {
      const res = await undo.mutateAsync(a.outbox_item_id);
      setRecent((r) => r.map((x) => (x.approval.id === a.id ? { ...x, undone: true, at: Date.now() } : x)));
      toast(t("approvals.undo.restored"), { tone: "info" });
      void res;
    } catch (err) {
      toast(isApiError(err, "conflict") ? t("approvals.undo.tooLate") : errorText(err), { tone: "block" });
    }
  };

  const pending = view === "waiting";
  const changedDrafts = useMemo(
    () => new Set(visible.filter((a) => drafts[a.id] && changedEdits(messageOf(a.payload), drafts[a.id])).map((a) => a.id)),
    [visible, drafts],
  );
  const { eligible, excluded } = useMemo(() => {
    const parts = partitionBatch(pending ? visible : [], now);
    parts.eligible = parts.eligible.filter((approval) => {
      if (!changedDrafts.has(approval.id)) return true;
      parts.excluded.push({ approval, reason: "needs_edit" });
      return false;
    });
    return parts;
  }, [visible, now, pending, changedDrafts]);
  const canDecide = actor.permissions.includes("approvals:decide");

  const doBatch = async () => {
    const list = eligible;
    try {
      const res = await batch.mutateAsync(list);
      setBatchOpen(false);
      const ok = res.filter((r) => r.ok);
      ok.forEach((r) => r.approval && pushRecent(r.approval));
      const unknown = res.find((r) => r.unknown);
      if (unknown) toast(errorText(unknown.error), { tone: "warn" });
      else toast(t("approvals.batch.result", { ok: ok.length, failed: res.length - ok.length }), { tone: res.length === ok.length ? "ok" : "warn" });
      if (selected && list.some((a) => a.id === selected.id)) select(null);
    } catch (err) {
      toast(errorText(err), { tone: "block" });
    }
  };

  const approvable = (a: Approval | undefined): a is Approval => {
    if (!a) return false;
    const b = approveBlock(a, { now: Date.now(), permissions: actor.permissions, limit: limitFor(a) });
    if (b === "scan_findings" && editing) return true; // the server re-scans the edited text
    if (b) toast(tx(`approvals.blocks.${b}`), { tone: "warn" });
    return !b;
  };

  // Keyboard (J/K/A/E/R, ⌘↵): only while nothing modal is open.
  const blocked = !!rejecting || batchOpen || !!confirming;
  // A / E / R decide the selected item, so they fire only while focus is in the queue (not on a detail-pane button).
  const inQueue = () => !!document.activeElement?.closest("[data-queue-scroll]");
  const move = (dir: 1 | -1) => {
    const id = stepSelection(order, effectiveId, dir);
    if (id) select(id);
  };
  const toggleEdit = () => {
    if (!selected || selected.status !== "pending" || !messageOf(selected.payload)) return;
    setEditing((e) => {
      const next = !e;
      if (next) requestAnimationFrame(() => document.getElementById("approval-edit-body")?.focus());
      return next;
    });
  };
  useShortcut({ id: "approvals-next", keys: "j", group: "approvals", label: tx("approvals.keyboard.next"), run: () => !blocked && move(1) });
  useShortcut({ id: "approvals-prev", keys: "k", group: "approvals", label: tx("approvals.keyboard.previous"), run: () => !blocked && move(-1) });
  useShortcut({ id: "approvals-approve", keys: "a", group: "approvals", label: tx("approvals.keyboard.approve"), run: () => !blocked && inQueue() && approvable(selected) && void doApprove(selected) });
  useShortcut({ id: "approvals-approve-mod", keys: "mod+enter", group: "approvals", allowInInput: true, label: tx("approvals.keyboard.approve"), run: () => !blocked && approvable(selected) && void doApprove(selected) });
  useShortcut({ id: "approvals-edit", keys: "e", group: "approvals", label: tx("approvals.keyboard.edit"), run: () => !blocked && inQueue() && canDecide && toggleEdit() });
  useShortcut({
    id: "approvals-reject",
    keys: "r",
    group: "approvals",
    label: tx("approvals.keyboard.reject"),
    run: () => !blocked && inQueue() && canDecide && selected?.status === "pending" && setRejecting(selected),
  });
  usePaletteAction(
    pending && canDecide && eligible.length > 0
      ? { id: "approvals-batch", label: t("approvals.batch.action", { count: eligible.length }), keywords: t("approvals.batch.keywords"), icon: "approvals", run: () => setBatchOpen(true) }
      : null,
  );

  // Keep the URL's id when it changes (deep links from push notifications and other screens).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the URL is the source of truth for deep links
    setSelectedId(urlId);
    if (urlId) setPhoneOpen(true);
  }, [urlId]);

  const autoToday = aiOn ? (automations.data ?? []).reduce((s, x) => s + x.stats.automatic, 0) : 0;
  const counts = queue.counts;
  const total = counts?.all ?? (queue.query.isSuccess ? items.length : null);

  const detail = (sheet: boolean) =>
    selected ? (
      <ApprovalDetail
        key={selected.id}
        approval={selected}
        actor={actor}
        limits={limits.data ?? null}
        aiOn={aiOn}
        now={now}
        editing={editing}
        draft={drafts[selected.id] ?? null}
        onDraft={(d) => setDrafts((m) => ({ ...m, [selected.id]: d }))}
        onToggleEdit={() => {
          const msg = messageOf(selected.payload);
          if (msg && !drafts[selected.id]) setDrafts((m) => ({ ...m, [selected.id]: draftFrom(msg) }));
          toggleEdit();
        }}
        allowSimilar={!!allow[selected.id]}
        onAllowSimilar={(v) => setAllow((m) => ({ ...m, [selected.id]: v }))}
        onApprove={() => void doApprove(selected)}
        onReject={() => setRejecting(selected)}
        onSkip={sheet ? undefined : () => move(1)}
        onUndo={() => void doUndo(selected)}
        approving={approve.isPending}
        personName={people}
        sheet={sheet}
        headingId="approval-title"
      />
    ) : null;

  const tabs = (
    <Segmented
      label={t("approvals.tabsLabel")}
      value={tab}
      onChange={(k) => {
        setParams({ tab: k === "all" ? null : k });
        select(null);
      }}
      items={APPROVAL_TABS.map((k) => ({ key: k, label: tx(`tabs.${k}`), count: counts ? counts[k] : undefined }))}
      size="sm"
      className="max-md:flex-nowrap max-md:overflow-x-auto max-md:[&>button]:shrink-0 max-md:[&>button]:whitespace-nowrap"
    />
  );

  const headerActions = (
    <>
      {pending && canDecide && eligible.length > 0 && (
        <Button variant="secondary" onClick={() => setBatchOpen(true)} icon={<IconCheck size={13} />} data-testid="batch-approve">
          {t("approvals.batch.action", { count: eligible.length })}
        </Button>
      )}
      <ButtonLink href={view === "history" ? "/approvals" : "/approvals?view=history"} variant="ghost" icon={<IconHistory size={13} />}>
        {view === "history" ? t("approvals.backToWaiting") : t("approvals.history")}
      </ButtonLink>
    </>
  );

  const empty = (
    <EmptyState title={view === "history" ? t("approvals.historyEmpty") : q ? t("approvals.noMatches") : t("approvals.empty")} drawing="inbox" compact={phone}>
      {view === "waiting" && !q && t("approvals.emptyHint")}
    </EmptyState>
  );

  const meta =
    total === null ? null : view === "history" ? t("approvals.historyMeta") : aiOn ? t("approvals.meta", { count: total, auto: autoToday }) : t("approvals.count", { count: total });

  /* ------------------------------------------------------------------ phone (AI-05) */
  if (phone) {
    const cards = order.map((id) => byId.get(id)!).filter(Boolean);
    return (
      <div data-screen="AI-05" className="flex flex-col">
        <PageHeader title={view === "history" ? t("approvals.historyTitle") : t("approvals.title")} meta={meta} actions={headerActions} />
        <div className="sticky top-14 z-10 flex flex-col gap-2 border-b border-hairline bg-panel/90 px-4 py-2.5 backdrop-blur">
          {view === "waiting" && tabs}
          <ListSearch value={q} onChange={(v) => setQ(v)} placeholder={t("approvals.search")} className="w-full" />
        </div>
        {!aiOn && <AiOffNote />}
        <div className="px-4 py-3">
          {queue.query.isLoading ? (
            <QueueSkeleton rows={4} />
          ) : queue.query.error ? (
            <ErrorPanel error={queue.query.error} onRetry={() => queue.query.refetch()} />
          ) : !cards.length ? (
            empty
          ) : (
            <ul className="m-0 flex list-none flex-col gap-3 p-0" aria-label={t("approvals.title")}>
              {cards.map((a) => (
                <SwipeCard
                  key={a.id}
                  a={a}
                  now={now}
                  aiOn={aiOn}
                  limit={limitFor(a)}
                  canDecide={canDecide && a.status === "pending"}
                  hasDraft={changedDrafts.has(a.id)}
                  onOpen={() => {
                    select(a.id);
                    if (changedDrafts.has(a.id)) setEditing(true);
                    setPhoneOpen(true);
                  }}
                  onApprove={() => void doApprove(a, { fromSwipe: true })}
                  onConfirm={() => setConfirming(a)}
                  onSkip={() => setSkipped((s) => [...s.filter((x) => x !== a.id), a.id])}
                />
              ))}
            </ul>
          )}
          {queue.hasMore && (
            <Button variant="ghost" onClick={() => queue.loadMore()} loading={queue.isLoadingMore} className="mt-3 h-11 w-full">
              {t("approvals.loadMore")}
            </Button>
          )}
        </div>
        <Drawer open={phoneOpen && !!selectedId && !rejecting} onClose={() => {
          setPhoneOpen(false);
          select(null);
        }} title={t("approvals.detailTitle")}>
          {notFound ? <NotFoundNote /> : selected ? detail(true) : <DetailSkeleton />}
        </Drawer>
        <Dialog
          open={!!confirming}
          onClose={() => setConfirming(null)}
          title={t("approvals.swipe.confirm")}
          description={confirming?.summary}
          footer={
            <>
              <Button variant="ghost" className="h-11" onClick={() => setConfirming(null)}>
                {t("approvals.rejectDialog.cancel")}
              </Button>
              <Button
                variant="primary"
                className="h-11"
                icon={<IconCheck size={13} />}
                onClick={() => {
                  const a = confirming;
                  setConfirming(null);
                  if (a) void doApprove(a, { fromSwipe: true });
                }}
              >
                {t("approvals.approve.confirmShort")}
              </Button>
            </>
          }
        >
          {confirming && (
            <DialogBody>
              <ConfirmRisks a={confirming} limit={limitFor(confirming)} />
            </DialogBody>
          )}
        </Dialog>
        <RejectDialog approval={rejecting} open={!!rejecting} onClose={() => setRejecting(null)} onReject={(r, c) => void doReject(r, c)} busy={reject.isPending} error={rejectError} />
        <BatchDialog open={batchOpen} onClose={() => setBatchOpen(false)} eligible={eligible} excluded={excluded} onConfirm={() => void doBatch()} busy={batch.isPending} />
        <UndoTray items={recent} onUndo={(a) => void doUndo(a)} onDismiss={dismissRecent} onOpen={(id) => select(id)} />
      </div>
    );
  }

  /* ------------------------------------------------------------------ desktop (AI-02 + AI-03) */
  return (
    <div data-screen="AI-02" className="flex min-h-0 flex-1 flex-col">
      <PageHeader title={view === "history" ? t("approvals.historyTitle") : t("approvals.title")} meta={meta} actions={headerActions} />
      {!aiOn && <AiOffNote />}
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(320px,400px)_minmax(0,1fr)] ultra:grid-cols-[440px_minmax(0,1fr)]">
        <aside aria-label={t("approvals.queueLabel")} className="sticky top-14 flex h-[calc(var(--dvh)-64px)] flex-col self-start border-e border-hairline">
          <div className="flex flex-col gap-2 border-b border-hairline px-4 py-3">
            {view === "waiting" && tabs}
            <div className="flex items-center gap-2">
              <ListSearch value={q} onChange={(v) => {
                setQ(v);
                setParams({ q: v || null });
              }} placeholder={t("approvals.search")} className="min-w-0 flex-1" />
              {aiOn && view === "waiting" && (
                <Segmented
                  label={t("approvals.groupByLabel")}
                  size="sm"
                  value={groupBy}
                  onChange={(g) => setParams({ group: g === "desk" ? null : g })}
                  items={[
                    { key: "desk", label: t("approvals.groupBy.deskShort") },
                    { key: "urgency", label: t("approvals.groupBy.urgencyShort") },
                  ]}
                />
              )}
            </div>
          </div>
          <div className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain" data-testid="approval-queue" data-queue-scroll>
            {queue.query.isLoading ? (
              <QueueSkeleton />
            ) : queue.query.error ? (
              <ErrorPanel error={queue.query.error} onRetry={() => queue.query.refetch()} compact />
            ) : !visible.length ? (
              <div className="px-4 py-10">{empty}</div>
            ) : view === "history" ? (
              <QueueGroups groups={[{ key: "none", items: visible, urgency: "none" }]} by="urgency" selectedId={effectiveId} onSelect={select} now={now} aiOn={aiOn} />
            ) : (
              <QueueGroups groups={groups} by={groupBy} selectedId={effectiveId} onSelect={select} now={now} aiOn={aiOn} />
            )}
            {queue.hasMore && (
              <div className="p-3">
                <Button variant="ghost" onClick={() => queue.loadMore()} loading={queue.isLoadingMore} className="w-full">
                  {t("approvals.loadMore")}
                </Button>
              </div>
            )}
          </div>
          <UndoTray inline items={recent} onUndo={(a) => void doUndo(a)} onDismiss={dismissRecent} onOpen={(id) => select(id)} />
          <div className="hidden items-center gap-3 border-t border-hairline px-4 py-2 text-[11.5px] text-ink-4 shell:flex">
            <KeyHint k="J" label={t("approvals.keyboard.next")} />
            <KeyHint k="K" label={t("approvals.keyboard.previous")} />
            <KeyHint k="A" label={t("approvals.keyboard.approve")} />
            <KeyHint k="E" label={t("approvals.keyboard.edit")} />
            <KeyHint k="R" label={t("approvals.keyboard.reject")} />
          </div>
        </aside>
        <section
          aria-label={t("approvals.detailTitle")}
          className="flex min-w-0 flex-col"
          onKeyDown={(e: KeyboardEvent) => {
            if (e.key === "Escape" && editing) {
              e.preventDefault();
              setEditing(false);
            }
          }}
        >
          <div className="mx-auto flex w-full max-w-[880px] flex-1 flex-col">
            {notFound ? <NotFoundNote /> : selected ? detail(false) : queue.query.isLoading || (selectedId && single.isLoading) ? <DetailSkeleton /> : <div className="p-10">{empty}</div>}
          </div>
        </section>
      </div>
      <RejectDialog approval={rejecting} open={!!rejecting} onClose={() => setRejecting(null)} onReject={(r, c) => void doReject(r, c)} busy={reject.isPending} error={rejectError} />
      <BatchDialog open={batchOpen} onClose={() => setBatchOpen(false)} eligible={eligible} excluded={excluded} onConfirm={() => void doBatch()} busy={batch.isPending} />
    </div>
  );
}

function KeyHint({ k, label }: { k: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      <kbd className="mono inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[5px] border border-line bg-panel px-1 text-[11px] text-ink-3">{k}</kbd>
      {label}
    </span>
  );
}

function NotFoundNote() {
  const { t } = useAiT();
  return (
    <div className="p-6">
      <Callout tone="warn" title={t("approvals.notFoundTitle")}>
        {t("approvals.notFoundBody")}
      </Callout>
    </div>
  );
}

function AiOffNote() {
  const { t } = useAiT();
  return (
    <div className="border-b border-hairline px-4 py-2.5 md:px-6">
      <p className="m-0 flex items-center gap-2 text-[12.5px] text-ink-3">
        <IconAlert size={13} className="shrink-0 text-ink-4" />
        {t("approvals.aiOffNote")}
      </p>
    </div>
  );
}

function ConfirmRisks({ a, limit }: { a: Approval; limit: ReturnType<typeof limitRefusal> }) {
  const { txOr } = useAiT();
  const risks = risksOf(a, { limit });
  if (!risks.length) return null;
  return (
    <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
      {risks.map((r) => (
        <li key={r.key} className={cn("flex items-center gap-2 text-[13.5px]", r.severity === "block" ? "text-block-ink" : "text-warn-ink")}>
          <IconAlert size={13} />
          {txOr(`risks.${r.key}`, r.label)}
        </li>
      ))}
    </ul>
  );
}
