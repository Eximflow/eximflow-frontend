"use client";

// SET-10 Master lists: payment terms, and the workspace's own units, package types and places beside the standard lists.
import { useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { componentsProblem, describeTerm, instalments, NEEDS_DAYS, NO_DAYS, remainingPercent, TERM_PRESETS, type PaymentTerm, type TermComponent, type TermKind, type TermTrigger } from "@/lib/api/payment-terms";
import { useArchivePaymentTerm, useCreatePaymentTerm, usePaymentTerms, useUpdatePaymentTerm } from "@/lib/api/payment-terms/hooks";
import { useWorkspace } from "@/lib/api/workspace/hooks";
import { isApiError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { DataTable, DependentsList, MoneyText, type TableColumn } from "@/components/patterns";
import { Button, ConfirmDialog, Drawer, DropdownMenu, EmptyState, NumberInput, Pill, Segmented, Select, Switch, TextInput, Textarea, minorUnits } from "@/components/ui";
import { IconPlus, IconTrash, IconChevronDown } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import { DrawerBody, Panel, ReadOnlyNote, SettingsPage, useHas, useRun, useSettingsT } from "../kit";
import { MasterListTab } from "./master-list-tab";
import { CaseResponseTargets } from "@/components/cases/case-settings"; // #149
import { useT } from "@/lib/i18n"; // #149

const KINDS: TermKind[] = ["advance", "lc_sight", "lc_usance", "dp", "da", "open_account", "milestone"];
const TRIGGERS: TermTrigger[] = ["order", "bl_date", "invoice_date", "sight", "arrival", "delivery"];
type Tab = "terms" | "units" | "packages" | "ports" | "cases"; // #149

const TABS: Tab[] = ["terms", "units", "packages", "ports", "cases"]; // #149
const TAB_KIND = { units: "units", packages: "package_types", ports: "ports" } as const;

export function ListsScreen() {
  const { t } = useSettingsT();
  const casesTab = useT("inbox")("cases.settings.tab"); // #149
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const fromUrl = params.get("list") as Tab | null;
  const tab: Tab = fromUrl && TABS.includes(fromUrl) ? fromUrl : "terms";
  const setTab = (next: Tab) => {
    const sp = new URLSearchParams(params.toString());
    if (next === "terms") sp.delete("list");
    else sp.set("list", next);
    const qs = sp.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
  return (
    <SettingsPage screen="SET-10" title={t("sections.lists.label")} description={t("lists.intro")}>
      <Segmented
        label={t("lists.tabs.label")}
        value={tab}
        onChange={setTab}
        className="self-start max-sm:grid max-sm:w-full max-sm:grid-cols-2 max-sm:[&>button]:justify-center"
        items={[
          { key: "terms", label: t("lists.tabs.terms") },
          { key: "units", label: t("lists.tabs.units") },
          { key: "packages", label: t("lists.tabs.packages") },
          { key: "ports", label: t("lists.tabs.ports") },
          { key: "cases", label: casesTab }, // #149
        ]}
      />
      {tab === "terms" ? <PaymentTerms /> : tab === "cases" ? <CaseResponseTargets /> : <MasterListTab key={tab} kind={TAB_KIND[tab]} />}
    </SettingsPage>
  );
}

function PaymentTerms() {
  const { t } = useSettingsT();
  const has = useHas();
  const canEdit = has("settings:manage") || has("finance:write");
  const [archived, setArchived] = useState(false);
  const q = usePaymentTerms(archived ? { include_archived: true } : {});
  const archive = useArchivePaymentTerm();
  const run = useRun();
  const errorText = useErrorText();
  const [editing, setEditing] = useState<PaymentTerm | { preset: TermComponent[]; name: string } | "new" | null>(null);
  const [archiving, setArchiving] = useState<PaymentTerm | null>(null);
  const [archiveError, setArchiveError] = useState<unknown>(null);
  const rows = useMemo(() => [...(q.data ?? [])].sort((a, b) => a.name.localeCompare(b.name)), [q.data]);
  const columns: TableColumn<PaymentTerm>[] = [
    { id: "name", header: t("lists.col.name"), value: (r) => r.name, width: 260, card: "title", cell: (r) => <span className="font-medium text-ink">{r.name}</span> },
    { id: "wording", header: t("lists.col.wording"), value: (r) => r.description, width: 360, card: "subtitle", cell: (r) => <span className="truncate text-ink-3">{r.description}</span> },
    { id: "advance", header: t("lists.col.advance"), value: (r) => r.advance_percent, width: 110, align: "end", cell: (r) => <span className="tabular">{Number(r.advance_percent) ? `${r.advance_percent.replace(/\.0+$/, "")}%` : "—"}</span> },
    { id: "credit", header: t("lists.col.credit"), value: (r) => String(r.credit_days ?? ""), width: 120, align: "end", card: "meta", cell: (r) => <span className="tabular">{r.credit_days ? t("lists.days", { count: r.credit_days }) : "—"}</span> },
  ];
  return (
    <>
      {!canEdit && <ReadOnlyNote>{t("lists.readOnly")}</ReadOnlyNote>}
      <Panel className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-soft px-4 py-2.5">
          <Switch size="sm" checked={archived} onChange={setArchived} label={t("common.showArchived")} />
          {canEdit && (
            <div className="flex gap-2">
              <DropdownMenu
                label={t("lists.presets")}
                trigger={
                  <Button size="sm" variant="secondary" iconEnd={<IconChevronDown size={12} />}>
                    {t("lists.addCommon")}
                  </Button>
                }
                items={TERM_PRESETS.map((p) => ({ key: p.name, label: p.name, onSelect: () => setEditing({ preset: p.components, name: p.name }) }))}
              />
              <Button size="sm" variant="primary" icon={<IconPlus size={13} />} onClick={() => setEditing("new")}>
                {t("lists.newTerm")}
              </Button>
            </div>
          )}
        </div>
        <DataTable
          label={t("lists.tabs.terms")}
          rows={rows}
          columns={columns}
          getRowId={(r) => r.id}
          loading={q.isPending}
          fill={false}
          rowMuted={(r) => !!r.archived_at}
          onRowOpen={canEdit ? (r) => !r.archived_at && setEditing(r) : undefined}
          rowActions={
            canEdit
              ? (r) =>
                  r.archived_at
                    ? []
                    : [
                        { id: "edit", label: t("common.edit"), onSelect: () => setEditing(r) },
                        { id: "archive", label: t("common.archive"), tone: "danger", onSelect: () => (setArchiveError(null), setArchiving(r)) },
                      ]
              : undefined
          }
          empty={<EmptyState title={t("lists.empty.title")}>{t("lists.empty.body")}</EmptyState>}
        />
      </Panel>
      <TermDrawer editing={editing} onClose={() => setEditing(null)} />
      <ConfirmDialog
        open={!!archiving}
        onClose={() => setArchiving(null)}
        tone="danger"
        title={t("lists.archiveTitle", { name: archiving?.name ?? "" })}
        confirmLabel={t("lists.archiveConfirm")}
        onConfirm={async () => {
          const r = archiving!;
          try {
            await archive.mutateAsync(r);
            setArchiving(null);
            await run(async () => undefined, { success: t("common.archivedToast", { name: r.name }) });
          } catch (err) {
            setArchiveError(err);
          }
        }}
      >
        {isApiError(archiveError, "has_dependents") ? (
          <div className="flex flex-col gap-2">
            <p className="m-0 text-block-ink">{t("lists.inUse")}</p>
            <DependentsList dependents={archiveError.dependents} />
          </div>
        ) : archiveError ? (
          <p className="m-0 text-block-ink">{errorText(archiveError)}</p>
        ) : (
          t("lists.archiveBody")
        )}
      </ConfirmDialog>
    </>
  );
}

function TermDrawer({ editing, onClose }: { editing: PaymentTerm | { preset: TermComponent[]; name: string } | "new" | null; onClose: () => void }) {
  const { t } = useSettingsT();
  const term = editing && editing !== "new" && "id" in editing ? editing : null;
  return (
    <Drawer open={!!editing} onClose={onClose} title={term ? t("lists.editTitle", { name: term.name }) : t("lists.newTerm")} description={t("lists.drawerBody")} size="md">
      {editing && (
        <DrawerBody>
          <TermForm key={term?.id ?? (editing === "new" ? "new" : editing.name)} term={term} preset={editing !== "new" && !("id" in editing) ? editing : null} onDone={onClose} />
        </DrawerBody>
      )}
    </Drawer>
  );
}

function TermForm({ term, preset, onDone }: { term: PaymentTerm | null; preset: { preset: TermComponent[]; name: string } | null; onDone: () => void }) {
  const { t, tx } = useSettingsT();
  const ws = useWorkspace();
  const create = useCreatePaymentTerm();
  const update = useUpdatePaymentTerm();
  const errorText = useErrorText();
  const [name, setName] = useState(term?.name ?? preset?.name ?? "");
  // The API materialises generated wording on read. Only an override belongs in the editable field.
  const [wording, setWording] = useState(() => term && term.description !== describeTerm(term.components) ? term.description ?? "" : "");
  const [parts, setParts] = useState<TermComponent[]>(() => (term ? term.components.map((c) => ({ kind: c.kind, percent: String(c.percent), days: c.days ?? null, trigger: c.trigger ?? null, label: c.label ?? null })) : (preset?.preset ?? [{ kind: "advance", percent: "100" }])));
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const problem = componentsProblem(parts);
  const left = remainingPercent(parts);
  const auto = describeTerm(parts);
  const ccy = ws.data?.base_currency ?? "USD";
  const sample = "10000";
  const today = new Date().toISOString().slice(0, 10);
  const plan = problem ? [] : instalments(parts, sample, minorUnits(ccy), { order: today });
  const setPart = (i: number, patch: Partial<TermComponent>) =>
    setParts((ps) =>
      ps.map((p, j) => {
        if (j !== i) return p;
        const next = { ...p, ...patch };
        if (patch.kind) {
          if (NO_DAYS.includes(patch.kind)) next.days = null;
          next.trigger = NEEDS_DAYS[patch.kind] ?? (patch.kind === "advance" ? "order" : next.trigger);
          if (patch.kind !== "milestone") next.label = null;
        }
        return next;
      }),
    );
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setTried(true);
        if (!name.trim() || problem) return;
        setError(null);
        const body = { name: name.trim(), description: wording.trim() || null, components: parts.map((p) => ({ ...p, days: p.days || null })) };
        try {
          if (term) await update.mutateAsync({ term, patch: body });
          else await create.mutateAsync(body);
          onDone();
        } catch (err) {
          setError(errorText(err));
        }
      }}
    >
      <TextInput label={t("lists.fields.name")} value={name} onChange={setName} error={tried && !name.trim() ? t("lists.errors.name") : null} placeholder={t("lists.placeholders.name")} />
      <fieldset className="m-0 flex flex-col gap-2.5 border-0 p-0">
        <legend className="mb-1.5 flex w-full items-center justify-between text-[13px] font-medium text-ink">
          {t("lists.fields.parts")}
          <span className={cn("text-[12px] font-normal tabular", left === "0" ? "text-ok-ink" : "text-warn-ink")}>{left === "0" ? t("lists.allocated") : t("lists.left", { pct: left })}</span>
        </legend>
        {parts.map((p, i) => (
          <div key={i} className="grid grid-cols-2 gap-2 rounded-card border border-hairline bg-panel p-3 sm:grid-cols-[1.4fr_90px_90px_1.2fr_auto]">
            <Select size="sm" label={t("lists.fields.kind")} value={p.kind} onChange={(v) => setPart(i, { kind: v as TermKind })} options={KINDS.map((k) => ({ value: k, label: tx(`lists.kinds.${k}`) }))} />
            <NumberInput label={t("lists.fields.percent")} value={String(p.percent)} onChange={(v) => setPart(i, { percent: v })} min="0" max="100" />
            <NumberInput label={t("lists.fields.days")} value={p.days ? String(p.days) : ""} onChange={(v) => setPart(i, { days: v ? Number(v) : null })} min="0" disabled={NO_DAYS.includes(p.kind)} />
            {p.kind === "milestone" ? (
              <TextInput label={t("lists.fields.milestone")} value={p.label ?? ""} onChange={(v) => setPart(i, { label: v })} placeholder={t("lists.placeholders.milestone")} />
            ) : (
              <Select size="sm" label={t("lists.fields.from")} value={p.trigger ?? NEEDS_DAYS[p.kind] ?? "order"} onChange={(v) => setPart(i, { trigger: v as TermTrigger })} options={TRIGGERS.map((x) => ({ value: x, label: tx(`lists.triggers.${x}`) }))} />
            )}
            <div className="flex items-end">
              <Button variant="ghost" size="sm" icon={<IconTrash size={13} />} disabled={parts.length === 1} onClick={() => setParts((ps) => ps.filter((_, j) => j !== i))} aria-label={t("lists.removePart", { n: i + 1 })} />
            </div>
          </div>
        ))}
        <Button variant="dashed" size="sm" icon={<IconPlus size={13} />} className="self-start" onClick={() => setParts((ps) => [...ps, { kind: "open_account", percent: left.startsWith("-") ? "0" : left, days: 30, trigger: "invoice_date" }])}>
          {t("lists.addPart")}
        </Button>
        {tried && problem && (
          <p role="alert" className="m-0 text-[12.5px] text-block-ink">
            {tx(`lists.problems.${problem}`)}
          </p>
        )}
      </fieldset>
      <Textarea label={t("lists.fields.wording")} value={wording} onChange={setWording} rows={2} placeholder={auto} hint={t("lists.help.wording")} />
      {plan.length > 0 && (
        <div className="rounded-card border border-hairline bg-subtle p-3">
          <div className="eyebrow mb-2 text-ink-4">{t("lists.example", { amount: "10,000", currency: ccy })}</div>
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {plan.map((x, i) => (
              <li key={i} className="flex items-baseline justify-between gap-3 text-[13px]">
                <span className="min-w-0 truncate text-ink-2">{x.label}</span>
                <MoneyText value={{ amount: x.amount, currency: ccy }} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {term && term.archived_at === null && <Pill className="self-start">{t("lists.usedNote")}</Pill>}
      {error && (
        <p role="alert" className="m-0 text-[12.5px] text-block-ink">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onDone}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" variant="primary" loading={create.isPending || update.isPending}>
          {term ? t("common.save") : t("lists.create")}
        </Button>
      </div>
    </form>
  );
}
