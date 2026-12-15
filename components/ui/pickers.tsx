"use client";

/**
 * Domain pickers: one Combobox each, fed by lib/api/reference (mock datasets in mock mode, the real
 * endpoints in http mode). All are keyboard-complete, labelled through Field props, and RTL-safe.
 */
import { useMemo, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { getLocaleContext } from "@/lib/locale-context";
import {
  useContacts,
  useContainerTypes,
  useCountries,
  useCreateParty,
  useCurrencies,
  useHsSearch,
  useIncoterms,
  useMembers,
  useParty,
  usePartySearch,
  usePaymentTerms,
  usePort,
  usePortSearch,
  useProductSearch,
  useRecordSearch,
  useTariffSearch,
  useUnits,
  type IncotermRead,
  type PartyRead,
  type PartyRole,
  type SubjectType,
  type UnitKind,
} from "@/lib/api/reference";
import { usePackageTypeOptions } from "@/lib/api/master-lists/package-options";
import { usePlaceByCode, usePlaceSearch, type PlaceRead } from "@/lib/api/places/hooks";
import { Button } from "./button";
import { Combobox, MultiSelect, type Option } from "./combobox";
import { Flag, countryName } from "./display";
import type { FieldProps } from "./field";
import { useUiT } from "./i18n";
import { IconAnchor, IconBox, IconContainer, IconDoc, IconUser } from "./icons";
import { Dialog, DialogBody } from "./overlay";
import { Avatar } from "./primitives";
import { TextInput } from "./text-input";
import { RadioGroup } from "./choice";
import { unitLabel } from "./lib/money";

export interface PickerProps extends FieldProps {
  value: string;
  onChange: (value: string, option?: Option) => void;
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
}

/* ----------------------------------------------------------- Country */

export function useCountryOptions(only?: string[]) {
  const { data, isLoading } = useCountries();
  const locale = getLocaleContext().uiLocale;
  const options = useMemo<Option[]>(
    () =>
      (data ?? [])
        .filter((c) => !only || only.includes(c.iso2))
        .map((c) => ({ value: c.iso2, label: countryName(c.iso2, locale), hint: c.iso2, keywords: `${c.name} ${c.iso3}`, leading: <Flag country={c.iso2} size={18} /> }))
        .sort((a, b) => a.label.localeCompare(b.label, locale)),
    [data, only, locale],
  );
  return { options, isLoading };
}

export function CountryPicker({ value, onChange, only, ...rest }: PickerProps & { only?: string[] }) {
  const t = useUiT();
  const { options, isLoading } = useCountryOptions(only);
  return <Combobox {...rest} value={value} onChange={onChange} options={options} exactLabelFirst loading={isLoading} placeholder={rest.placeholder ?? t("pickers.country")} />;
}

/* ---------------------------------------------------------- Currency */

export function CurrencyPicker({ value, onChange, only, ...rest }: PickerProps & { only?: string[] }) {
  const t = useUiT();
  const { data, isLoading } = useCurrencies();
  const options = useMemo<Option[]>(() => {
    const list = (data ?? []).filter((c) => !only || only.includes(c.code));
    // Workspace / common currencies first.
    const top = ["USD", "EUR", "GBP", "AED", "INR", "CNY", "JPY"];
    return [...list.filter((c) => top.includes(c.code)).sort((a, b) => top.indexOf(a.code) - top.indexOf(b.code)), ...list.filter((c) => !top.includes(c.code))].map((c) => ({
      value: c.code,
      label: c.name,
      hint: c.code,
      group: top.includes(c.code) ? t("pickers.common") : t("pickers.allCurrencies"),
      description: c.minor_units === 2 || c.minor_units === null ? undefined : t("pickers.minorUnits", { n: c.minor_units }),
    }));
  }, [data, only, t]);
  return <Combobox {...rest} value={value} onChange={onChange} options={options} loading={isLoading} placeholder={rest.placeholder ?? t("pickers.currency")} />;
}

/* -------------------------------------------------------------- Port */

export function PortPicker({ value, onChange, country, ...rest }: PickerProps & { country?: string }) {
  const t = useUiT();
  const [q, setQ] = useState("");
  const search = usePortSearch(q, { country });
  const current = usePort(value || null);
  const toOption = (p: { unlocode: string; name: string; country_code: string; functions: string[]; subdivision?: string | null }): Option => ({
    value: p.unlocode,
    label: p.name,
    hint: p.unlocode,
    description: [countryName(p.country_code), p.functions.map((f) => t(`pickers.portFn.${f}`)).join(" · ")].filter(Boolean).join(" — "),
    leading: <Flag country={p.country_code} size={18} />,
  });
  const options = useMemo(() => (search.data?.items ?? []).map(toOption), [search.data]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Combobox
      {...rest}
      value={value}
      onChange={onChange}
      options={options}
      serverFiltered
      onQueryChange={setQ}
      loading={search.isFetching}
      selectedOption={current.data ? toOption(current.data) : undefined}
      leading={<IconAnchor size={14} />}
      listMinWidth={320}
      placeholder={rest.placeholder ?? t("pickers.port")}
      emptyText={t("pickers.noPorts")}
    />
  );
}

/* ------------------------------------------------------------ Place */

/**
 * A place of receipt or delivery: the workspace's own places (inland depots, freight stations, terminals,
 * warehouses, border posts) and UN/LOCODE locations, searched as the person types. The value written is the
 * place's code; text that matches nothing can still be used as typed (older shipments hold free text).
 */
export function PlacePicker({ value, onChange, ...rest }: PickerProps) {
  const t = useUiT();
  const [q, setQ] = useState("");
  const search = usePlaceSearch(q);
  const [picked, setPicked] = useState<Option | undefined>();
  // A reopened picker holds only the stored code: look the name up so it reads the name (code as the hint) like a fresh pick.
  const stored = usePlaceByCode(picked?.value === value ? null : value);
  const toOption = (p: PlaceRead): Option => ({
    value: p.code,
    label: p.name,
    hint: p.code,
    group: p.source === "custom" ? t("pickers.place.groupCustom") : t("pickers.place.groupUnlocode"),
    description: p.source === "custom" && p.place_kind ? t(`pickers.place.kind.${p.place_kind}`) : undefined,
    leading: <Flag country={p.country_code} size={18} />,
  });
  const results = search.data;
  const options = useMemo<Option[]>(() => {
    const list = (results ?? []).map(toOption);
    const text = q.trim();
    if (search.isError) return [{ value: "\u0000error", label: t("pickers.place.error"), disabled: true }, ...list];
    if (results && !results.length && text && !search.isFetching) return [{ value: "\u0000empty", label: t("pickers.place.empty"), disabled: true }];
    return list;
  }, [results, q, search.isError, search.isFetching, t]); // eslint-disable-line react-hooks/exhaustive-deps
  const selectedOption = picked?.value === value ? picked : value ? (options.find((o) => o.value === value) ?? (stored.place ? toOption(stored.place) : { value, label: value })) : undefined;
  return (
    <Combobox
      {...rest}
      value={value}
      onChange={(v, o) => {
        setPicked(o);
        onChange(v, o);
      }}
      options={options}
      serverFiltered
      onQueryChange={setQ}
      loading={search.isFetching}
      selectedOption={selectedOption}
      listMinWidth={340}
      placeholder={rest.placeholder ?? t("pickers.place.placeholder")}
      emptyText={t("pickers.place.empty")}
      create={{
        label: (text) => t("pickers.place.use", { text }),
        onCreate: (text) => {
          const o = { value: text, label: text };
          setPicked(o);
          onChange(text, o);
        },
      }}
    />
  );
}

/** A stored place code shown as "code · name"; the stored text as it is when nothing resolves (older shipments hold free text). */
export function PlaceCodeName({ value, className }: { value: string | null | undefined; className?: string }) {
  const { place } = usePlaceByCode(value);
  if (!value) return null;
  return <CodeName code={value} name={place?.name} className={className} />;
}

/** A stored UN/LOCODE port (port of loading or discharge) shown as "code · name"; the stored code when it does not resolve. */
export function PortCodeName({ value, className }: { value: string | null | undefined; className?: string }) {
  const port = usePort(value);
  if (!value) return null;
  return <CodeName code={value} name={port.data?.unlocode === value ? port.data.name : undefined} className={className} />;
}

function CodeName({ code, name, className }: { code: string; name?: string; className?: string }) {
  return name ? (
    <span className={className}>
      <span className="mono text-[12.5px]">{code}</span> · {name}
    </span>
  ) : (
    <span className={className}>{code}</span>
  );
}

/* ---------------------------------------------------------- Incoterm */

/** Who carries risk and cost under an Incoterm, in one or two sentences. */
export function IncotermHint({ term, className }: { term: IncotermRead; className?: string }) {
  const t = useUiT();
  return (
    <div className={cn("flex flex-col gap-1 rounded-control border border-hairline bg-subtle px-3 py-2 text-[12.5px] leading-[18px] text-ink-3", className)}>
      <div>
        <span className="font-medium text-ink-2">{t("pickers.incoterm.risk")}</span> {term.risk_transfer}
      </div>
      <div>
        <span className="font-medium text-ink-2">{t("pickers.incoterm.cost")}</span> {term.cost_transfer}
      </div>
      {term.transport_scope === "sea_only" && <div className="text-warn-ink">{t("pickers.incoterm.seaOnly")}</div>}
    </div>
  );
}

export function IncotermPicker({ value, onChange, showHint = true, mode, ...rest }: PickerProps & { showHint?: boolean; mode?: "sea" | "any" }) {
  const t = useUiT();
  const { data, isLoading } = useIncoterms();
  const options = useMemo<Option[]>(
    () =>
      (data ?? []).map((i) => ({
        value: i.code,
        label: `${i.code} — ${i.name}`,
        hint: i.version,
        group: i.transport_scope === "sea_only" ? t("pickers.incoterm.groupSea") : t("pickers.incoterm.groupAny"),
        description: t(`pickers.incoterm.place.${i.place_type}`),
        disabled: mode === "any" && i.transport_scope === "sea_only",
      })),
    [data, t, mode],
  );
  const selected = data?.find((i) => i.code === value);
  return (
    <div className={cn("flex flex-col gap-2", rest.className)}>
      <Combobox {...rest} className={undefined} value={value} onChange={onChange} options={options} loading={isLoading} placeholder={rest.placeholder ?? t("pickers.incoterm.placeholder")} listMinWidth={320} />
      {showHint && selected && <IncotermHint term={selected} />}
    </div>
  );
}

/* --------------------------------------------------------------- HS */

export function HSCodePicker({ value, onChange, country, level, ...rest }: PickerProps & { country?: string; level?: "chapter" | "heading" }) {
  const t = useUiT();
  const [q, setQ] = useState("");
  const hs = useHsSearch(q, { level });
  const tariff = useTariffSearch(country, q);
  const options = useMemo<Option[]>(() => {
    const wco = (hs.data?.items ?? []).filter((h) => h.level !== "section").map((h) => ({ value: h.code, label: h.description, hint: h.code.length > 2 ? `${h.code.slice(0, 4)}${h.code.length > 4 ? `.${h.code.slice(4)}` : ""}` : h.code, group: t("pickers.hs.wco"), description: t(`pickers.hs.level.${h.level}`) }));
    const national = (tariff.data?.items ?? []).map((l) => ({ value: l.code, label: l.description, hint: l.formatted, group: t("pickers.hs.national", { country: countryName(l.country), schedule: l.schedule }), description: l.unit ? t("pickers.hs.unit", { unit: l.unit }) : undefined }));
    return [...national, ...wco];
  }, [hs.data, tariff.data, t]);
  const [picked, setPicked] = useState<Option | undefined>(undefined);
  return (
    <Combobox
      {...rest}
      value={value}
      onChange={(v, o) => {
        setPicked(o);
        onChange(v, o);
      }}
      options={options}
      serverFiltered
      onQueryChange={setQ}
      loading={hs.isFetching || tariff.isFetching}
      selectedOption={picked?.value === value ? picked : value ? { value, label: value, hint: value } : undefined}
      listMinWidth={380}
      placeholder={rest.placeholder ?? t("pickers.hs.placeholder")}
    />
  );
}

/* ------------------------------------------------- Unit, package, container */

export function UnitPicker({ value, onChange, kind, ...rest }: PickerProps & { kind?: UnitKind }) {
  const t = useUiT();
  const { data, isLoading } = useUnits(kind);
  const options = useMemo<Option[]>(() => (data ?? []).map((u) => ({ value: u.code, label: u.name.charAt(0).toUpperCase() + u.name.slice(1), hint: unitLabel(u.code), group: t(`pickers.unitKind.${u.kind}`), keywords: u.code })), [data, t]);
  return <Combobox {...rest} value={value} onChange={onChange} options={options} loading={isLoading} placeholder={rest.placeholder ?? t("pickers.unit")} />;
}

// custom package types and places
export function PackagePicker({ value, onChange, ...rest }: PickerProps) {
  const t = useUiT();
  const { choices, loading } = usePackageTypeOptions(value);
  const hasCustom = choices.some((c) => c.source === "custom");
  const options = useMemo<Option[]>(
    () =>
      choices.map((c) => ({
        value: c.code,
        label: c.name,
        hint: c.code,
        group: hasCustom ? t(c.source === "custom" ? "pickers.packageGroup.custom" : "pickers.packageGroup.standard") : undefined,
        description: c.archived ? t("pickers.packageArchived") : c.tooLong ? t("pickers.packageTooLong") : undefined,
        // Too long for a record: listed, not usable (unless a record already holds it).
        disabled: c.tooLong && c.code !== value,
      })),
    [choices, hasCustom, t, value],
  );
  const selectedOption = value && !options.some((o) => o.value === value) ? { value, label: value, hint: value } : undefined;
  return <Combobox {...rest} value={value} onChange={onChange} options={options} loading={loading} selectedOption={selectedOption} leading={<IconBox size={14} />} placeholder={rest.placeholder ?? t("pickers.package")} />;
}

export function ContainerTypePicker({ value, onChange, ...rest }: PickerProps) {
  const t = useUiT();
  const { data, isLoading } = useContainerTypes();
  const options = useMemo<Option[]>(
    () => (data ?? []).map((c) => ({ value: c.code, label: c.description.charAt(0).toUpperCase() + c.description.slice(1), hint: c.code, group: t(`pickers.containerGroup.${c.type_group}`), description: t("pickers.teu", { teu: c.teu }), keywords: `${c.length_ft}ft ${c.is_reefer ? "reefer" : ""}` })),
    [data, t],
  );
  return <Combobox {...rest} value={value} onChange={onChange} options={options} loading={isLoading} leading={<IconContainer size={14} />} listMinWidth={340} placeholder={rest.placeholder ?? t("pickers.container")} />;
}

/* ------------------------------------------------------- Payment term */

export function PaymentTermPicker({ value, onChange, ...rest }: PickerProps) {
  const t = useUiT();
  const { data, isLoading } = usePaymentTerms();
  const options = useMemo<Option[]>(() => (data ?? []).map((p) => ({ value: p.id, label: p.name, description: p.description })), [data]);
  return <Combobox {...rest} value={value} onChange={onChange} options={options} loading={isLoading} listMinWidth={320} placeholder={rest.placeholder ?? t("pickers.paymentTerm")} />;
}

/* -------------------------------------------------------------- Party */

function partyOption(p: PartyRead, t: (k: string, v?: Record<string, string | number>) => string): Option {
  return {
    value: p.id,
    label: p.display_name ?? p.legal_name,
    description: [p.roles.map((r) => t(`pickers.role.${r}`)).join(", "), p.tax_ids[0]?.value].filter(Boolean).join(" · "),
    hint: p.country,
    keywords: `${p.legal_name} ${p.tax_ids.map((x) => x.value).join(" ")}`,
    leading: <Flag country={p.country} size={18} />,
  };
}

/** Search parties by name, tax id or role; create one inline when it doesn't exist yet. */
export function PartyPicker({ value, onChange, role, allowCreate = true, defaultCountry, ...rest }: PickerProps & { role?: PartyRole; allowCreate?: boolean; defaultCountry?: string }) {
  const t = useUiT();
  const [q, setQ] = useState("");
  const search = usePartySearch(q, { role });
  const current = useParty(value || null);
  const [draft, setDraft] = useState<string | null>(null);
  const options = useMemo(() => (search.data ?? []).map((p) => partyOption(p, t)), [search.data, t]);
  return (
    <>
      <Combobox
        {...rest}
        value={value}
        onChange={onChange}
        options={options}
        serverFiltered
        onQueryChange={setQ}
        loading={search.isFetching}
        selectedOption={current.data ? partyOption(current.data as PartyRead, t) : undefined}
        listMinWidth={340}
        placeholder={rest.placeholder ?? t("pickers.party")}
        create={allowCreate ? { label: (name) => t("pickers.createParty", { name, role: role ? t(`pickers.role.${role}`).toLowerCase() : t("pickers.role.party") }), onCreate: (name) => setDraft(name) } : undefined}
      />
      {draft !== null && (
        <CreatePartyDialog
          name={draft}
          role={role}
          defaultCountry={defaultCountry}
          onClose={() => setDraft(null)}
          onCreated={(p) => {
            setDraft(null);
            onChange(p.id, partyOption(p, t));
          }}
        />
      )}
    </>
  );
}

const ROLE_CHOICES: PartyRole[] = ["customer", "supplier", "freight_forwarder", "customs_broker", "shipping_line", "bank"];

function CreatePartyDialog({ name, role, defaultCountry, onClose, onCreated }: { name: string; role?: PartyRole; defaultCountry?: string; onClose: () => void; onCreated: (p: PartyRead) => void }) {
  const t = useUiT();
  const create = useCreateParty();
  const [legal, setLegal] = useState(name);
  const [country, setCountry] = useState(defaultCountry ?? "");
  const [r, setR] = useState<PartyRole>(role ?? "customer");
  const [tried, setTried] = useState(false);
  const submit = () => {
    setTried(true);
    if (!legal.trim() || !country) return;
    create.mutate({ legal_name: legal.trim(), country, roles: [r] }, { onSuccess: (p) => onCreated(p as PartyRead) });
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("pickers.newParty.title")}
      description={t("pickers.newParty.description")}
      size="sm"
      dismissible={!create.isPending}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("dialog.cancel")}
          </Button>
          <Button variant="primary" loading={create.isPending} onClick={submit}>
            {t("pickers.newParty.create", { name: legal.trim() || name })}
          </Button>
        </>
      }
    >
      <DialogBody className="flex flex-col gap-4">
        <TextInput label={t("pickers.newParty.legalName")} value={legal} onChange={setLegal} required autoFocus error={tried && !legal.trim() ? t("pickers.newParty.nameRequired") : undefined} />
        <CountryPicker label={t("pickers.newParty.country")} value={country} onChange={setCountry} required error={tried && !country ? t("pickers.newParty.countryRequired") : undefined} />
        {!role && (
          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium text-ink-2">{t("pickers.newParty.role")}</span>
            <RadioGroup label={t("pickers.newParty.role")} value={r} onChange={setR} orientation="horizontal" options={ROLE_CHOICES.map((x) => ({ value: x, label: t(`pickers.role.${x}`) }))} />
          </div>
        )}
        {create.error && <p className="m-0 text-[12.5px] text-block-ink">{create.error.message}</p>}
      </DialogBody>
    </Dialog>
  );
}

/* ------------------------------------------------------------ Contact */

export function ContactPicker({ value, onChange, partyId, ...rest }: PickerProps & { partyId: string | null | undefined }) {
  const t = useUiT();
  const { data, isLoading } = useContacts(partyId);
  const options = useMemo<Option[]>(
    () => (data ?? []).map((c) => ({ value: c.id, label: c.name, description: [c.title, c.email ?? c.phone].filter(Boolean).join(" · "), hint: c.is_primary ? t("pickers.primary") : undefined, leading: <Avatar name={c.name} size="xs" /> })),
    [data, t],
  );
  return <Combobox {...rest} value={value} onChange={onChange} options={options} loading={isLoading} disabled={rest.disabled || !partyId} placeholder={partyId ? (rest.placeholder ?? t("pickers.contact")) : t("pickers.contactNeedsParty")} emptyText={t("pickers.noContacts")} />;
}

/* ------------------------------------------------------------ Product */

export function ProductPicker({ value, onChange, ...rest }: PickerProps) {
  const t = useUiT();
  const [q, setQ] = useState("");
  const search = useProductSearch(q);
  const [picked, setPicked] = useState<Option | undefined>();
  const options = useMemo<Option[]>(
    () => (search.data ?? []).map((p) => ({ value: p.id, label: p.name, hint: p.sku, description: [p.hs_code ? `HS ${p.hs_code}` : null, unitLabel(p.unit), p.is_dg ? t("pickers.dg") : null].filter(Boolean).join(" · "), leading: <IconBox size={15} className="text-ink-4" /> })),
    [search.data, t],
  );
  return (
    <Combobox
      {...rest}
      value={value}
      onChange={(v, o) => {
        setPicked(o);
        onChange(v, o);
      }}
      options={options}
      serverFiltered
      onQueryChange={setQ}
      loading={search.isFetching}
      selectedOption={picked}
      listMinWidth={340}
      placeholder={rest.placeholder ?? t("pickers.product")}
    />
  );
}

/* --------------------------------------------------------------- User */

export function UserPicker({ value, onChange, ...rest }: PickerProps) {
  const t = useUiT();
  const options = useMemberOptions();
  return <Combobox {...rest} value={value} onChange={onChange} options={options.list} loading={options.loading} leading={<IconUser size={14} />} placeholder={rest.placeholder ?? t("pickers.user")} />;
}

/** Several people (watchers, assignees). */
export function UsersPicker({ value, onChange, ...rest }: Omit<PickerProps, "value" | "onChange"> & { value: string[]; onChange: (v: string[]) => void }) {
  const t = useUiT();
  const options = useMemberOptions();
  return <MultiSelect {...rest} value={value} onChange={onChange} options={options.list} loading={options.loading} placeholder={rest.placeholder ?? t("pickers.users")} />;
}

function useMemberOptions() {
  const t = useUiT();
  const { data, isLoading } = useMembers();
  const list = useMemo<Option[]>(
    () => (data ?? []).map((m) => ({ value: m.user_id, label: m.full_name, description: m.email, hint: t(`pickers.memberRole.${m.role}`), disabled: m.status === "disabled", leading: <Avatar name={m.full_name} size="xs" />, keywords: m.email })),
    [data, t],
  );
  return { list, loading: isLoading };
}

/* ------------------------------------------------------------- Record */

const RECORD_ICON: Partial<Record<SubjectType, ReactNode>> = { party: <IconUser size={14} />, product: <IconBox size={14} />, shipment: <IconContainer size={14} /> };

/** Any record by reference or name (link a message to a shipment, a task to an invoice…). */
export function RecordPicker({ value, onChange, types, ...rest }: PickerProps & { types?: SubjectType[] }) {
  const t = useUiT();
  const [q, setQ] = useState("");
  const search = useRecordSearch(q, { types });
  const [picked, setPicked] = useState<Option | undefined>();
  const options = useMemo<Option[]>(
    () => (search.data ?? []).map((h) => ({ value: `${h.subject_type}:${h.subject_id}`, label: h.subject.label, hint: h.matched_text, group: h.subject.type_label, leading: <span className="text-ink-4">{RECORD_ICON[h.subject_type] ?? <IconDoc size={14} />}</span> })),
    [search.data],
  );
  return (
    <Combobox
      {...rest}
      value={value}
      onChange={(v, o) => {
        setPicked(o);
        onChange(v, o);
      }}
      options={options}
      serverFiltered
      onQueryChange={setQ}
      loading={search.isFetching}
      selectedOption={picked}
      listMinWidth={360}
      placeholder={rest.placeholder ?? t("pickers.record")}
      emptyText={q.trim() ? t("combobox.noMatches") : t("pickers.recordHint")}
    />
  );
}
