"use client";

// PTY-03e Terms and credit — the defaults new quotes and orders start from (inline edit, If-Match), and the credit
// limit with its history and the live exposure against it (P1); PTY-11 Credit limit.
import { useMemo, useState } from "react";
import { Button, Callout, ConfirmDialog, EmptyState, Skeleton, useToast } from "@/components/ui";
import { IconPlus } from "@/components/ui/icons";
import { DateText, ErrorPanel, FieldList, HiddenForRole, InlineField, MoneyText, NotStated, StatusText, type FieldSpec, type FormValues } from "@/components/patterns";
import { usePermission } from "@/lib/permissions";
import { useErrorText } from "@/lib/i18n/errors";
import { ApiError, apiErrorFrom } from "@/lib/api/core/errors";
import { formatMoney } from "@/lib/format";
import { useCurrencies, useIncoterms } from "@/lib/api/reference";
import { useArchiveCreditLimit, useCreateCreditLimit, useCreditLimits, useUpdateCreditLimit, usePartyExposure, type Channel, type CreditLimitSource, type Incoterm, type PartyCreditLimit, type PartyCreditLimitUpdate, type PartyDetail } from "@/lib/api/parties";
import { bindingLimit, compareDecimal, isPositive, NEAR_LIMIT_PCT, sumBase, today, validateCreditLimit } from "@/lib/api/parties/logic";
import { usePartyWrite } from "./use-party-write";
import { FormDrawer, Section, issuesToErrors, languageName, languageOptions, orNull, usePartiesT } from "./shared";

const CHANNELS: Channel[] = ["email", "whatsapp", "phone", "portal"];
const SOURCES: CreditLimitSource[] = ["internal", "credit_insurer"];

export function PartyTerms({ party: p, readOnly }: { party: PartyDetail; readOnly: boolean }) {
  const t = usePartiesT();
  const write = usePartyWrite(p);
  const currencies = useCurrencies();
  const incoterms = useIncoterms();
  const canFinanceWrite = usePermission("finance:write");
  const currencyOptions = useMemo(() => (currencies.data ?? []).map((c) => ({ value: c.code, label: `${c.code} · ${c.name}` })), [currencies.data]);
  const incotermOptions = useMemo(() => (incoterms.data ?? []).map((i) => ({ value: i.code, label: `${i.code} · ${i.name}` })), [incoterms.data]);
  const pair = (amount: string | null, currency: string | null) => (!!amount !== !!currency ? t("issues.credit_limit_pair") : null);

  return (
    <div className="flex flex-col gap-5">
      <Section title={t("terms.defaults")} description={t("terms.defaultsHelp")}>
        <div className="px-4 py-1 md:px-5">
          <FieldList>
            <InlineField
              label={t("fields.currency")}
              value={p.default_currency ?? ""}
              display={p.default_currency ?? <NotStated />}
              field={{ type: "select", options: currencyOptions }}
              readOnly={readOnly}
              onSave={(v) => write.save({ default_currency: v || null })}
            />
            <InlineField
              label={t("fields.incoterm")}
              value={p.default_incoterm ?? ""}
              display={p.default_incoterm ?? <NotStated />}
              field={{ type: "select", options: incotermOptions }}
              readOnly={readOnly}
              onSave={(v) => write.save({ default_incoterm: (v || null) as Incoterm | null })}
            />
            <InlineField
              label={t("fields.incotermPlace")}
              value={p.default_incoterm_place ?? ""}
              display={p.default_incoterm_place ?? <NotStated />}
              field={{ type: "text", maxLength: 120, placeholder: t("fields.incotermPlaceHint") }}
              readOnly={readOnly}
              onSave={(v) => write.save({ default_incoterm_place: v.trim() || null })}
            />
            <InlineField
              label={t("fields.paymentTerms")}
              value={p.payment_terms_days === null ? "" : String(p.payment_terms_days)}
              display={p.payment_terms_days === null ? <NotStated /> : t("values.days", { count: p.payment_terms_days })}
              field={{ type: "number", min: "0", max: "365", unit: t("fields.days") }}
              readOnly={readOnly}
              onSave={(v) => write.save({ payment_terms_days: v === "" ? null : Number.parseInt(v, 10) })}
            />
            <InlineField
              label={t("fields.channel")}
              value={p.preferred_channel ?? ""}
              display={p.preferred_channel ? t(`channels.${p.preferred_channel}`) : <NotStated />}
              field={{ type: "select", options: CHANNELS.map((c) => ({ value: c, label: t(`channels.${c}`) })) }}
              readOnly={readOnly}
              onSave={(v) => write.save({ preferred_channel: (v || null) as Channel | null })}
            />
            <InlineField
              label={t("fields.language")}
              value={p.language ?? ""}
              display={p.language ? languageName(p.language) : <NotStated />}
              field={{ type: "select", options: languageOptions(p.language) }}
              readOnly={readOnly}
              onSave={(v) => write.save({ language: v || null })}
            />
            <InlineField
              label={t("fields.creditLimit")}
              value={p.credit_limit_amount ?? ""}
              display={p.credit_limit_amount && p.credit_limit_currency ? <MoneyText value={{ amount: p.credit_limit_amount, currency: p.credit_limit_currency }} /> : <NotStated />}
              field={{ type: "decimal", scale: 3, validate: (v) => (v && !isPositive(v) ? t("issues.credit_limit_positive") : pair(v || null, p.credit_limit_currency)) }}
              readOnly={readOnly || !canFinanceWrite}
              onSave={(v) => write.save({ credit_limit_amount: v || null })}
            />
            <InlineField
              label={t("fields.creditLimitCurrency")}
              value={p.credit_limit_currency ?? ""}
              display={p.credit_limit_currency ?? <NotStated />}
              field={{ type: "select", options: currencyOptions, validate: (v) => pair(p.credit_limit_amount, v || null) }}
              readOnly={readOnly || !canFinanceWrite}
              onSave={(v) => write.save({ credit_limit_currency: v || null })}
            />
          </FieldList>
        </div>
      </Section>
      <CreditSection party={p} readOnly={readOnly} />
      {write.dialog}
    </div>
  );
}

const STATUS_TONE = { active: "ok", upcoming: "info", expired: "neutral" } as const;
const EXPOSURE_KEY = { no_limit: "no_limit", within_limit: "within_limit", over_limit: "over_limit", unknown: "unknown" } as const;

function CreditSection({ party: p, readOnly }: { party: PartyDetail; readOnly: boolean }) {
  const t = usePartiesT();
  const toast = useToast();
  const errorText = useErrorText();
  // The backend's read routes allow finance:read or approvals:decide.
  const canSeeFinance = usePermission("finance:read");
  const canDecide = usePermission("approvals:decide");
  const canSee = canSeeFinance || canDecide;
  const canSet = usePermission("finance:write");
  const limits = useCreditLimits(canSee ? p.id : null);
  const exposure = usePartyExposure(canSee ? p.id : null);
  const archive = useArchiveCreditLimit(p.id);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<PartyCreditLimit | null>(null);
  const [archiving, setArchiving] = useState<PartyCreditLimit | null>(null);
  const e = exposure.data;
  const binding = e ? bindingLimit(e) : null;
  const pctText = binding?.utilisation_pct ?? null;
  const pct = pctText ? Math.min(100, Math.max(0, Number(pctText))) : 0;
  const tone = e?.status === "over_limit" ? "block" : pctText && compareDecimal(pctText, NEAR_LIMIT_PCT) >= 0 ? "warn" : "ok";
  const base = e?.base_currency ?? "";
  const sum = (xs: NonNullable<typeof e>["open_orders"]) => ({ amount: sumBase(xs, base), currency: base });
  const live = (l: PartyCreditLimit) => !l.archived_at && l.state !== "expired";
  const remove = (l: PartyCreditLimit) =>
    archive.mutateAsync({ id: l.id, version: l.version }).then(
      () => toast(t("credit.archived"), { tone: "ok" }),
      (err) => toast(errorText(err), { tone: "block" }),
    );

  return (
    <Section
      title={t("credit.title")}
      description={t("credit.description")}
      actions={
        canSet &&
        !readOnly && (
          <Button size="sm" variant="secondary" icon={<IconPlus size={14} />} onClick={() => setAdding(true)}>
            {t("credit.set")}
          </Button>
        )
      }
    >
      {!canSee ? (
        <div className="px-4 py-4 md:px-5">
          <HiddenForRole permission="finance:read" />
        </div>
      ) : (
        <div className="flex flex-col gap-5 px-4 py-4 md:px-5">
          {exposure.isLoading ? (
            <Skeleton className="h-24" />
          ) : exposure.error ? (
            <ErrorPanel error={exposure.error} onRetry={() => void exposure.refetch()} compact />
          ) : e ? (
            <div className="flex flex-col gap-3" aria-label={t("credit.exposureTitle")}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-[13px] font-medium text-ink-2">
                  {t("credit.exposureTitle")}{" "}
                  <span className="font-normal text-ink-4">
                    · {t("credit.asOf")} <DateText value={e.as_of} />
                  </span>
                </span>
                <StatusText tone={e.status === "no_limit" || e.status === "unknown" ? "neutral" : tone}>{t(`credit.exposure.${EXPOSURE_KEY[e.status]}`)}</StatusText>
              </div>
              {binding?.utilisation_pct && (
                <div className="flex flex-col gap-1.5">
                  <div
                    role="meter"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(pct)}
                    aria-label={t("credit.utilisation")}
                    className="h-2 overflow-hidden rounded-full bg-subtle"
                  >
                    <div className={`h-full rounded-full transition-[width] duration-300 ${tone === "block" ? "bg-block" : tone === "warn" ? "bg-warn" : "bg-ok"}`} style={{ width: `${pct}%` }} />
                  </div>
                  <span className="text-[12px] text-ink-4 tabular">{t("credit.used", { pct: binding.utilisation_pct })}</span>
                </div>
              )}
              <dl className="m-0 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 xl:grid-cols-6">
                {[
                  [t("credit.limit"), binding ? { amount: binding.amount, currency: binding.currency } : null],
                  [t("credit.openOrders"), sum(e.open_orders)],
                  [t("credit.receivables"), sum(e.unpaid_invoices)],
                  [t("credit.shippedNotInvoiced"), sum(e.shipped_not_invoiced)],
                  [t("credit.exposureTotal"), { amount: e.total, currency: base }],
                  [t("credit.available"), e.headroom != null ? { amount: e.headroom, currency: base } : null],
                ].map(([label, m]) => (
                  <div key={label as string} className="flex min-w-0 flex-col gap-0.5">
                    <dt className="text-[11.5px] font-medium uppercase tracking-[0.05em] text-ink-4">{label as string}</dt>
                    <dd className={`m-0 text-[14px] ${m && typeof m === "object" && "amount" in m && compareDecimal(m.amount, "0") < 0 ? "text-block-ink" : "text-ink"}`}>
                      {m && typeof m === "object" ? <MoneyText value={m} /> : <NotStated />}
                    </dd>
                  </div>
                ))}
              </dl>
              {!!e.unconverted?.length && (
                <Callout tone="warn" title={t("credit.unconvertedTitle")}>
                  {t("credit.unconvertedBody", { amounts: e.unconverted.map((u) => formatMoney({ amount: u.amount, currency: u.currency })).join(", ") })}
                </Callout>
              )}
            </div>
          ) : null}

          <div className="flex flex-col gap-2">
            <h3 className="m-0 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-ink-4">{t("credit.history")}</h3>
            {limits.isLoading ? (
              <Skeleton className="h-16" />
            ) : limits.error ? (
              <ErrorPanel error={limits.error} onRetry={() => void limits.refetch()} compact />
            ) : !limits.data?.length ? (
              <EmptyState compact title={t("credit.emptyTitle")}>
                {t("credit.emptyBody")}
              </EmptyState>
            ) : (
              <ul className="m-0 flex list-none flex-col divide-y divide-line-soft rounded-card border border-hairline p-0">
                {limits.data.map((l) => (
                  <LimitRow key={l.id} limit={l} onEdit={canSet && !readOnly && live(l) ? () => setEditing(l) : undefined} onArchive={canSet && !readOnly && live(l) ? () => setArchiving(l) : undefined} />
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
      {adding && <CreditLimitDrawer party={p} open onClose={() => setAdding(false)} />}
      {editing && <CreditLimitDrawer party={p} limit={editing} open onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={!!archiving}
        onClose={() => setArchiving(null)}
        title={t("credit.archiveTitle")}
        confirmLabel={t("credit.archive")}
        tone="danger"
        onConfirm={async () => {
          if (archiving) await remove(archiving);
          setArchiving(null);
        }}
      >
        {archiving && t("credit.archiveBody", { amount: formatMoney({ amount: archiving.amount, currency: archiving.currency }) })}
      </ConfirmDialog>
    </Section>
  );
}

function LimitRow({ limit: l, onEdit, onArchive }: { limit: PartyCreditLimit; onEdit?: () => void; onArchive?: () => void }) {
  const t = usePartiesT();
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3.5 py-2.5 text-[13px]">
      <MoneyText value={{ amount: l.amount, currency: l.currency }} className="min-w-28 font-medium" />
      <span className="min-w-0 flex-1 text-ink-3">
        {l.source_label || t(`credit.sources.${l.source}`)}
        {l.insurer_name && ` · ${l.insurer_name}`}
        {l.policy_reference && <span className="mono ms-1.5 whitespace-nowrap text-[12px] text-ink-4">{l.policy_reference}</span>}
      </span>
      <span className="text-[12.5px] text-ink-4">
        {l.valid_from ? <DateText value={l.valid_from} /> : <NotStated />} – {l.valid_to ? <DateText value={l.valid_to} /> : t("credit.openEnded")}
      </span>
      <StatusText tone={STATUS_TONE[l.state]}>{t(`credit.statuses.${l.state === "upcoming" ? "scheduled" : l.state}`)}</StatusText>
      {onEdit && (
        <Button size="sm" variant="ghost" onClick={onEdit} aria-label={t("credit.editLabel", { amount: formatMoney({ amount: l.amount, currency: l.currency }) })}>
          {t("actions.edit")}
        </Button>
      )}
      {onArchive && (
        <Button size="sm" variant="ghost" onClick={onArchive} aria-label={t("credit.archiveLabel", { amount: formatMoney({ amount: l.amount, currency: l.currency }) })}>
          {t("credit.archive")}
        </Button>
      )}
    </li>
  );
}

/** PTY-11 Credit limit — amount and currency, who set it (you, an insurer, an export credit agency, a bank). */
export function CreditLimitDrawer({ party, limit, open, onClose }: { party: PartyDetail; limit?: PartyCreditLimit; open: boolean; onClose: () => void }) {
  const t = usePartiesT();
  const toast = useToast();
  const create = useCreateCreditLimit(party.id);
  const update = useUpdateCreditLimit(party.id);
  const fields = useMemo<FieldSpec[]>(
    () => [
      { name: "amount", label: t("credit.fields.amount"), type: "money", required: true, currencyField: "currency", currencies: [...new Set([party.credit_limit_currency, party.default_currency, "USD", "EUR", "GBP", "AED", "INR", "JPY", "CNY", "BRL"].filter((x): x is string => !!x))] },
      { name: "source", label: t("credit.fields.source"), type: "select", required: true, hidden: () => !!limit, options: SOURCES.map((s) => ({ value: s, label: t(`credit.sources.${s}`) })) },
      { name: "insurer_name", label: t("credit.fields.provider"), type: "text", hidden: (v) => v.source === "internal", placeholder: t("credit.fields.providerHint") },
      { name: "policy_reference", label: t("credit.fields.policyRef"), type: "text", hidden: (v) => v.source === "internal" },
      { name: "valid_from", label: t("credit.fields.validFrom"), type: "date", required: true },
      { name: "valid_to", label: t("credit.fields.validTo"), type: "date" },
      { name: "conditions", label: t("credit.fields.conditions"), type: "textarea", span: 2, maxLength: 1000 },
    ],
    [t, limit, party.credit_limit_currency, party.default_currency],
  );
  const initial = useMemo<FormValues>(
    () =>
      limit
        ? { amount: limit.amount, currency: limit.currency, source: limit.source, insurer_name: limit.insurer_name ?? "", policy_reference: limit.policy_reference ?? "", valid_from: limit.valid_from ?? "", valid_to: limit.valid_to ?? "", conditions: limit.conditions ?? "" }
        : { currency: party.credit_limit_currency ?? party.default_currency ?? "USD", source: "internal", valid_from: today() },
    [party, limit],
  );
  const body = (v: FormValues) => ({
    amount: String(v.amount ?? ""),
    currency: String(v.currency ?? ""),
    source: String(v.source ?? "internal") as CreditLimitSource,
    insurer_name: v.source === "internal" ? null : orNull(v.insurer_name),
    policy_reference: v.source === "internal" ? null : orNull(v.policy_reference),
    valid_from: String(v.valid_from ?? ""),
    valid_to: orNull(v.valid_to),
    conditions: orNull(v.conditions),
  });
  // The PATCH body has no `source`: a limit's source can't change (CreditLimitUpdate).
  const updateBody = (v: FormValues): PartyCreditLimitUpdate => {
    const { source: _source, ...rest } = body(v);
    void _source;
    return { ...rest, insurer_name: limit?.source === "internal" ? null : rest.insurer_name, policy_reference: limit?.source === "internal" ? null : rest.policy_reference };
  };
  return (
    <FormDrawer
      open={open}
      onClose={onClose}
      screen="PTY-11"
      title={limit ? t("credit.editTitle") : t("credit.setTitle")}
      description={limit ? t("credit.editDescription") : t("credit.setDescription")}
      fields={fields}
      initial={initial}
      submitLabel={limit ? t("form.saveChanges") : t("credit.set")}
      check={(v) => issuesToErrors(validateCreditLimit(body(v)), (i) => t(`credit.issues.${i.code}`))}
      onSubmit={async (v) => {
        try {
          if (limit) await update.mutateAsync({ limit, patch: updateBody(v) });
          else await create.mutateAsync(body(v));
        } catch (err) {
          // Two live limits from one source can't overlap: say what to do instead of the generic conflict.
          if (err instanceof ApiError && err.code === "credit_limit_overlap") throw apiErrorFrom({ ...err.problem, detail: t("credit.overlap") });
          throw err;
        }
        toast(t("credit.saved"), { tone: "ok" });
      }}
    />
  );
}
