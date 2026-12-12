"use client";

// RLS-05 Extension or write-off request — ask the bank for more time, or to write off / reduce an unrealised amount.
import Link from "next/link";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { DataTable, DateText, ListPage, NotStated, useListState, type FilterField, type TableColumn } from "@/components/patterns";
import { subjectHref } from "@/components/shell/subject-links";
import { Banner, useToast } from "@/components/ui";
import { REQUEST_TRANSITIONS, useDraftRealisationRequestLetter, useRealisationRequests, type RealisationRequest, type RealisationRequestStatus } from "@/lib/api/proceeds";
import { packTerm } from "@/lib/packs";
import { Amount, ProceedsTabs, StatusPill, useHomePack, useMoneyAccess, useProceedsT, useSetParams, useUrlFlag, useFittedColumns } from "../shared";
import { NoScheme } from "./realisation-screen";
import { DecideRequestDialog, NewRequestDialog, RequestWarnings, SendRequestDialog, isWaitingForApproval, useAllowedRequestKinds, useRequestError } from "./request-dialogs";

const STATUSES: RealisationRequestStatus[] = ["draft", "sent", "approved", "rejected", "withdrawn"];
const tone = (r: RealisationRequest) => (r.status === "approved" ? "ok" : r.status === "rejected" ? "block" : r.status === "sent" || isWaitingForApproval(r) ? "info" : r.status === "draft" ? "warn" : "neutral");

export function RequestsScreen() {
  const t = useProceedsT();
  const pack = useHomePack();
  if (!pack.loading && !pack.realises) return <NoScheme screen="RLS-05" title={t("request.title")} />;
  return <Requests />;
}

function Requests() {
  const t = useProceedsT();
  useBreadcrumb(t("request.title"));
  const pack = useHomePack();
  const { canWrite } = useMoneyAccess();
  const [creating] = useUrlFlag("new");
  const [preselect] = useUrlFlag("realisation");
  const [initialKind] = useUrlFlag("kind");
  const [openedId] = useUrlFlag("id"); // #353: the Countdown lands here on the request it opened or created
  const setParams = useSetParams();
  const router = useRouter();
  const toast = useToast();
  const requestError = useRequestError();
  const { kinds, loading: rulesLoading } = useAllowedRequestKinds();
  const draftLetter = useDraftRealisationRequestLetter();
  const [deciding, setDeciding] = useState<{ r: RealisationRequest; to: RealisationRequestStatus } | null>(null);
  const [sending, setSending] = useState<RealisationRequest | null>(null);
  const noRules = !rulesLoading && kinds.length === 0;
  const canRaise = canWrite && kinds.length > 0;

  async function draft(r: RealisationRequest) {
    try {
      const done = await draftLetter.mutateAsync({ id: r.id });
      toast(t("request.letterDrafted", { ref: done.ref }), { tone: "ok" });
      const href = subjectHref("document", done.letter_document_id);
      if (href) router.push(href);
    } catch (e) {
      toast(requestError(e).text, { tone: "block" });
    }
  }
  const q = useRealisationRequests();
  const declaration = packTerm(pack.code, "exportDeclaration", pack.pack);

  const fields = useMemo<FilterField<RealisationRequest>[]>(
    () => [
      { id: "status", label: t("request.statusLabel"), type: "enum", options: STATUSES.map((s) => ({ value: s, label: t(`request.status.${s}`) })), value: (r) => r.status },
      { id: "kind", label: t("request.kindLabel"), type: "enum", options: (["extension", "write_off", "reduction"] as const).map((k) => ({ value: k, label: t(`request.kind.${k}`) })), value: (r) => r.kind },
    ],
    [t],
  );
  const list = useListState<RealisationRequest>({ page: "realisation-requests", fields, defaults: { sort: [{ id: "created_at", desc: true }] } });
  const rows = useMemo(() => list.apply((q.data?.items ?? []).filter((r) => !openedId || r.id === openedId), { search: (r) => [r.ref, r.reason, ...r.declaration_refs].join(" ") }), [list, q.data, openedId]);

  const columns = useMemo<TableColumn<RealisationRequest>[]>(
    () => [
      { id: "ref", header: t("request.ref"), kind: "ref", width: 140, hideable: false, value: (r) => r.ref, cell: (r) => <span className="mono text-[12.5px] font-medium">{r.ref}</span>, card: "title" },
      { id: "kind", header: t("request.kindLabel"), value: (r) => r.kind, cell: (r) => t(`request.kind.${r.kind}`), card: "subtitle" },
      { id: "declarations", header: declaration, value: (r) => r.declaration_refs.join(", "), cell: (r) => (r.declaration_refs.length ? <span className="mono text-[12px] text-ink-3">{r.declaration_refs.join(", ")}</span> : <NotStated />), card: "hidden" },
      {
        id: "asked",
        header: t("request.asked"),
        value: (r) => r.requested_date ?? r.amount,
        cell: (r) => (r.kind === "extension" ? <DateText value={r.requested_date} /> : <Amount amount={r.amount} currency={r.currency} />),
        card: "meta",
      },
      { id: "warnings", header: t("request.warningsLabel"), value: (r) => r.warnings.map((w) => w.label).join(", "), cell: (r) => (r.warnings.length ? <RequestWarnings warnings={r.warnings} /> : <NotStated />), card: "meta" },
      { id: "created_at", header: t("request.createdOn"), kind: "date", value: (r) => r.created_at, cell: (r) => <DateText value={r.created_at} />, card: "hidden" },
      { id: "status", header: t("request.statusLabel"), kind: "status", value: (r) => r.status, cell: (r) => <StatusPill tone={tone(r)}>{isWaitingForApproval(r) ? t("request.waiting") : t(`request.status.${r.status}`)}</StatusPill>, card: "badge" },
    ],
    [t, declaration],
  );
  const fitted = useFittedColumns(columns, ["created_at", "declarations"]);

  return (
    <>
      <ListPage
        list={list}
        screen="RLS-05"
        title={t("request.title")}
        noun={t("request.noun")}
        meta={<ProceedsTabs />}
        count={rows.length}
        archivable={false}
        primaryAction={canRaise ? { label: t("request.new"), onClick: () => setParams({ new: "1" }), shortcut: "C" } : null}
        loading={q.isLoading}
        error={q.error}
        onRetry={() => q.refetch()}
        isEmpty={rows.length === 0}
        empty={{ title: t("request.emptyTitle"), body: noRules ? t("request.noRules") : t("request.emptyBody"), primary: canRaise ? { label: t("request.new"), onClick: () => setParams({ new: "1" }) } : null }}
      >
        <div className="flex flex-col gap-3">
          {openedId && (
            <Banner tone="info" action={<Link href="/payments/realisation/requests" className="text-[13px] font-medium text-ink underline underline-offset-2 hover:text-action">{t("realisation.showAll")}</Link>}>
              {t("request.openedOne")}
            </Banner>
          )}
          <Banner tone="info">{noRules ? t("request.noRules") : t("request.letterNote")}</Banner>
          <DataTable
            label={t("request.title")}
            list={list}
            rows={rows}
            columns={fitted}
            getRowId={(r) => r.id}
            sorting="client"
            rowActions={(r) => {
              const waiting = isWaitingForApproval(r);
              return [
                ...(r.letter_document_id ? [{ id: "letter", label: t("request.openLetter"), href: subjectHref("document", r.letter_document_id) ?? "/documents" }] : []),
                ...(canWrite && r.status === "draft" && !waiting ? [{ id: "draft-letter", label: r.letter_document_id ? t("request.redraftLetter") : t("request.draftLetterAction"), onSelect: () => void draft(r) }] : []),
                ...(canWrite && r.status === "draft" && !waiting && r.letter_document_id ? [{ id: "send", label: t("request.sendAction"), onSelect: () => setSending(r) }] : []),
                ...(r.approval_id && waiting ? [{ id: "approval", label: t("request.openApproval"), href: subjectHref("approval", r.approval_id) ?? "/approvals" }] : []),
                ...(canWrite
                  ? REQUEST_TRANSITIONS[r.status]
                      .filter((to) => to !== "sent")
                      .map((to) => ({ id: to, label: t(`request.to.${to}`), tone: to === "withdrawn" ? ("danger" as const) : undefined, onSelect: () => setDeciding({ r, to }) }))
                  : []),
              ];
            }}
            persistKey="money-realisation-requests"
          />
        </div>
      </ListPage>
      <NewRequestDialog open={!!creating && kinds.length > 0} preselect={preselect} initialKind={initialKind} onClose={() => setParams({ new: null, realisation: null, kind: null })} />
      {sending && <SendRequestDialog request={sending} onClose={() => setSending(null)} />}
      {deciding && <DecideRequestDialog request={deciding.r} to={deciding.to} onClose={() => setDeciding(null)} />}
    </>
  );
}
