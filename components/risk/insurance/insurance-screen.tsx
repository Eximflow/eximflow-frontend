"use client";

// INS-01 Insurance policies
import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { usePaletteAction } from "@/components/shell/palette-actions";
import { ArchiveDialog, DataTable, DateText, ErrorPanel, StatusText, type TableColumn } from "@/components/patterns";
import { Button, Callout, DropdownMenu, HiddenForRole, EmptyState, IconButton, MoneyText, PartyChip, Pill, RefChip, Segmented, Select, Skeleton, Switch, Tag, TextInput, useToast } from "@/components/ui";
import { IconArchive, IconEdit, IconMore, IconPlus, IconRefresh, IconSearch } from "@/components/ui/icons";
import { useT } from "@/lib/i18n";
import { usePermission, usePermissions } from "@/lib/permissions";
import { formatDate, formatMoney, formatMoneyCompact } from "@/lib/format";
import { useArchivePolicy, useDeclarations, useRestorePolicy, usePolicies, type DeclarationStatus, type InsuranceDeclaration, type InsurancePolicy } from "@/lib/api/risk";
import { limitTone, remainingCapacity, usagePct } from "@/lib/api/risk/logic";
import { useSetUrlParams, useUrlParam } from "../kit";
import { DeclarationDrawer, declarationTone } from "./declaration-drawer";
import { DeclarationForm } from "./declaration-form";
import { useInsuranceError } from "./errors";
import { PolicyDrawer } from "./policy-drawer";

const STATUS_TONE = { upcoming: "info", active: "ok", expiring: "warn", expired: "neutral" } as const;
const dateLong = (d: string) => formatDate(d, { day: "numeric", month: "short", year: "numeric" });
const KIND_ORDER = { marine_open: 0, credit: 1, marine_single: 2 } as const;
const STATUSES: DeclarationStatus[] = ["draft", "declared", "certified", "cancelled"];

function Fact({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-0.5", wide && "col-span-2")}>
      <dt className="text-[12px] text-ink-4">{label}</dt>
      <dd className="m-0 truncate text-[13.5px] text-ink tabular">{children}</dd>
    </div>
  );
}

function PolicyCard({ p, canManage, canRestore, onEdit, onArchive, onRestore, onDeclare }: { p: InsurancePolicy; canManage: boolean; canRestore: boolean; onEdit: () => void; onArchive: () => void; onRestore: () => void; onDeclare?: () => void }) {
  const t = useT("risk");
  const m = p.marine;
  const c = p.credit;
  const used = usagePct(p);
  const remaining = remainingCapacity(p);
  const muted = p.status === "expired" || !!p.archived_at;
  return (
    <article aria-label={`${t(`insurance.kind.${p.kind}`)} ${p.policy_no}`} className={cn("flex min-w-0 flex-col rounded-card border border-hairline shadow-raise", muted ? "bg-subtle" : "bg-panel")}>
      <header className="flex items-start gap-3 border-b border-hairline px-4 py-3.5">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <Pill>{t(`insurance.kind.${p.kind}`)}</Pill>
            <StatusText tone={STATUS_TONE[p.status]}>{t(`insurance.status.${p.status}`)}</StatusText>
            {p.archived_at && <Pill>{t("insurance.archived")}</Pill>}
          </div>
          <h3 className="m-0 truncate text-[16px] font-semibold text-ink">
            <span className="mono">{p.policy_no}</span>
          </h3>
          <p className="m-0 truncate text-[13px] text-ink-3">
            {p.insurer_name}
            {p.broker_name ? ` · ${t("insurance.via", { broker: p.broker_name })}` : ""}
          </p>
        </div>
        {canRestore && p.archived_at && (
          <Button size="sm" variant="ghost" icon={<IconRefresh size={13} />} onClick={onRestore} aria-label={`${t("insurance.restorePolicy")} ${p.policy_no}`}>
            {t("insurance.restorePolicy")}
          </Button>
        )}
        {canManage && !p.archived_at && (
          <DropdownMenu
            label={t("insurance.policyActions", { no: p.policy_no })}
            trigger={<IconButton label={t("insurance.policyActions", { no: p.policy_no })} icon={<IconMore size={16} />} className="touch:size-11" />}
            items={[
              { key: "edit", label: t("insurance.editPolicy"), icon: <IconEdit size={14} />, onSelect: onEdit },
              { key: "sep", kind: "separator" },
              { key: "archive", label: t("insurance.archivePolicy"), icon: <IconArchive size={14} />, tone: "danger", onSelect: onArchive },
            ]}
          />
        )}
      </header>
      <div className="flex flex-1 flex-col gap-4 px-4 py-3.5">
        <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
          <Fact label={t("insurance.period")} wide>
            {dateLong(p.valid_from)} – {dateLong(p.valid_to)}
          </Fact>
          <Fact label={t("insurance.form.currency")}>{p.currency}</Fact>
          {m && (
            <>
              <Fact label={t("insurance.fields.perShipmentLimit")}>{formatMoney(m.per_shipment_limit)}</Fact>
              <Fact label={t("insurance.fields.rate")}>{t("insurance.pct", { value: m.rate_pct })}</Fact>
              <Fact label={t("insurance.fields.deductible")}>{m.deductible.kind === "amount" ? formatMoney({ amount: m.deductible.amount ?? "0", currency: p.currency }) : t("insurance.pctOfInsured", { value: m.deductible.percent ?? "0" })}</Fact>
              <Fact label={t("insurance.fields.uplift")}>{t("insurance.pct", { value: m.uplift_pct })}</Fact>
              <Fact label={t("insurance.declareWithinLabel")}>{m.declare_within_days ? t("insurance.daysAfterDeparture", { count: m.declare_within_days }) : t("insurance.beforeDeparture")}</Fact>
              {m.min_premium && <Fact label={t("insurance.form.minPremium")}>{formatMoney(m.min_premium)}</Fact>}
            </>
          )}
          {c && (
            <>
              <Fact label={t("insurance.fields.insuredPct")}>{t("insurance.pct", { value: c.insured_pct })}</Fact>
              <Fact label={t("insurance.form.maxCreditDays")}>{t("insurance.days", { count: c.max_credit_days })}</Fact>
              <Fact label={t("insurance.form.notificationDays")}>{t("insurance.days", { count: c.notification_days })}</Fact>
              <Fact label={t("insurance.form.waitingDays")}>{t("insurance.days", { count: c.waiting_days })}</Fact>
              <Fact label={t("insurance.fields.discretionaryLimit")}>{c.discretionary_limit ? formatMoney(c.discretionary_limit) : t("insurance.none")}</Fact>
            </>
          )}
        </dl>
        {m && (
          <div className="flex flex-wrap gap-1.5" aria-label={t("insurance.form.clauses")}>
            {m.clauses.map((cl) => (
              <Tag key={cl}>{t(`insurance.clause.${cl}`)}</Tag>
            ))}
            {m.modes.map((mo) => (
              <Tag key={mo}>{t(`insurance.mode.${mo}`)}</Tag>
            ))}
          </div>
        )}
        {m?.annual_limit && used !== null && (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-2 text-[12.5px]">
              <span className="text-ink-3">{t("insurance.usage", { used: Math.round(used) })}</span>
              <span className="tabular shrink-0 whitespace-nowrap text-ink-4" title={`${formatMoney(p.declared_total)} / ${formatMoney(m.annual_limit)}`}>
                {formatMoneyCompact(p.declared_total)} / {formatMoneyCompact(m.annual_limit)}
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-sunken" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(used)} aria-label={t("insurance.usageLabel")}>
              <div className={cn("h-full rounded-full transition-[width] duration-300", used >= 90 ? "bg-block" : used >= 75 ? "bg-warn" : "bg-action")} style={{ width: `${Math.min(100, used)}%` }} />
            </div>
            {remaining && <span className="text-[12px] text-ink-4">{t("insurance.remainingLine", { amount: formatMoney(remaining) })}</span>}
          </div>
        )}
        {c && c.buyer_limits.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <h4 className="eyebrow m-0 text-ink-4">{t("insurance.form.buyerLimits")}</h4>
            <ul className="m-0 flex list-none flex-col divide-y divide-hairline rounded-control border border-hairline p-0">
              {c.buyer_limits.map((b) => (
                <li key={b.id} className="flex items-center gap-3 px-3 py-2">
                  <span className="min-w-0 flex-1">
                    <PartyChip name={b.party_name} country={b.country} size="sm" />
                  </span>
                  <span className="shrink-0 text-[13px] tabular max-sm:hidden">{formatMoney(b.limit)}</span>
                  <StatusText tone={limitTone(b)}>{t(`insurance.limitStatus.${b.status}`)}</StatusText>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline px-4 py-2.5 text-[12.5px] text-ink-4">
        <span>{t("insurance.counts", { declarations: p.declarations_count, claims: p.open_claims_count })}</span>
        {onDeclare && !p.archived_at && p.kind === "marine_open" && p.status !== "expired" && (
          <Button size="sm" variant="ghost" icon={<IconPlus size={13} />} onClick={onDeclare}>
            {t("insurance.declaration.declareShipment")}
          </Button>
        )}
      </footer>
    </article>
  );
}

export function InsuranceScreen() {
  const t = useT("risk");
  const toast = useToast();
  const ie = useInsuranceError();
  // Finance owns insurance: reading needs finance:read, adding and changing needs finance:write.
  const { ready } = usePermissions();
  const canRead = usePermission("finance:read");
  const canManage = usePermission("finance:write");
  const canWrite = canManage;
  const canArchived = usePermission("records:archived");
  const [stale, setStale] = useState(false);
  const [tab, setTab] = useUrlParam("tab");
  const [declOpen, setDeclOpen] = useUrlParam("declaration");
  const setParams = useSetUrlParams();
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<InsurancePolicy | null | "new">(null);
  const [archiving, setArchiving] = useState<InsurancePolicy | null>(null);
  const [declForm, setDeclForm] = useState<{ declaration: InsuranceDeclaration | null; policyId?: string } | null>(null);
  const [q, setQ] = useState("");
  const [policyFilter, setPolicyFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const current = tab === "declarations" ? "declarations" : "policies";

  const policies = usePolicies({ include_archived: showArchived || undefined }, { limit: 100, enabled: canRead });
  const declarations = useDeclarations({ q: q || undefined, policy_id: policyFilter || undefined, status: (statusFilter || undefined) as DeclarationStatus | undefined }, { limit: 200, enabled: canRead });
  const archive = useArchivePolicy();
  const restore = useRestorePolicy();
  const restorePolicy = async (p: InsurancePolicy) => {
    try {
      await restore.mutateAsync({ id: p.id });
      toast(t("insurance.restoredToast", { no: p.policy_no }), { tone: "ok" });
    } catch (err) {
      if (ie.stale(err)) setStale(true);
      toast(ie.text(err), { tone: "block" });
    }
  };
  const sorted = useMemo(() => {
    const rank = (p: InsurancePolicy) => (p.archived_at ? 20 : p.status === "expired" ? 10 : 0) + KIND_ORDER[p.kind];
    return [...policies.items].sort((a, b) => rank(a) - rank(b));
  }, [policies.items]);

  usePaletteAction(canManage ? { id: "insurance-add-policy", label: t("insurance.actions.addPolicy"), icon: "plus", run: () => setEditing("new") } : null);
  usePaletteAction(canWrite ? { id: "insurance-declare", label: t("insurance.declaration.declareShipment"), icon: "plus", run: () => setDeclForm({ declaration: null }) } : null);

  const columns = useMemo<TableColumn<InsuranceDeclaration>[]>(
    () => [
      { id: "ref", header: t("insurance.declaration.ref"), kind: "ref", width: 140, value: (r) => r.ref, cell: (r) => <span className="mono text-[12.5px] text-ink-2">{r.ref}</span>, card: "title", hideable: false },
      { id: "shipment", header: t("claims.col.shipment"), width: 150, value: (r) => r.shipment_ref, cell: (r) => <RefChip value={r.shipment_ref} href={`/shipments/${r.shipment_ref}`} size="sm" />, card: "subtitle" },
      { id: "buyer", header: t("insurance.declaration.buyer"), minWidth: 180, value: (r) => r.buyer_name, cell: (r) => <span className="truncate">{r.buyer_name}</span>, card: "subtitle" },
      { id: "route", header: t("insurance.declaration.route"), width: 200, hidden: true, value: (r) => `${r.origin} → ${r.destination}`, cell: (r) => <span className="truncate text-ink-3">{`${r.origin} → ${r.destination}`}</span>, card: "hidden" },
      { id: "departure", header: t("insurance.declaration.departure"), kind: "date", width: 120, value: (r) => r.departure_date, cell: (r) => <DateText value={r.departure_date} />, card: "meta" },
      { id: "invoice", header: t("insurance.declaration.invoiceValue"), kind: "money", align: "end", width: 140, value: (r) => r.invoice_value.amount, cell: (r) => <MoneyText amount={r.invoice_value.amount} currency={r.invoice_value.currency} />, card: "hidden", hidden: true },
      { id: "insured", header: t("insurance.fields.insuredValue"), kind: "money", align: "end", width: 140, value: (r) => r.insured_value.amount, cell: (r) => <MoneyText amount={r.insured_value.amount} currency={r.insured_value.currency} />, card: "meta" },
      { id: "premium", header: t("insurance.fields.premium"), kind: "money", align: "end", width: 120, value: (r) => r.premium.amount, cell: (r) => <MoneyText amount={r.premium.amount} currency={r.premium.currency} />, card: "hidden" },
      {
        id: "status",
        header: t("claims.col.status"),
        kind: "status",
        width: 168,
        value: (r) => r.status,
        cell: (r) => (
          <span className="flex items-center gap-1.5">
            <StatusText tone={declarationTone(r.status)}>{t(`insurance.declarationStatus.${r.status}`)}</StatusText>
            {r.late && <Pill tone="warn">{t("insurance.lateShort")}</Pill>}
            {r.over_limit_kind && <Pill tone="warn">{t(`insurance.overLimit.${r.over_limit_kind}`)}</Pill>}
          </span>
        ),
        card: "badge",
      },
      { id: "certificate", header: t("insurance.declaration.certificate"), width: 140, value: (r) => r.certificate_no, cell: (r) => <span className="mono text-[12.5px] text-ink-3">{r.certificate_no ?? "—"}</span>, card: "hidden" },
    ],
    [t],
  );

  const addPolicy = canManage ? (
    <Button variant="primary" icon={<IconPlus size={14} />} onClick={() => setEditing("new")}>
      {t("insurance.actions.addPolicy")}
    </Button>
  ) : null;
  const declare = canWrite ? (
    <Button variant="primary" icon={<IconPlus size={14} />} onClick={() => setDeclForm({ declaration: null })}>
      {t("insurance.declaration.declareShipment")}
    </Button>
  ) : null;

  if (!ready || !canRead) {
    // Wait for /me before deciding, so a permitted person never sees the hidden state flash.
    return (
      <div data-screen="INS-01" className="flex min-w-0 flex-col">
        <PageHeader title={t("insurance.title")} meta={t("insurance.subtitle")} />
        <PageBody>
          <div className="flex justify-center rounded-card border border-hairline bg-panel px-6 py-16">{ready ? <HiddenForRole /> : <Skeleton className="h-6 w-40" />}</div>
        </PageBody>
      </div>
    );
  }

  return (
    <div data-screen="INS-01" className="flex min-w-0 flex-col">
      <PageHeader title={t("insurance.title")} meta={t("insurance.subtitle")} actions={current === "policies" ? addPolicy : declare} />
      <PageBody>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Segmented
            label={t("insurance.tabsLabel")}
            value={current}
            onChange={(k) => setTab(k === "policies" ? null : k)}
            items={[
              { key: "policies", label: t("insurance.tabs.policies"), count: policies.items.filter((p) => !p.archived_at).length || undefined },
              { key: "declarations", label: t("insurance.tabs.declarations"), count: declarations.items.length || undefined },
            ]}
          />
          {current === "policies" && canArchived && <Switch size="sm" checked={showArchived} onChange={setShowArchived} label={t("insurance.showArchived")} />}
        </div>
        {stale && (
          <Callout tone="warn">
            <span className="flex flex-wrap items-center gap-3">
              {t("insurance.stalePolicyNote")}
              <Button
                size="sm"
                onClick={async () => {
                  await ie.reload();
                  setStale(false);
                }}
              >
                {t("insurance.reload")}
              </Button>
            </span>
          </Callout>
        )}
        {!canManage && current === "policies" && <p className="m-0 -mt-2 text-[12.5px] text-ink-4">{t("insurance.readOnlyFinance")}</p>}

        {current === "policies" ? (
          policies.query.isLoading ? (
            <div className="grid gap-4 wide:grid-cols-2">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-72" rounded="card" />
              ))}
            </div>
          ) : policies.query.error ? (
            <ErrorPanel error={policies.query.error} onRetry={() => policies.query.refetch()} />
          ) : sorted.length === 0 ? (
            <div className="rounded-card border border-hairline bg-panel">
              <EmptyState title={t("insurance.emptyTitle")} drawing="doc" action={addPolicy}>
                {t("insurance.empty")}
              </EmptyState>
            </div>
          ) : (
            <div className="grid items-start gap-4 wide:grid-cols-2">
              {sorted.map((p) => (
                <PolicyCard key={p.id} p={p} canManage={canManage} canRestore={canArchived} onEdit={() => setEditing(p)} onArchive={() => setArchiving(p)} onRestore={() => void restorePolicy(p)} onDeclare={canWrite ? () => setDeclForm({ declaration: null, policyId: p.id }) : undefined} />
              ))}
            </div>
          )
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-end gap-2">
              <TextInput label={t("insurance.declaration.search")} labelHidden value={q} onChange={setQ} placeholder={t("insurance.declaration.search")} leading={<IconSearch size={14} />} clearable className="min-w-0 flex-1 sm:max-w-xs" />
              <Select label={t("insurance.declaration.policy")} labelHidden value={policyFilter} onChange={setPolicyFilter} options={[{ value: "", label: t("insurance.declaration.allPolicies") }, ...policies.items.filter((p) => p.kind === "marine_open").map((p) => ({ value: p.id, label: p.policy_no }))]} className="w-full sm:w-56" />
              <Select label={t("claims.col.status")} labelHidden value={statusFilter} onChange={setStatusFilter} options={[{ value: "", label: t("insurance.declaration.allStatuses") }, ...STATUSES.map((s) => ({ value: s, label: t(`insurance.declarationStatus.${s}`) }))]} className="w-full sm:w-48" />
            </div>
            {declarations.query.error ? (
              <ErrorPanel error={declarations.query.error} onRetry={() => declarations.query.refetch()} />
            ) : !declarations.query.isLoading && declarations.items.length === 0 ? (
              <div className="rounded-card border border-hairline bg-panel">
                <EmptyState title={t("insurance.declaration.emptyTitle")} drawing="ship" action={declare}>
                  {q || policyFilter || statusFilter ? t("insurance.declaration.emptyFiltered") : t("insurance.declaration.empty")}
                </EmptyState>
              </div>
            ) : (
              <DataTable
                label={t("insurance.tabs.declarations")}
                rows={declarations.items}
                columns={columns}
                getRowId={(r) => r.id}
                sorting="client"
                loading={declarations.query.isLoading}
                onRowOpen={(r) => setDeclOpen(r.id)}
                selectable={false}
                fill={false}
                persistKey="insurance-declarations"
              />
            )}
          </div>
        )}
      </PageBody>
      <PolicyDrawer open={editing !== null} onClose={() => setEditing(null)} policy={editing === "new" ? null : editing} />
      <DeclarationDrawer id={declOpen} onClose={() => setDeclOpen(null)} policies={policies.items} canWrite={canWrite} onEdit={(id) => setDeclForm({ declaration: declarations.items.find((d) => d.id === id) ?? null })} />
      <DeclarationForm open={declForm !== null} onClose={() => setDeclForm(null)} declaration={declForm?.declaration ?? null} initialPolicyId={declForm?.policyId} policies={policies.items} onSaved={(d) => setParams({ tab: "declarations", declaration: d.id })} />
      {archiving && (
        <ArchiveDialog
          open
          onClose={() => setArchiving(null)}
          label={archiving.policy_no}
          noun={t("insurance.policyNoun")}
          onConfirm={async () => {
            try {
              await archive.mutateAsync({ id: archiving.id, version: archiving.version });
            } catch (err) {
              if (ie.stale(err)) {
                // Someone saved first: close the dialog and offer a reload.
                setStale(true);
                setArchiving(null);
              }
              throw ie.present(err);
            }
          }}
          dependentHref={(d) => (d.subject_type === "claim" ? "/claims" : "/settings/insurance?tab=declarations")}
          onDone={() => setArchiving(null)}
        />
      )}
    </div>
  );
}
