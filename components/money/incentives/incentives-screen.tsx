"use client";

// INC-01 Incentives — the pack's export incentive programmes per declaration: expected, claimed, sanctioned, received, blockers.
import Link from "next/link";
import { useMemo } from "react";
import { AiLabel } from "@/components/ai";
import { DataTable, DateText, ListPage, NotStated, useListState, type FilterField, type GroupDef, type QuickFilter, type TableColumn } from "@/components/patterns";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { subjectHref } from "@/components/shell/subject-links";
import { Card, EmptyState, IconAlert } from "@/components/ui";
import { claimDeadlineTone, incentiveTotals, useIncentive, useIncentives, type Incentive, type IncentiveStatus } from "@/lib/api/incentives";
import { useAiFeature } from "@/lib/api/me";
import { packTerm } from "@/lib/packs";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/format";
import { Amount, IncentiveTabs, TableMoney, StatusPill, inValues, useHomePack, useMoneyAccess, useProceedsT, useSetParams, useUrlFlag, useWorkspaceDay, useFittedColumns } from "../shared";
import { BlockerFixLink } from "./blocker-fix"; // #366
import { NewClaimDialog, UpdateClaimDialog, ClaimSource, claimTone } from "./claim-dialogs";

const STATUSES: IncentiveStatus[] = ["eligible", "blocked", "claimed", "sanctioned", "received", "rejected", "expired"];

export function IncentivesScreen() {
  const t = useProceedsT();
  const pack = useHomePack();
  if (!pack.loading && pack.programmes.length === 0)
    return (
      <div data-screen="INC-01" className="flex min-w-0 flex-col">
        <PageHeader title={t("incentive.title")} />
        <PageBody width="narrow">
          <EmptyState drawing="doc" title={t("incentive.noProgrammesTitle")}>
            {t("incentive.noProgrammes")}
          </EmptyState>
        </PageBody>
      </div>
    );
  return <Claims />;
}

function Claims() {
  const t = useProceedsT();
  const pack = useHomePack();
  const { canWrite } = useMoneyAccess();
  const { today } = useWorkspaceDay();
  const collections = useAiFeature("collections");
  const [openId, setOpenId] = useUrlFlag("id");
  const [creating] = useUrlFlag("new");
  const setParams = useSetParams();
  const declaration = packTerm(pack.code, "exportDeclaration", pack.pack);

  const fields = useMemo<FilterField<Incentive>[]>(
    () => [
      { id: "status", label: t("incentive.statusLabel"), type: "enum", options: STATUSES.map((s) => ({ value: s, label: t(`incentive.status.${s}`) })), value: (r) => r.status },
      { id: "programme", label: t("incentive.programme"), type: "enum", options: pack.programmes.map((p) => ({ value: p.code, label: p.name })), value: (r) => r.programme_code },
      { id: "claim_deadline", label: t("incentive.claimDeadline"), type: "date", value: (r) => r.claim_deadline },
    ],
    [t, pack.programmes],
  );
  const quick = useMemo<QuickFilter[]>(
    () => [
      { id: "blocked", label: t("incentive.status.blocked"), clauses: [{ field: "status", op: "in", values: ["blocked"] }] },
      { id: "ready", label: t("incentive.status.eligible"), clauses: [{ field: "status", op: "in", values: ["eligible"] }] },
      { id: "waiting", label: t("incentive.quick.waiting"), clauses: [{ field: "status", op: "in", values: ["claimed", "sanctioned"] }] },
      { id: "received", label: t("incentive.status.received"), clauses: [{ field: "status", op: "in", values: ["received"] }] },
    ],
    [t],
  );
  const groups = useMemo<GroupDef<Incentive>[]>(
    () => [
      { id: "programme", label: t("incentive.programme"), value: (r) => r.programme_code, labelOf: (_k, r) => r?.programme_name ?? "" },
      { id: "status", label: t("incentive.statusLabel"), value: (r) => r.status, labelOf: (k) => t(`incentive.status.${k as IncentiveStatus}`), order: STATUSES },
    ],
    [t],
  );
  const list = useListState<Incentive>({ page: "incentives", fields, quickFilters: quick, defaults: { sort: [{ id: "claim_deadline", desc: false }] } });
  const q = useIncentives({ status: inValues(list.clauses, "status") as IncentiveStatus[] | undefined, programme: inValues(list.clauses, "programme")?.[0], limit: 100 });
  const rows = useMemo(() => list.apply(q.items, { search: (r) => [r.declaration_ref, r.programme_name, r.scrip_ref].join(" ") }), [list, q.items]);
  const all = useIncentives({ limit: 200 });
  const totals = useMemo(() => incentiveTotals(all.items), [all.items]);
  const visible = all.items[0]?.amounts_visible ?? true;
  const listed = q.items.find((c) => c.id === openId) ?? all.items.find((c) => c.id === openId);
  const linked = useIncentive(!listed && all.query.isSuccess && q.query.isSuccess ? openId : null);
  const selected = listed ?? (linked.data?.id === openId ? linked.data : null);

  const columns = useMemo<TableColumn<Incentive>[]>(
    () => [
      {
        id: "declaration",
        header: declaration,
        kind: "ref",
        width: 150,
        hideable: false,
        value: (r) => r.declaration_ref,
        cell: (r) =>
          r.declaration_ref ? (
            <span className="flex flex-col leading-tight">
              <span className="mono text-[12.5px] font-medium">{r.declaration_ref}</span>
              {r.declaration_date && <span className="text-[11.5px] text-ink-4">{formatDate(r.declaration_date)}</span>}
            </span>
          ) : (
            <NotStated />
          ),
        card: "title",
      },
      { id: "programme", header: t("incentive.programme"), width: 140, value: (r) => r.programme_name, cell: (r) => <span className="font-medium">{r.programme_name}</span>, card: "subtitle" },
      { id: "shipment", header: t("incentive.shipment"), value: (r) => r.shipment_id, cell: (r) => <Link className="hit-y text-[12.5px] text-action hover:underline" href={`/shipments/${r.shipment_id}`}>{t("incentive.openShipment")}</Link>, hidden: true, card: "hidden" },
      { id: "expected", width: 140, header: t("incentive.expected"), kind: "money", money: (r) => (r.expected_amount && r.currency && r.amounts_visible ? { amount: r.expected_amount, currency: r.currency } : null), cell: (r) => <TableMoney amount={r.expected_amount} currency={r.currency} visible={r.amounts_visible} />, sum: true, card: "meta" },
      {
        id: "claimed",
        width: 170,
        header: t("incentive.claimed"),
        kind: "money",
        money: (r) => (r.claimed_amount && r.currency && r.amounts_visible ? { amount: r.claimed_amount, currency: r.currency } : null),
        cell: (r) => (
          <span className="flex flex-col leading-tight">
            <TableMoney amount={r.claimed_amount} currency={r.currency} visible={r.amounts_visible} />
            <ClaimSource claim={r} />
          </span>
        ),
        sum: true,
        card: "subtitle",
      },
      { id: "received", width: 140, header: t("incentive.received"), kind: "money", money: (r) => (r.received_amount && r.currency && r.amounts_visible ? { amount: r.received_amount, currency: r.currency } : null), cell: (r) => <TableMoney amount={r.received_amount} currency={r.currency} visible={r.amounts_visible} />, sum: true, card: "hidden" },
      { id: "scrip", header: t("incentive.scrip"), value: (r) => r.scrip_ref, cell: (r) => (r.scrip_ref ? <span className="mono text-[12px] text-ink-3">{r.scrip_ref}</span> : <span className="text-ink-5">—</span>), hidden: true, card: "hidden" },
      {
        id: "claim_deadline",
        header: t("incentive.claimDeadline"),
        kind: "date",
        value: (r) => r.claim_deadline,
        cell: (r) => {
          const tone = claimDeadlineTone(r, today);
          return <DateText value={r.claim_deadline} className={cn(tone === "block" && "font-medium text-block-ink", tone === "warn" && "font-medium text-warn-ink")} />;
        },
        card: "subtitle",
      },
      { id: "status", width: 130, header: t("incentive.statusLabel"), kind: "status", value: (r) => r.status, cell: (r) => <StatusPill tone={claimTone(r.status)}>{t(`incentive.status.${r.status}`)}</StatusPill>, card: "badge" },
      {
        id: "blockers",
        header: t("incentive.blockers"),
        width: 250,
        sortable: false,
        value: (r) => r.blockers.length,
        cell: (r) =>
          r.blockers.length === 0 ? (
            <span className="text-ink-5">—</span>
          ) : r.amendment_approval_id ? (
            <Link
              href={subjectHref("approval", r.amendment_approval_id) ?? "/approvals"}
              title={r.blockers.map((x) => x.message).join("\n")}
              className="hit-y flex min-w-0 items-center gap-1.5 text-[12.5px] font-medium text-warn-ink hover:underline"
              onClick={(e) => e.stopPropagation()}
            >
              {collections.enabled && <AiLabel size="xs">{t("incentive.drafted")}</AiLabel>}
              <span className="truncate">{t("incentive.waitingApproval")}</span>
            </Link>
          ) : (
            <span title={r.blockers.map((x) => x.message).join("\n")} className="flex min-w-0 items-center gap-1.5 text-[12.5px] text-block-ink">
              <IconAlert size={13} className="shrink-0" />
              <span className="truncate">{r.blockers[0].message}</span>
              <BlockerFixLink claim={r} blocker={r.blockers[0]} className="shrink-0" /> {/* #366 */}
              {r.blockers.length > 1 && <span className="shrink-0 text-[11.5px] text-ink-4">{t("incentive.moreBlockers", { count: r.blockers.length - 1 })}</span>}
            </span>
          ),
        card: "hidden",
      },
    ],
    [t, today, declaration, collections.enabled],
  );
  const fitted = useFittedColumns(columns, ["scrip", "shipment", "received", "claim_deadline"]);

  return (
    <>
      <ListPage
        list={list}
        screen="INC-01"
        title={t("incentive.title")}
        noun={t("incentive.noun")}
        meta={<IncentiveTabs />}
        count={rows.length}
        archivable={false}
        primaryAction={canWrite ? { label: t("incentive.new"), onClick: () => setParams({ new: "1" }), shortcut: "C" } : null}
        groupOptions={groups.map((g) => ({ id: g.id, label: g.label }))}
        sortOptions={[
          { id: "claim_deadline", label: t("incentive.claimDeadline") },
          { id: "expected", label: t("incentive.expected") },
        ]}
        loading={q.query.isLoading || pack.loading}
        error={q.query.error ?? (openId && !listed ? linked.error : null)}
        onRetry={() => linked.error && openId ? linked.refetch() : q.query.refetch()}
        isEmpty={rows.length === 0}
        empty={{ title: t("incentive.emptyTitle"), body: t("incentive.emptyBody") }}
      >
        <div className="flex flex-col gap-4">
          {totals.length > 0 && (
            <section aria-label={t("incentive.totals")} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {totals.map((x) => (
                <Card key={`${x.programme_code}-${x.currency}`} className="flex flex-col gap-2 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13.5px] font-semibold">{x.programme_name}</span>
                    {x.blocked > 0 && <StatusPill tone="block">{t("incentive.blockedCount", { count: x.blocked })}</StatusPill>}
                  </div>
                  <dl className="m-0 grid grid-cols-3 gap-2 text-[12px]">
                    {(["due", "claimed", "received"] as const).map((k) => (
                      <div key={k} className="flex min-w-0 flex-col gap-0.5">
                        <dt className="text-ink-4">{t(`incentive.totalsKey.${k}`)}</dt>
                        <dd className="m-0 truncate text-[13px] font-medium">
                          <Amount amount={x[k]} currency={x.currency || null} visible={visible} size="sm" />
                        </dd>
                      </div>
                    ))}
                  </dl>
                </Card>
              ))}
            </section>
          )}
          <DataTable
            label={t("incentive.title")}
            list={list}
            rows={rows}
            columns={fitted}
            getRowId={(r) => r.id}
            groups={groups}
            sorting="client"
            onRowOpen={(r) => setOpenId(r.id)}
            rowActions={(r) => [
              { id: "open", label: canWrite ? t("incentive.update") : t("incentive.view"), onSelect: () => setOpenId(r.id) },
              { id: "shipment", label: t("incentive.openShipment"), href: `/shipments/${r.shipment_id}` },
            ]}
            hasMore={q.hasMore}
            loadingMore={q.isLoadingMore}
            onLoadMore={q.loadMore}
            persistKey="money-incentives"
          />
        </div>
      </ListPage>
      {selected && <UpdateClaimDialog claim={selected} readOnly={!canWrite} onClose={() => setOpenId(null)} />}
      <NewClaimDialog open={!!creating} onClose={() => setParams({ new: null })} />
    </>
  );
}
