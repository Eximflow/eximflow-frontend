"use client";

// ONB-01…06 step bodies. Each writes through its own domain's endpoints; the wizard reads progress back from that data.
import Link from "next/link";
import { companyCountry, companyDefaults } from "./company-defaults";
import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { fiscalYearLabel, formatAddress, isTimeZone, MONTHS, tenantPatch, type Tenant, type TradeRole } from "@/lib/api/workspace";
import { useUpdateWorkspace, useWorkspace } from "@/lib/api/workspace/hooks";
import { formatDate } from "@/lib/format";
import { useRegistrations } from "@/lib/api/registrations/hooks";
import { useBankAccounts, useCreateBankAccount } from "@/lib/api/bank-accounts/hooks";
import { useInvitations, useMembers } from "@/lib/api/members/hooks";
import { useImports } from "@/lib/api/data-imports/hooks";
import { KIND_LABELS, PLANNED_KINDS } from "@/lib/api/data-imports";
import { useImportSummary } from "@/components/data/data-screen";
import { useIntegrations } from "@/lib/api/integrations/hooks";
import { CATALOGUE } from "@/lib/api/integrations";
import { useOnboarding } from "@/lib/api/onboarding/hooks";
import { laneErrors, laneFacts, packsForLanes, type TradeLane } from "@/lib/api/onboarding";
import { usePackList, useTogglePack } from "@/lib/api/country-packs/hooks";
import { toggledCodes } from "@/lib/api/country-packs";
import { useInstallStarterRulePacks, useRequiredDocumentsPreview } from "@/lib/api/rule-packs/hooks";
import { STAGE_ORDER } from "@/lib/api/rule-packs";
import { useAiEnabled } from "@/lib/api/me";
import { usePermissions } from "@/lib/permissions";
import { RecordForm, useForm, type FieldSpec, type FormValues } from "@/components/patterns";
import { AiLabel } from "@/components/ai";
import { Button, Callout, Combobox, CountryPicker, CurrencyPicker, Flag, Pill, Select, TextInput } from "@/components/ui";
import { IconPlus, IconTrash, IconSpreadsheet, IconArrowRight } from "@/components/ui/icons";
import { countryName } from "@/components/ui/display";
import { cn } from "@/lib/cn";
import { str, useRun, StatusLabel, zoneOptions } from "@/components/settings/kit";
import { BrandPanel } from "@/components/settings/company/company-screen";
import { packInitial, usePackSave } from "@/components/settings/registrations/registrations-screen";
import { bankBody, bankInitial, useBankFields } from "@/components/settings/bank-accounts/fields";
import { InviteForm, useRoleText } from "@/components/settings/users/users-screen";
import { ProviderCard } from "@/components/integrations/integrations-screen";
import { OnboardingImportEntry } from "@/components/onboarding-import/import-entry";
import { PackForm } from "@/components/patterns";
import { StepCard, useOnbStepT } from "./onboarding-screen";
import paper from "@/components/ui/documents/paper.module.css";

function useRefreshProgress() {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: ["onboarding"] });
}

function NoPermission({ text }: { text: string }) {
  return <Callout tone="info">{text}</Callout>;
}

/* ---------------------------------------------------------------- ONB-01 */

const ROLES: TradeRole[] = ["exporter", "importer", "trader"];

export function CompanyStep() {
  const { t } = useOnbStepT();
  const ws = useWorkspace();
  const { permissions } = usePermissions();
  if (!ws.data) return <div className="skeleton h-[420px] rounded-card" aria-label={t("loading")} />;
  return <CompanyForm tenant={ws.data} canEdit={permissions.includes("settings:manage")} key={ws.data.country} />;
}

function CompanyForm({ tenant, canEdit }: { tenant: Tenant; canEdit: boolean }) {
  const { t, tx } = useOnbStepT();
  const update = useUpdateWorkspace();
  const regs = useRegistrations();
  const refresh = useRefreshProgress();
  const run = useRun();
  const [country, setCountry] = useState(companyCountry(tenant.registered_address?.country, tenant.country));
  const savePack = usePackSave(country, (regs.data ?? []).filter((r) => !r.archived_at && r.country === country));
  const fields: FieldSpec[] = [
    { name: "legal_name", label: t("company.legalName"), type: "text", required: true, span: 2, help: t("company.legalNameHelp") },
    { name: "name", label: t("company.name"), type: "text", required: true },
    { name: "trade_name", label: t("company.tradeName"), type: "text" },
    ...ROLES.map<FieldSpec>((r) => ({ name: `role_${r}`, label: tx(`company.roles.${r}`), type: "checkbox", section: t("company.howYouTrade") })),
    {
      name: "country",
      label: t("company.country"),
      type: "custom",
      required: true,
      section: t("company.address"),
      render: (p) => <CountryPicker id={p.id} value={p.value} onChange={(v) => {
        p.onChange(v);
        setCountry(v);
        if (!p.value && !p.values.base_currency && tenant.country === "ZZ") {
          const defaults = companyDefaults(v);
          if (defaults.base_currency) p.setValue("base_currency", defaults.base_currency);
          if (defaults.timezone && p.values.timezone === tenant.timezone) p.setValue("timezone", defaults.timezone);
          if (defaults.fiscal_year_start_month && p.values.fiscal_year_start_month === String(tenant.fiscal_year_start_month)) {
            p.setValue("fiscal_year_start_month", defaults.fiscal_year_start_month);
          }
        }
      }} invalid={p.invalid} disabled={p.disabled} />,
    },
    { name: "line1", label: t("company.line1"), type: "text", required: true, span: 2, section: t("company.address"), autoComplete: "address-line1" },
    { name: "city", label: t("company.city"), type: "text", required: true, section: t("company.address") },
    { name: "postal_code", label: t("company.postalCode"), type: "text", section: t("company.address") },
    { name: "base_currency", label: t("company.baseCurrency"), type: "custom", required: true, section: t("company.moneyTime"), render: (p) => <CurrencyPicker id={p.id} value={p.value} onChange={(v) => p.onChange(v)} invalid={p.invalid} disabled={p.disabled} /> },
    { name: "fiscal_year_start_month", label: t("company.fyStart"), type: "select", section: t("company.moneyTime"), options: MONTHS.map((_, i) => ({ value: String(i + 1), label: formatDate(Date.UTC(2026, i, 15), { month: "long" }, "UTC") })) },
    { name: "timezone", label: t("company.timezone"), type: "custom", required: true, section: t("company.moneyTime"), validate: (v) => (v && !isTimeZone(v) ? t("company.badZone") : null), render: (p) => <Combobox id={p.id} value={p.value} onChange={(v) => p.onChange(v)} options={zoneOptions(p.value)} invalid={p.invalid} disabled={p.disabled} /> },
  ];
  const form = useForm(fields, {
    legal_name: tenant.legal_name ?? "",
    name: tenant.name,
    trade_name: tenant.trade_name ?? "",
    ...Object.fromEntries(ROLES.map((r) => [`role_${r}`, tenant.trade_roles.includes(r)])),
    country: companyCountry(tenant.registered_address?.country, tenant.country),
    line1: tenant.registered_address?.line1 ?? "",
    city: tenant.registered_address?.city ?? "",
    postal_code: tenant.registered_address?.postal_code ?? "",
    base_currency: tenant.base_currency === "XXX" ? "" : tenant.base_currency,
    fiscal_year_start_month: String(tenant.fiscal_year_start_month),
    timezone: tenant.timezone,
  });
  const v = form.values;
  const [summary, setSummary] = useState<string | null>(null);
  const save = async () => {
    setSummary(null);
    if (!form.validateAll()) return;
    const roles = ROLES.filter((r) => v[`role_${r}`] === true);
    const body = tenantPatch(tenant, {
      country: str(v.country),
      legal_name: str(v.legal_name),
      name: str(v.name),
      trade_name: str(v.trade_name) || null,
      trade_roles: roles.length ? roles : tenant.trade_roles,
      registered_address: { country: str(v.country), line1: str(v.line1), city: str(v.city), postal_code: str(v.postal_code) || null, line2: tenant.registered_address?.line2 ?? null, region: tenant.registered_address?.region ?? null },
      base_currency: str(v.base_currency),
      fiscal_year_start_month: Number(v.fiscal_year_start_month),
      timezone: str(v.timezone),
    });
    try {
      if (Object.keys(body).length) await update.mutateAsync(body);
      // The save's refetch settles late: only what was sent (v) is saved, what was typed since stays unsaved.
      form.markSaved(v);
      await refresh();
      await run(async () => undefined, { success: t("company.saved") });
    } catch (err) {
      setSummary(form.applyServerErrors(err));
    }
  };
  return (
    <div className="flex flex-col gap-5">
      {!canEdit && <NoPermission text={t("company.noPermission")} />}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <StepCard title={t("company.title")}>
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
            className="flex flex-col gap-4"
          >
            <RecordForm fields={fields} form={form} disabled={!canEdit || update.isPending} summary={summary} />
            {canEdit && (
              <div className="flex justify-end">
                <Button type="submit" variant="primary" loading={update.isPending} disabled={!form.dirty && tenant.country === v.country}>
                  {t("company.save")}
                </Button>
              </div>
            )}
          </form>
        </StepCard>
        <aside aria-label={t("company.preview")} className="lg:sticky lg:top-20 lg:self-start">
          <div className="eyebrow mb-2 text-ink-4">{t("company.preview")}</div>
          <div className={cn(paper.paper, "rounded-card border border-hairline bg-paper p-5 text-[12px] leading-[17px] text-(--paper-ink) shadow-raise")}>
            <div className="text-[15px] font-bold">{str(v.legal_name) || t("company.legalName")}</div>
            <div className="mt-1 text-(--paper-ink-3)">{formatAddress({ line1: str(v.line1), city: str(v.city), postal_code: str(v.postal_code), country: str(v.country) })}</div>
            <div className="mono mt-1 text-[11px] text-(--paper-ink-4)">
              {(regs.data ?? [])
                .filter((r) => !r.archived_at && r.print_on_documents && r.country === str(v.country))
                .slice(0, 3)
                .map((r) => `${r.type_code} ${r.number}`)
                .join(" · ")}
            </div>
            <div className="mt-5 border-t border-(--paper-line) pt-3 text-[10.5px] uppercase tracking-[0.08em] text-(--paper-ink-4)">{t("company.previewDoc")}</div>
            <div className="mt-1 text-(--paper-ink-3)">{t("company.previewFy", { fy: fiscalYearLabel(new Date(), Number(v.fiscal_year_start_month) || 4), currency: str(v.base_currency) })}</div>
          </div>
        </aside>
      </div>
      <StepCard title={t("company.registrations")} meta={country ? t("company.registrationsMeta", { country: countryName(country) }) : t("missing.company.country")}>
        {country && <PackForm country={country} section="registrations" initial={packInitial((regs.data ?? []).filter((r) => !r.archived_at && r.country === country))} readOnly={!canEdit} saveLabel={t("company.saveRegistrations")} onSave={async (values) => (await savePack(values), refresh())} />}
      </StepCard>
      <BrandPanel canEdit={canEdit} />
    </div>
  );
}

/* ---------------------------------------------------------------- ONB-02 */

export function BankStep() {
  const { t, tx } = useOnbStepT();
  const { permissions } = usePermissions();
  const canWrite = permissions.includes("finance:write");
  const accounts = useBankAccounts();
  const ws = useWorkspace();
  const create = useCreateBankAccount();
  const refresh = useRefreshProgress();
  const run = useRun();
  const fields = useBankFields({ bankParty: false }); // #367: the bank picker is a Settings field
  const [adding, setAdding] = useState(false);
  const initial = useMemo(() => bankInitial(null, { country: ws.data?.country ?? "", currency: ws.data?.base_currency ?? "" }), [ws.data]);
  const form = useForm(fields, initial);
  const [summary, setSummary] = useState<string | null>(null);
  const list = accounts.data ?? [];
  const showForm = canWrite && (adding || list.length === 0);
  return (
    <div className="flex flex-col gap-5">
      {!canWrite && <NoPermission text={t("bank.noPermission")} />}
      {list.length > 0 && (
        <StepCard title={t("bank.added", { count: list.length })}>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {list.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-control bg-subtle px-3 py-2 text-[13px]">
                <span className="flex items-center gap-2">
                  <Flag country={a.country} size={13} />
                  <span className="font-medium text-ink">{a.label}</span>
                  <span className="mono text-ink-4">{a.currency}</span>
                </span>
                {a.is_default && <Pill tone="ok">{tx("bank.default")}</Pill>}
              </li>
            ))}
          </ul>
          {canWrite && !adding && (
            <Button size="sm" variant="dashed" icon={<IconPlus size={13} />} className="mt-3" onClick={() => setAdding(true)}>
              {t("bank.another")}
            </Button>
          )}
        </StepCard>
      )}
      {showForm && (
        <StepCard title={t("bank.formTitle")} meta={t("bank.formMeta")}>
          <form
            noValidate
            className="flex flex-col gap-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setSummary(null);
              if (!form.validateAll()) return;
              try {
                await create.mutateAsync(bankBody(form.values as FormValues));
                form.reset(initial);
                setAdding(false);
                await refresh();
                await run(async () => undefined, { success: t("bank.saved") });
              } catch (err) {
                setSummary(form.applyServerErrors(err));
              }
            }}
          >
            <RecordForm fields={fields} form={form} disabled={create.isPending} summary={summary} />
            <div className="flex justify-end gap-2">
              {adding && (
                <Button variant="secondary" onClick={() => setAdding(false)}>
                  {t("cancel")}
                </Button>
              )}
              <Button type="submit" variant="primary" loading={create.isPending}>
                {t("bank.save")}
              </Button>
            </div>
          </form>
        </StepCard>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- ONB-03 */

export function TeamStep() {
  const { t } = useOnbStepT();
  const role = useRoleText();
  const { permissions } = usePermissions();
  const members = useMembers();
  const invitations = useInvitations({}, { enabled: permissions.includes("members:manage") });
  const refresh = useRefreshProgress();
  const open = (invitations.data ?? []).filter((i) => i.status === "sent" || i.status === "pending");
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)]">
      {permissions.includes("members:manage") ? (
        <StepCard title={t("team.invite")} meta={t("team.inviteMeta")}>
          <InviteForm compact onDone={() => void refresh()} />
        </StepCard>
      ) : (
        <NoPermission text={t("team.noPermission")} />
      )}
      <StepCard title={t("team.already", { count: (members.data ?? []).filter((m) => m.status === "active").length + open.length })}>
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[13px]">
          {(members.data ?? [])
            .filter((m) => m.status === "active")
            .slice(0, 6)
            .map((m) => (
              <li key={m.membership_id} className="flex items-center justify-between gap-2">
                <span className="truncate text-ink-2">{m.full_name}</span>
                <span className="text-ink-4">{role.name(m.role)}</span>
              </li>
            ))}
          {open.map((i) => (
            <li key={i.id} className="flex items-center justify-between gap-2">
              <span className="truncate text-ink-3">{i.email}</span>
              <StatusLabel tone="warn">{t("team.invited")}</StatusLabel>
            </li>
          ))}
        </ul>
      </StepCard>
    </div>
  );
}

/* ---------------------------------------------------------------- ONB-04 */

export function ImportStep() {
  const { t, tx } = useOnbStepT();
  const imports = useImports();
  const summary = useImportSummary();
  const back = encodeURIComponent("/onboarding?step=import");
  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-3 md:grid-cols-3">
        {(Object.keys(KIND_LABELS) as (keyof typeof KIND_LABELS)[]).map((k) => (
          <Link key={k} href={`/settings/data/import?kind=${k}&return=${back}`} className="group flex flex-col gap-2 rounded-card border border-hairline bg-panel p-4 shadow-raise transition-[border-color,transform] duration-200 hover:-translate-y-px hover:border-line">
            <span className="flex size-9 items-center justify-center rounded-control bg-subtle text-ink-3">
              <IconSpreadsheet size={16} />
            </span>
            <span className="text-[14px] font-semibold text-ink">{tx(`import.kinds.${k}`)}</span>
            <span className="text-[12.5px] leading-[18px] text-ink-4">{tx(`import.kindHelp.${k}`)}</span>
            <span className="mt-auto inline-flex items-center gap-1 text-[12.5px] font-medium text-action">
              {t("import.start")}
              <IconArrowRight size={12} className="transition-transform group-hover:translate-x-0.5 rtl:-scale-x-100" />
            </span>
          </Link>
        ))}
      </div>
      {/* --- #239 bring your old documents (IMX-05) */}
      <div className="grid gap-3 empty:hidden md:grid-cols-3">
        <OnboardingImportEntry />
      </div>
      {/* --- end #239 */}
      <p className="m-0 text-[12.5px] text-ink-3">
        {t("import.planned", { list: PLANNED_KINDS.map((k) => tx(`import.plannedKinds.${k}`)).join(", ") })} {t("import.help")}
      </p>
      {imports.items.length > 0 && (
        <StepCard title={t("import.done")}>
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[13px]">
            {imports.items.slice(0, 5).map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-2">
                <span className="truncate text-ink-2">{i.filename}</span>
                <span className="text-ink-4">{summary(i)}</span>
              </li>
            ))}
          </ul>
        </StepCard>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- ONB-05 */

export function ConnectStep() {
  const { t } = useOnbStepT();
  const { permissions } = usePermissions();
  const q = useIntegrations();
  const entries = CATALOGUE.filter((c) => c.via === "integrations");
  return (
    <div className="flex flex-col gap-4">
      {!permissions.includes("integrations:manage") && <NoPermission text={t("connect.noPermission")} />}
      <div className="grid gap-3 md:grid-cols-3">
        {entries.map((e) => (q.isPending ? <div key={e.key} className="skeleton h-[160px] rounded-card" /> : <ProviderCard key={e.key} entry={e} status={q.data?.providers.find((p) => p.provider === e.key)} canManage={permissions.includes("integrations:manage")} />))}
      </div>
      <p className="m-0 text-[12.5px] text-ink-3">
        {t("connect.note")}{" "}
        <Link href="/integrations/tally" className="text-action hover:underline">
          {t("connect.tally")}
        </Link>
      </p>
    </div>
  );
}

/* ---------------------------------------------------------------- ONB-06 */

const CATS = ["chemicals", "pharma", "textiles", "agri", "food", "engineering", "ceramics", "electronics", "other"] as const;
const INCOTERMS = ["EXW", "FCA", "FOB", "CFR", "CIF", "CPT", "CIP", "DAP", "DDP"] as const;
const MODES = ["sea", "air", "road", "rail"] as const;

export function LanesStep() {
  const { t, tx } = useOnbStepT();
  const ws = useWorkspace();
  const home = ws.data?.country === "ZZ" ? "" : ws.data?.country ?? "";
  const ai = useAiEnabled();
  const refresh = useRefreshProgress();
  const install = useInstallStarterRulePacks();
  const packs = usePackList();
  const toggle = useTogglePack();
  const run = useRun();
  const { permissions } = usePermissions();
  const canEdit = permissions.includes("settings:manage");
  const done = useOnboarding().data?.steps.find((x) => x.key === "trade_lanes")?.state === "done";
  const suggested = ai.enabled && !done;
  const [lanes, setLanes] = useState<TradeLane[]>(() => (suggested ? [{ product_category: "chemicals", hs_prefix: "29", destination_country: "DE", incoterm: "CIF", transport_mode: "sea" }] : [{ product_category: "chemicals", hs_prefix: null, destination_country: "", incoterm: "FOB", transport_mode: "sea" }]));
  const [fromAi, setFromAi] = useState(suggested);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState(0);
  const set = (i: number, p: Partial<TradeLane>) => (setLanes((ls) => ls.map((l, j) => (j === i ? { ...l, ...p } : l))), setFromAi(false));
  const valid = lanes.filter((l) => !Object.keys(laneErrors(l)).length);
  const known = (packs.data?.items ?? []).map((p) => p.code);
  const needed = packsForLanes(valid, home, known).filter((c) => !(packs.data?.enabled ?? []).includes(c));
  const lanePacks = packsForLanes(valid, home, known);
  const save = async () => {
    setTried(true);
    if (!home || valid.length !== lanes.length || !packs.data) return;
    setBusy(true);
    const ok = await run(async () => {
      await install.mutateAsync();
      const missing = needed.filter((c) => !packs.data!.enabled.includes(c));
      let list = packs.data!;
      for (const code of missing) {
        await toggle.mutateAsync({ list, code, on: true });
        list = { ...list, enabled: toggledCodes(list, code, true) };
      }
      await refresh();
      return true;
    }, { success: t("lanes.applied", { count: needed.length }) });
    setBusy(false);
    void ok;
  };
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
      <div className="flex flex-col gap-3">
        <Callout tone="info">{t("lanes.guide")}</Callout>
        {fromAi && !done && (
          <div className="flex items-center gap-2 rounded-control bg-subtle px-3 py-2 text-[12.5px] text-ink-3">
            <AiLabel>{t("lanes.suggested")}</AiLabel>
            <span>{t("lanes.suggestedBody")}</span>
          </div>
        )}
        {lanes.map((l, i) => {
          const e = tried ? laneErrors(l) : {};
          return (
            <div key={i} onFocusCapture={() => setActive(i)} className={cn("grid grid-cols-2 gap-3 rounded-card border bg-panel p-3 shadow-raise sm:grid-cols-[1.1fr_0.6fr_1.7fr]", active === i ? "border-action/40" : "border-hairline")}>
              <Select label={t("lanes.product")} value={l.product_category} onChange={(v) => set(i, { product_category: v as TradeLane["product_category"] })} options={CATS.map((c) => ({ value: c, label: tx(`lanes.categories.${c}`) }))} disabled={!canEdit} />
              <TextInput label={t("lanes.hs")} value={l.hs_prefix ?? ""} onChange={(v) => set(i, { hs_prefix: v || null })} mono placeholder="29" error={e.hs_prefix ? t("lanes.errors.hs") : undefined} disabled={!canEdit} />
              <CountryPicker label={t("lanes.destination")} value={l.destination_country} onChange={(v) => set(i, { destination_country: v })} error={e.destination_country ? t("lanes.errors.destination") : undefined} disabled={!canEdit} className="col-span-2 sm:col-span-1" />
              <Select label={t("lanes.incoterm")} value={l.incoterm ?? ""} onChange={(v) => set(i, { incoterm: (v || null) as TradeLane["incoterm"] })} options={INCOTERMS.map((x) => ({ value: x, label: x }))} disabled={!canEdit} />
              <Select label={t("lanes.mode")} value={l.transport_mode} onChange={(v) => set(i, { transport_mode: v as TradeLane["transport_mode"] })} options={MODES.map((m) => ({ value: m, label: tx(`lanes.modes.${m}`) }))} disabled={!canEdit} />
              <div className="col-span-2 flex items-end justify-end sm:col-span-1">
                <Button size="sm" variant="ghost" icon={<IconTrash size={13} />} disabled={lanes.length === 1 || !canEdit} onClick={() => (setLanes((ls) => ls.filter((_, j) => j !== i)), setActive(0))} aria-label={t("lanes.remove", { n: i + 1 })} />
              </div>
            </div>
          );
        })}
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="dashed" icon={<IconPlus size={13} />} onClick={() => (setLanes((ls) => [...ls, { product_category: ls[ls.length - 1]?.product_category ?? "other", hs_prefix: null, destination_country: "", incoterm: "FOB", transport_mode: "sea" }]), setActive(lanes.length))}>
              {t("lanes.add")}
            </Button>
            <span className="flex-1" />
            <Button variant="primary" loading={busy} onClick={save} disabled={!home || !lanes.length}>
              {needed.length ? t("lanes.applyWithPacks", { count: needed.length }) : t("lanes.apply")}
            </Button>
          </div>
        )}
        {lanePacks.length > 0 && (
          <p className="m-0 text-[12.5px] text-ink-3">
            {t("lanes.packs")}{" "}
            {lanePacks.map((c) => (
              <Pill key={c} className="me-1">
                {c}
              </Pill>
            ))}
          </p>
        )}
      </div>
      {home ? <LanePreview lane={lanes[active] ?? lanes[0]} home={home} /> : !ws.isPending && (
        <Callout tone="info"><Link className="underline" href="/onboarding?step=company">{t("missing.company.country")}</Link></Callout>
      )}
    </div>
  );
}

function LanePreview({ lane, home }: { lane: TradeLane | undefined; home: string }) {
  const { t, tx } = useOnbStepT();
  const ok = lane && !Object.keys(laneErrors(lane)).length;
  const q = useRequiredDocumentsPreview(ok ? laneFacts(lane!, home) : null);
  const docs = q.data?.documents ?? [];
  return (
    <aside aria-label={t("lanes.previewTitle")} className="lg:sticky lg:top-20 lg:self-start">
      <StepCard title={t("lanes.previewTitle")} meta={ok ? t("lanes.previewMeta", { from: countryName(home), to: countryName(lane!.destination_country) }) : t("lanes.previewEmpty")}>
        {!ok ? (
          <p className="m-0 text-[13px] text-ink-4">{t("lanes.pickDestination")}</p>
        ) : q.isPending ? (
          <div className="skeleton h-40 rounded-control" />
        ) : (
          <div className="flex flex-col gap-3" aria-live="polite">
            {STAGE_ORDER.map((s) => ({ s, items: docs.filter((d) => d.needed_by_stage === s) }))
              .filter((g) => g.items.length)
              .map((g) => (
                <div key={g.s}>
                  <div className="mb-1 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-ink-4">{tx(`lanes.stages.${g.s}`)}</div>
                  <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
                    {g.items.map((d) => (
                      <li key={d.document_type_code}>
                        <span title={d.name}>
                          <Pill>{d.name}</Pill>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            <p className="m-0 text-[12px] text-ink-4">{t("lanes.previewFoot", { count: docs.length, packs: (q.data?.packs ?? []).map((p) => p.code).join(", ") || "—" })}</p>
          </div>
        )}
      </StepCard>
    </aside>
  );
}

