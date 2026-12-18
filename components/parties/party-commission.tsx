"use client";

// AGT-01 Commission agreements — what a sales representative earns, on the representative's party record (Commission
// tab, shown for parties with that role). Create/edit in a drawer, archive with a notice when open orders still use it.
import { useMemo, useState } from "react";
import { Button, Callout, CountryPicker, countryName, CurrencyPicker, Dialog, DialogBody, EmptyState, MultiSelect, Skeleton, useToast } from "@/components/ui";
import { IconPlus } from "@/components/ui/icons";
import type { Option } from "@/components/ui/combobox";
import { ErrorPanel, HiddenForRole, StatusText, formatAbsolute, type FieldSpec, type FormValues } from "@/components/patterns";
import { usePermission, usePermissions, canSeeCosts } from "@/lib/permissions";
import { useErrorText } from "@/lib/i18n/errors";
import { ApiError } from "@/lib/api/core/errors";
import { useParties, useParty, type PartyDetail } from "@/lib/api/parties";
import { directoryName } from "@/lib/api/sales/directory";
import { useMe } from "@/lib/api/me/use-me";
import { todayIn } from "@/lib/api/payments/dates";
import { useAgentAgreements, useArchiveAgreement, useCreateAgreement, useUpdateAgreement } from "@/lib/api/commissions/hooks";
import { termValue, validateAgreement, withFieldError } from "@/lib/api/commissions/logic";
import { AGREEMENT_STATUSES, COMMISSION_BASES, EARNED_ON, isRateBasis, termsHidden, type CommissionAgreement, type CommissionAgreementCreate, type CommissionAgreementStatus, type CommissionBasis, type CommissionEarnedOn } from "@/lib/api/commissions/types";
import { partyName } from "@/lib/api/parties/logic";
import { trimDecimal } from "@/lib/api/setup/decimal";
import { FormDrawer, Section, issuesToErrors, orNull, usePartiesT } from "./shared";

const STATUS_TONE = { active: "ok", suspended: "warn", ended: "neutral" } as const;

function BuyerName({ id }: { id: string }) {
  const t = usePartiesT();
  const party = useParty(id);
  return <>{party.data ? partyName(party.data) : (directoryName("customer", id) ?? t("commission.buyerFallback"))}</>;
}

function Scope({ a }: { a: CommissionAgreement }) {
  const t = usePartiesT();
  if (!a.scope_buyer_ids.length && !a.scope_countries.length) return <>{t("commission.scopeAll")}</>;
  const buyers = a.scope_buyer_ids;
  return (
    <>
      {buyers.length > 0 && (
        <span title={t("commission.scopeBuyers", { count: buyers.length })}>
          {buyers.map((id, i) => (
            <span key={id}>
              {i > 0 && ", "}
              <BuyerName id={id} />
            </span>
          ))}
        </span>
      )}
      {buyers.length > 0 && a.scope_countries.length > 0 && " · "}
      {a.scope_countries.length > 0 && <span>{a.scope_countries.join(", ")}</span>}
    </>
  );
}

function Terms({ a }: { a: CommissionAgreement }) {
  const t = usePartiesT();
  if (termsHidden(a) || (isRateBasis(a.basis) ? a.rate_pct === null : a.amount === null)) return <HiddenForRole />;
  const value = termValue(a);
  return value === null ? <HiddenForRole /> : <>{t(`commission.terms.${a.basis}`, { value })}</>;
}

export function PartyCommission({ party, readOnly }: { party: PartyDetail; readOnly: boolean }) {
  const t = usePartiesT();
  const toast = useToast();
  const errorText = useErrorText();
  const list = useAgentAgreements(party.id);
  const archive = useArchiveAgreement();
  const { permissions } = usePermissions();
  const canMaster = usePermission("master:write");
  const rows = list.data ?? [];
  const hidden = rows.some(termsHidden) || !canSeeCosts(permissions);
  const canEdit = !readOnly && canMaster && !hidden;
  const [editing, setEditing] = useState<CommissionAgreement | "new" | null>(null);
  const [archiving, setArchiving] = useState<CommissionAgreement | null>(null);
  const [inUse, setInUse] = useState<string[] | null>(null);

  const closeArchive = () => {
    setArchiving(null);
    setInUse(null);
  };
  const confirmArchive = async () => {
    if (!archiving) return;
    try {
      await archive.mutateAsync(archiving);
      toast(t("commission.archived"), { tone: "ok" });
      closeArchive();
    } catch (err) {
      if (err instanceof ApiError && err.code === "agreement_in_use") {
        const refs = err.problem.details?.sales_orders;
        setInUse(Array.isArray(refs) ? refs.map(String) : []);
      } else {
        toast(errorText(err), { tone: "block" });
      }
    }
  };

  return (
    <Section
      title={t("commission.title")}
      description={t("commission.description")}
      count={list.data ? rows.length : null}
      actions={
        canEdit && (
          <Button size="sm" variant="secondary" icon={<IconPlus size={14} />} onClick={() => setEditing("new")}>
            {t("commission.add")}
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-3 px-4 py-4 md:px-5">
        {hidden && rows.length > 0 && <p className="m-0 text-[12.5px] text-ink-4">{t("commission.hiddenNote")}</p>}
        {list.isLoading ? (
          <Skeleton className="h-24" />
        ) : list.error ? (
          <ErrorPanel error={list.error} onRetry={() => void list.refetch()} compact />
        ) : !rows.length ? (
          <EmptyState compact title={t("commission.emptyTitle")}>
            {t("commission.emptyBody")}
          </EmptyState>
        ) : (
          <ul className="m-0 flex list-none flex-col divide-y divide-line-soft rounded-card border border-hairline p-0">
            {rows.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3.5 py-2.5 text-[13px]">
                <div className="flex min-w-0 flex-1 basis-64 flex-col gap-0.5">
                  <span className="font-medium text-ink" dir="auto">
                    {a.name}
                  </span>
                  <span className="text-ink-3">
                    <Scope a={a} />
                  </span>
                  <span className="text-ink-3">
                    <Terms a={a} /> · {t(`commission.earned.${a.earned_on}`)}
                  </span>
                  <span className="text-[12.5px] text-ink-4">
                    {t("commission.validFrom", { date: formatAbsolute(a.valid_from) })}
                    {a.valid_to && ` · ${t("commission.validTo", { date: formatAbsolute(a.valid_to) })}`}
                  </span>
                </div>
                <StatusText tone={STATUS_TONE[a.status]}>{t(`commission.status.${a.status}`)}</StatusText>
                {canEdit && (
                  <span className="flex items-center gap-1">
                    <Button size="sm" variant="ghost" onClick={() => setEditing(a)} aria-label={t("commission.editLabel", { name: a.name })}>
                      {t("commission.edit")}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setArchiving(a)} aria-label={t("commission.archiveLabel", { name: a.name })}>
                      {t("commission.archive")}
                    </Button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {editing && <AgreementDrawer party={party} agreement={editing === "new" ? undefined : editing} open onClose={() => setEditing(null)} />}
      <Dialog
        open={!!archiving}
        onClose={closeArchive}
        title={t("commission.archiveTitle")}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={closeArchive}>
              {t("form.cancel")}
            </Button>
            {!inUse && (
              <Button variant="primary" loading={archive.isPending} onClick={() => void confirmArchive()}>
                {t("commission.archiveConfirm")}
              </Button>
            )}
          </>
        }
      >
        <DialogBody className="flex flex-col gap-3">
          {archiving && <p className="m-0 text-[13.5px] text-ink-2">{t("commission.archiveBody", { name: archiving.name })}</p>}
          {inUse && (
            <Callout tone="warn" title={t("commission.inUseTitle")}>
              {t("commission.inUseBody", { refs: inUse.join(", ") })}
            </Callout>
          )}
        </DialogBody>
      </Dialog>
    </Section>
  );
}

/** Buyers in scope: a multi-picker over customers; the form keeps the ids as one comma-separated value. */
function BuyersField({ id, value, onChange, disabled }: { id: string; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const t = usePartiesT();
  const [q, setQ] = useState("");
  const search = useParties({ role: "customer", q: q.trim() || undefined }, { limit: 25 });
  const ids = useMemo(() => value.split(",").filter(Boolean), [value]);
  const options = useMemo<Option[]>(() => search.items.map((p) => ({ value: p.id, label: partyName(p), hint: p.country })), [search.items]);
  const selected = useMemo<Option[]>(() => ids.map((i) => options.find((o) => o.value === i) ?? { value: i, label: directoryName("customer", i) ?? t("commission.buyerFallback") }), [ids, options, t]);
  return <MultiSelect id={id} value={ids} onChange={(v) => onChange(v.join(","))} options={options} selectedOptions={selected} serverFiltered onQueryChange={setQ} loading={search.query.isFetching} disabled={disabled} />;
}

const csv = (v: unknown) =>
  String(v ?? "")
    .split(/[,\s]+/)
    .map((c) => c.trim().toUpperCase())
    .filter(Boolean);

/** The create/edit drawer: rate or amount and currency follow the basis; the server's field errors land on the fields. */
function AgreementDrawer({ party, agreement, open, onClose }: { party: PartyDetail; agreement?: CommissionAgreement; open: boolean; onClose: () => void }) {
  const t = usePartiesT();
  const toast = useToast();
  const create = useCreateAgreement();
  const update = useUpdateAgreement();
  const rateBasis = (v: FormValues) => !!v.basis && isRateBasis(v.basis as CommissionBasis);
  const fields = useMemo<FieldSpec[]>(
    () => [
      { name: "agent_id", label: t("commission.fields.representative"), type: "custom", span: 2, readOnly: true, render: () => <span className="text-[14px] text-ink-2">{partyName(party)}</span> },
      { name: "name", label: t("commission.fields.name"), type: "text", required: true, maxLength: 200, placeholder: t("commission.fields.namePlaceholder"), span: 2 },
      { name: "basis", label: t("commission.fields.basis"), type: "select", required: true, options: COMMISSION_BASES.map((b) => ({ value: b, label: t(`commission.basis.${b}`) })) },
      { name: "earned_on", label: t("commission.fields.earnedOn"), type: "select", required: true, options: EARNED_ON.map((e) => ({ value: e, label: t(`commission.earned.${e}`) })) },
      { name: "rate_pct", label: t("commission.fields.rate"), type: "decimal", scale: 4, unit: "%", hidden: (v) => !rateBasis(v) },
      { name: "amount", label: t("commission.fields.amount"), type: "decimal", scale: 4, hidden: (v) => rateBasis(v) },
      { name: "currency", label: t("commission.fields.currency"), type: "custom", hidden: (v) => rateBasis(v), render: (p) => <CurrencyPicker id={p.id} value={p.value} onChange={(v) => p.onChange(v)} invalid={p.invalid} disabled={p.disabled} /> },
      { name: "valid_from", label: t("commission.fields.validFrom"), type: "date", required: true },
      { name: "valid_to", label: t("commission.fields.validTo"), type: "date" },
      { name: "status", label: t("commission.fields.status"), type: "select", required: true, options: AGREEMENT_STATUSES.map((s) => ({ value: s, label: t(`commission.status.${s}`) })) },
      {
        name: "scope_countries",
        label: t("commission.fields.countries"),
        type: "custom",
        span: 2,
        help: t("commission.fields.countriesHelp"),
        render: (p) => (
          <MultiSelectCountries id={p.id} value={p.value} onChange={p.onChange} disabled={p.disabled} />
        ),
      },
      { name: "scope_buyer_ids", label: t("commission.fields.buyers"), type: "custom", span: 2, help: t("commission.fields.buyersHelp"), render: (p) => <BuyersField id={p.id} value={p.value} onChange={p.onChange} disabled={p.disabled} /> },
      { name: "notes", label: t("commission.fields.notes"), type: "textarea", span: 2, maxLength: 1000 },
    ],
    [t, party],
  );
  const zone = useMe().data?.tenant.timezone;
  const initial = useMemo<FormValues>(
    () =>
      agreement
        ? {
            name: agreement.name,
            basis: agreement.basis,
            earned_on: agreement.earned_on,
            rate_pct: agreement.rate_pct ? trimDecimal(agreement.rate_pct) : "",
            amount: agreement.amount ? trimDecimal(agreement.amount) : "",
            currency: agreement.currency ?? "",
            valid_from: agreement.valid_from,
            valid_to: agreement.valid_to ?? "",
            status: agreement.status,
            scope_countries: agreement.scope_countries.join(","),
            scope_buyer_ids: agreement.scope_buyer_ids.join(","),
            notes: agreement.notes ?? "",
          }
        : { basis: "fob_value", earned_on: "payment_received", status: "active", valid_from: todayIn(zone ?? "UTC"), scope_countries: "", scope_buyer_ids: "" },
    [agreement, zone],
  );
  const terms = (v: FormValues) => {
    const rate = isRateBasis(String(v.basis) as CommissionBasis);
    return { rate_pct: rate ? String(v.rate_pct ?? "").trim() : null, amount: rate ? null : String(v.amount ?? "").trim(), currency: rate ? null : orNull(v.currency) };
  };
  const body = (v: FormValues): Omit<CommissionAgreementCreate, "agent_id"> => ({
    name: String(v.name ?? "").trim(),
    basis: String(v.basis) as CommissionBasis,
    ...terms(v),
    earned_on: String(v.earned_on) as CommissionEarnedOn,
    status: String(v.status) as CommissionAgreementStatus,
    valid_from: String(v.valid_from ?? ""),
    valid_to: orNull(v.valid_to),
    notes: orNull(v.notes),
    scope_countries: csv(v.scope_countries),
    scope_buyer_ids: String(v.scope_buyer_ids ?? "").split(",").filter(Boolean),
  });
  const check = (v: FormValues) =>
    issuesToErrors(
      validateAgreement({
        name: String(v.name ?? ""),
        basis: (v.basis as CommissionBasis) ?? "",
        rate_pct: String(v.rate_pct ?? ""),
        amount: String(v.amount ?? ""),
        currency: String(v.currency ?? ""),
        valid_from: String(v.valid_from ?? ""),
        valid_to: String(v.valid_to ?? ""),
        scope_countries: csv(v.scope_countries),
      }),
      (i) => t(`commission.issues.${i.code}`),
    );
  return (
    <FormDrawer
      open={open}
      onClose={onClose}
      screen="AGT-01"
      title={agreement ? t("commission.editTitle") : t("commission.addTitle")}
      description={agreement ? t("commission.editDescription") : t("commission.addDescription")}
      fields={fields}
      initial={initial}
      submitLabel={t("commission.save")}
      check={check}
      onSubmit={async (v) => {
        try {
          if (agreement) await update.mutateAsync({ agreement, patch: body(v) });
          else await create.mutateAsync({ ...body(v), agent_id: party.id });
        } catch (err) {
          // Terms follow cost visibility: a refused write is the no-access state, not a field error.
          if (err instanceof ApiError && (err.kind === "costs_hidden" || err.kind === "forbidden")) throw new Error(t("commission.noAccess"));
          throw withFieldError(err, (v.basis as CommissionBasis) ?? "");
        }
        toast(t("commission.saved"), { tone: "ok" });
      }}
    />
  );
}

/** Destination countries: several ISO codes, kept in the form as one comma-separated value. */
function MultiSelectCountries({ id, value, onChange, disabled }: { id: string; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const t = usePartiesT();
  const codes = useMemo(() => value.split(",").filter(Boolean), [value]);
  return (
    <div className="flex flex-col gap-2">
      <CountryPicker id={id} value="" onChange={(c) => (c && !codes.includes(c) ? onChange([...codes, c].join(",")) : undefined)} disabled={disabled} />
      {codes.length > 0 && (
        <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
          {codes.map((c) => (
            <li key={c}>
              <button type="button" disabled={disabled} onClick={() => onChange(codes.filter((x) => x !== c).join(","))} className="inline-flex h-7 items-center gap-1 rounded-chip border border-hairline bg-subtle px-2 text-[12.5px] text-ink-2 touch:h-11" aria-label={t("commission.removeCountry", { country: countryName(c) })}>
                {c}
                <span aria-hidden="true">×</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
