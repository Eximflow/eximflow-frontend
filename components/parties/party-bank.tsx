"use client";

// PTY-03d Bank accounts — payee and refund accounts held safely: nothing is paid to details that changed without
// a second person confirming them. PTY-06 Bank account (add/edit) and PTY-07 Verify bank change.
import { useMemo, useState, type ReactNode } from "react";
import { AiLabel, Confidence } from "@/components/ai";
import { Button, Callout, CountryPicker, CurrencyPicker, Dialog, DialogBody, DropdownMenu, EmptyState, IconButton, Skeleton, Tooltip, countryName, useToast } from "@/components/ui";
import { IconCheckCircle, IconLock, IconMore, IconPlus, IconShield } from "@/components/ui/icons";
import { DateText, ErrorPanel, RecordForm, StatusText, useForm, type FieldSpec, type FormValues } from "@/components/patterns";
import { useErrorText } from "@/lib/i18n/errors";
import { usePermission } from "@/lib/permissions";
import { formatDateTime } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { useAiFeature } from "@/lib/api/me";
import {
  useArchiveBankAccount,
  useBankAccounts,
  useCreateBankAccount,
  usePartyActor,
  usePartyFacts,
  usePersonName,
  useUpdateBankAccount,
  useVerifyBankAccount,
  type BankVerificationMethod,
  type PartyBankAccount,
  type PartyBankAccountCreate,
  type PartyBankAccountUpdate,
  type PartyDetail,
} from "@/lib/api/parties";
import {
  ROUTING_TYPES,
  VERIFICATION_METHODS,
  accountIdentifier,
  changesBankDetails,
  hasAccountIdentifier,
  ibanLength,
  normalizeBankValues,
  toFactView,
  usesIban,
  verifyNoteIssue,
  verifyRefusal,
  type BankAccountState,
  type BankIssueCode,
} from "@/lib/api/parties/logic";
import { FormDrawer, Section, orNull, usePartiesT, type PartiesT } from "./shared";

const STATE_TONE: Record<BankAccountState, "ok" | "warn" | "neutral"> = { payable: "ok", cooling: "warn", unverified: "warn", archived: "neutral" };

export function bankIssue(t: PartiesT, code: BankIssueCode, params: Record<string, string | number> = {}): string {
  return t(`bank.issues.${code}`, {
    country: String(params.country ? countryName(String(params.country)) : ""),
    expected: String(params.expected ? (String(params.expected).length === 2 ? countryName(String(params.expected)) : params.expected) : ""),
    actual: String(params.actual ? (String(params.actual).length === 2 ? countryName(String(params.actual)) : params.actual) : ""),
  });
}

export function PartyBank({ party }: { party: PartyDetail }) {
  const t = usePartiesT();
  const toast = useToast();
  const errorText = useErrorText();
  const accounts = useBankAccounts(party.id);
  const update = useUpdateBankAccount(party.id);
  const archive = useArchiveBankAccount(party.id);
  const canWrite = usePermission("bank:write");
  const archived = !!party.archived_at;
  const [editing, setEditing] = useState<PartyBankAccount | "new" | null>(null);
  const [verifying, setVerifying] = useState<PartyBankAccount | null>(null);
  const live = useMemo(() => (accounts.data ?? []).filter((a) => !a.archived_at), [accounts.data]);
  const byCurrency = useMemo(() => {
    const m = new Map<string, PartyBankAccount[]>();
    for (const a of live) m.set(a.currency, [...(m.get(a.currency) ?? []), a]);
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [live]);

  const makeDefault = (a: PartyBankAccount) =>
    update.mutate({ account: a, patch: { is_default: true } }, { onSuccess: () => toast(t("bank.madeDefault", { currency: a.currency }), { tone: "ok" }), onError: (e) => toast(errorText(e), { tone: "block" }) });
  const remove = (a: PartyBankAccount) => archive.mutate(a, { onSuccess: () => toast(t("bank.archived", { label: a.label }), { tone: "ok" }), onError: (e) => toast(errorText(e), { tone: "block" }) });

  return (
    <div className="flex flex-col gap-5">
      <BankProposals partyId={party.id} />
      <Section
        title={t("tabs.bank")}
        count={live.length || null}
        description={t("bank.description")}
        actions={
          canWrite &&
          !archived && (
            <Button size="sm" variant="secondary" icon={<IconPlus size={14} />} onClick={() => setEditing("new")}>
              {t("bank.add")}
            </Button>
          )
        }
      >
        {accounts.isLoading ? (
          <div className="grid gap-3 p-4 md:p-5 2xl:grid-cols-2">
            <Skeleton className="h-44" />
            <Skeleton className="h-44" />
          </div>
        ) : accounts.error ? (
          <div className="p-4">
            <ErrorPanel error={accounts.error} onRetry={() => void accounts.refetch()} compact />
          </div>
        ) : live.length === 0 ? (
          <EmptyState compact drawing="lock" title={t("bank.emptyTitle")} action={canWrite && !archived ? <Button size="sm" onClick={() => setEditing("new")}>{t("bank.add")}</Button> : undefined}>
            {t("bank.emptyBody")}
          </EmptyState>
        ) : (
          <div className="flex flex-col divide-y divide-line-soft">
            {byCurrency.map(([currency, list]) => (
              <section key={currency} aria-label={t("bank.inCurrency", { currency })} className="px-4 py-4 md:px-5">
                <h3 className="m-0 mb-3 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-ink-4">
                  <span className="mono">{currency}</span>
                </h3>
                <ul className="m-0 grid list-none gap-3 p-0 2xl:grid-cols-2">
                  {list.map((a) => (
                    <BankCard
                      key={a.id}
                      account={a}
                      canWrite={canWrite && !archived}
                      onEdit={() => setEditing(a)}
                      onVerify={() => setVerifying(a)}
                      onDefault={() => makeDefault(a)}
                      onArchive={() => remove(a)}
                    />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </Section>
      <BankAccountDrawer party={party} account={editing === "new" ? null : editing} existing={live} open={editing !== null} onClose={() => setEditing(null)} />
      {verifying && <VerifyDialog party={party} account={verifying} onClose={() => setVerifying(null)} />}
    </div>
  );
}

function Line({ label, children, mono }: { label: string; children: ReactNode; mono?: boolean }) {
  return (
    <div className="grid grid-cols-[8.5rem_minmax(0,1fr)] items-baseline gap-2 max-sm:grid-cols-1 max-sm:gap-0">
      <dt className="text-[12px] text-ink-4">{label}</dt>
      <dd className={`m-0 min-w-0 break-all text-[13px] text-ink-2 ${mono ? "mono" : ""}`}>{children}</dd>
    </div>
  );
}

function BankCard({ account: a, canWrite, onEdit, onVerify, onDefault, onArchive }: { account: PartyBankAccount; canWrite: boolean; onEdit: () => void; onVerify: () => void; onDefault: () => void; onArchive: () => void }) {
  const t = usePartiesT();
  const now = useNow(60_000);
  const actor = usePartyActor();
  const name = usePersonName();
  const state: BankAccountState = a.archived_at ? "archived" : a.verification_status !== "verified" ? "unverified" : a.payable ? "payable" : "cooling";
  const refusal = actor ? verifyRefusal(a, actor) : "no_permission";
  const hours = Math.max(0, Math.floor((now - Date.parse(a.details_changed_at)) / 3_600_000));
  const changedBy = name(a.details_changed_by) ?? t("bank.someone");
  return (
    <li aria-label={`${a.label} · ${a.currency}`} className="flex min-w-0 flex-col rounded-card border border-hairline bg-panel">
      <div className="flex items-start gap-3 px-3.5 pt-3.5">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="truncate text-[14px] font-medium text-ink">{a.label}</span>
            {a.is_default && <span className="rounded-full bg-subtle px-1.5 py-px text-[11px] font-semibold text-ink-3">{t("bank.default")}</span>}
          </span>
          <StatusText tone={STATE_TONE[state]}>{t(`bank.states.${state}`)}</StatusText>
        </div>
        {canWrite && (
          <DropdownMenu
            label={t("bank.actionsFor", { label: a.label })}
            trigger={<IconButton label={t("bank.actionsFor", { label: a.label })} icon={<IconMore size={16} />} size="sm" noTooltip className="max-md:size-11" />}
            items={[
              { key: "edit", label: t("bank.edit"), onSelect: onEdit },
              { key: "default", label: t("bank.makeDefault"), onSelect: onDefault, disabled: a.is_default },
              { kind: "separator", key: "s" },
              { key: "archive", label: t("bank.archive"), tone: "danger", onSelect: onArchive },
            ]}
          />
        )}
      </div>
      <dl className="m-0 flex flex-col gap-1.5 px-3.5 py-3">
        <Line label={t("bank.fields.bankName")}>{a.bank_name}</Line>
        <Line label={t("bank.fields.holder")}>
          <span dir="auto">{a.account_holder}</span>
        </Line>
        <Line label={a.iban ? t("bank.fields.iban") : t("bank.fields.accountNumber")} mono>
          <span className="inline-flex items-center gap-1.5" dir="ltr">
            {a.masked && <IconLock size={12} className="text-ink-4" aria-label={t("bank.maskedLabel")} />}
            {accountIdentifier(a)}
          </span>
        </Line>
        {a.swift_bic && (
          <Line label={t("bank.fields.swift")} mono>
            {a.swift_bic}
          </Line>
        )}
        {a.routing_code && (
          <Line label={ROUTING_TYPES[a.country]?.find((r) => r.type === a.routing_type)?.label ?? a.routing_type ?? t("bank.fields.routing")} mono>
            {a.routing_code}
          </Line>
        )}
        {a.intermediary_bank && (
          <Line label={t("bank.fields.intermediary")}>
            {a.intermediary_bank}
            {a.intermediary_swift && <span className="mono ms-1.5 text-ink-4">{a.intermediary_swift}</span>}
          </Line>
        )}
        <Line label={t("bank.fields.country")}>{countryName(a.country)}</Line>
      </dl>
      <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line-soft bg-sunken/60 px-3.5 py-2.5 text-[12.5px]">
        <div className="flex min-w-0 flex-1 items-start gap-2 text-ink-3">
          {state === "payable" || state === "cooling" ? (
            <IconCheckCircle size={14} className="mt-0.5 shrink-0 text-ok-ink" aria-hidden="true" />
          ) : (
            <IconShield size={14} className="mt-0.5 shrink-0 text-warn-ink" aria-hidden="true" />
          )}
          <span className="min-w-0">
            {a.verification_status === "verified" ? (
              <>
                {t("bank.verifiedBy", { name: name(a.verified_by) ?? t("bank.someone"), method: a.verification_method ? t(`bank.methods.${a.verification_method}`) : "" })} · <DateText value={a.verified_at} />
                {a.verification_note && <span className="block text-ink-4">“{a.verification_note}”</span>}
                {state === "cooling" && a.cooling_ends_at && <span className="block text-warn-ink">{t("bank.coolingUntil", { hours, time: formatDateTime(a.cooling_ends_at) })}</span>}
              </>
            ) : (
              <>
                {t("bank.changedBy", { name: changedBy })} · <DateText value={a.details_changed_at} mode="relative" />
                <span className="block text-ink-4">{t("bank.secondPerson")}</span>
              </>
            )}
          </span>
        </div>
        {a.verification_status !== "verified" &&
          (refusal ? (
            refusal === "no_permission" ? null : (
              <Tooltip content={t(`bank.refusals.${refusal}`)}>
                <span tabIndex={0} className="rounded-control focus-visible:outline-2">
                  <Button size="sm" variant="secondary" disabled aria-describedby={`refusal-${a.id}`} icon={<IconShield size={13} />}>
                    {t("bank.verify")}
                  </Button>
                  <span id={`refusal-${a.id}`} className="sr-only">
                    {t(`bank.refusals.${refusal}`)}
                  </span>
                </span>
              </Tooltip>
            )
          ) : (
            <Button size="sm" variant="primary" icon={<IconShield size={13} />} onClick={onVerify}>
              {t("bank.verify")}
            </Button>
          ))}
      </div>
      {a.verification_status !== "verified" && refusal && refusal !== "no_permission" && <p className="m-0 border-t border-line-soft px-3.5 py-2 text-[12px] text-ink-4">{t(`bank.refusals.${refusal}`)}</p>}
    </li>
  );
}

/** AI twin: a learned "bank details changed" fact is shown as a proposal with its evidence and is never applied. */
function BankProposals({ partyId }: { partyId: string }) {
  const t = usePartiesT();
  const memory = useAiFeature("memory");
  const facts = usePartyFacts(partyId, memory.enabled);
  const bankFacts = (facts.data ?? []).filter((f) => f.status === "proposed" && /\bbank\b|\biban\b|\baccount\b/i.test(f.text)).map(toFactView);
  if (!memory.enabled || !bankFacts.length) return null;
  return (
    <div className="flex flex-col gap-2">
      {bankFacts.map((f) => (
        <div key={f.id} role="note" className="flex items-start gap-3 rounded-card border border-warn-line bg-warn-tint px-3.5 py-3 text-[13px]">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <AiLabel>{t("facts.suggested")}</AiLabel>
              <Confidence value={f.confidence / 100} />
            </span>
            <span className="font-medium text-ink">{f.text}</span>
            {f.evidence.length > 0 && <span className="text-ink-4">{f.evidence.map((e) => e.label).join(" · ")}</span>}
            <span className="text-ink-2">{t("bank.proposalNever")}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

const IDENTIFIER_FIELDS = ["iban", "account_number", "swift_bic", "routing_code", "intermediary_swift"] as const;

/** PTY-06 Bank account — IBAN where the country uses one, else number + local routing; the BIC must match. */
export function BankAccountDrawer({ party, account, existing, open, onClose }: { party: PartyDetail; account: PartyBankAccount | null; existing: PartyBankAccount[]; open: boolean; onClose: () => void }) {
  const t = usePartiesT();
  const toast = useToast();
  const create = useCreateBankAccount(party.id);
  const update = useUpdateBankAccount(party.id);
  const [country, setCountry] = useState(account?.country ?? party.country);
  const iban = usesIban(country);
  const routing = ROUTING_TYPES[country] ?? [];
  const masked = !!account?.masked;
  const maskedHint = (v: string | null) => (masked && v ? t("bank.fields.keepMasked", { value: v }) : undefined);

  const fields = useMemo<FieldSpec[]>(() => {
    const account_ = t("bank.sections.account");
    const ids = t("bank.sections.identifiers");
    const mid = t("bank.sections.intermediary");
    return [
      { name: "label", label: t("bank.fields.label"), type: "text", required: true, maxLength: 80, placeholder: t("bank.fields.labelHint"), section: account_ },
      { name: "currency", label: t("bank.fields.currency"), type: "custom", required: true, section: account_, render: (p) => <CurrencyPicker id={p.id} value={p.value} invalid={p.invalid} disabled={p.disabled} onChange={(v) => p.onChange(v)} /> },
      {
        name: "country",
        label: t("bank.fields.country"),
        type: "custom",
        required: true,
        section: account_,
        render: (p) => (
          <CountryPicker
            id={p.id}
            value={p.value}
            invalid={p.invalid}
            disabled={p.disabled}
            onChange={(v) => {
              p.onChange(v);
              setCountry(v);
            }}
          />
        ),
      },
      { name: "account_holder", label: t("bank.fields.holder"), type: "text", required: true, maxLength: 200, section: account_ },
      { name: "bank_name", label: t("bank.fields.bankName"), type: "text", required: true, maxLength: 200, section: account_ },
      { name: "bank_address", label: t("bank.fields.bankAddress"), type: "text", maxLength: 300, section: account_, span: 2 },
      ...(iban
        ? [{ name: "iban", label: t("bank.fields.iban"), type: "text" as const, section: ids, span: 2 as const, autoComplete: "off", placeholder: maskedHint(account?.iban ?? null) ?? `${country}…`, help: t("bank.fields.ibanHint", { country: countryName(country), length: ibanLength(country) ?? "" }) }]
        : [
            { name: "account_number", label: t("bank.fields.accountNumber"), type: "text" as const, section: ids, autoComplete: "off", placeholder: maskedHint(account?.account_number ?? null) },
            ...(routing.length
              ? [
                  { name: "routing_type", label: t("bank.fields.routingType"), type: "select" as const, section: ids, options: routing.map((r) => ({ value: r.type, label: r.label })) },
                  { name: "routing_code", label: t("bank.fields.routing"), type: "text" as const, section: ids, autoComplete: "off" },
                ]
              : [{ name: "routing_code", label: t("bank.fields.routing"), type: "text" as const, section: ids, autoComplete: "off", help: t("bank.fields.routingHelp") }]),
          ]),
      { name: "swift_bic", label: t("bank.fields.swift"), type: "text", section: ids, autoComplete: "off", placeholder: maskedHint(account?.swift_bic ?? null) ?? "DEUTDEFF", help: t("bank.fields.swiftHint") },
      { name: "intermediary_bank", label: t("bank.fields.intermediaryBank"), type: "text", section: mid },
      { name: "intermediary_swift", label: t("bank.fields.intermediarySwift"), type: "text", section: mid, autoComplete: "off" },
      { name: "is_default", label: t("bank.fields.default"), type: "checkbox", section: mid, span: 2 },
    ];
    // maskedHint depends on account only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, iban, country, routing, account]);

  const initial = useMemo<FormValues>(() => {
    if (!account) return { country: party.country, currency: party.default_currency ?? "", account_holder: party.legal_name, routing_type: ROUTING_TYPES[party.country]?.[0]?.type ?? "", is_default: !existing.length };
    const v = (x: string | null) => (account.masked ? "" : (x ?? ""));
    return {
      label: account.label,
      currency: account.currency,
      country: account.country,
      account_holder: account.account_holder,
      bank_name: account.bank_name,
      bank_address: account.bank_address ?? "",
      iban: v(account.iban),
      account_number: v(account.account_number),
      routing_type: account.routing_type ?? "",
      routing_code: v(account.routing_code),
      swift_bic: v(account.swift_bic),
      intermediary_bank: account.intermediary_bank ?? "",
      intermediary_swift: v(account.intermediary_swift),
      is_default: account.is_default,
    };
  }, [account, party, existing.length]);

  const toBody = (v: FormValues): PartyBankAccountCreate => {
    const body: PartyBankAccountCreate = {
      label: String(v.label ?? "").trim(),
      currency: String(v.currency ?? "").toUpperCase(),
      country: String(v.country ?? "").toUpperCase(),
      account_holder: String(v.account_holder ?? "").trim(),
      bank_name: String(v.bank_name ?? "").trim(),
      bank_address: orNull(v.bank_address),
      iban: iban ? orNull(v.iban) : null,
      account_number: iban ? null : orNull(v.account_number),
      routing_type: iban ? null : orNull(v.routing_type),
      routing_code: iban ? null : orNull(v.routing_code),
      swift_bic: orNull(v.swift_bic),
      intermediary_bank: orNull(v.intermediary_bank),
      intermediary_swift: orNull(v.intermediary_swift),
      is_default: v.is_default === true,
    };
    return normalizeBankValues(body, body.country).values;
  };

  /** Edit: only what changed; masked identifiers left empty mean "keep". */
  const toPatch = (v: FormValues): PartyBankAccountUpdate => {
    if (!account) return {};
    const next = toBody(v) as unknown as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(next)) {
      if (masked && (IDENTIFIER_FIELDS as readonly string[]).includes(k) && !val) continue;
      if (JSON.stringify(val ?? null) !== JSON.stringify((account as unknown as Record<string, unknown>)[k] ?? null)) out[k] = val;
    }
    return out as PartyBankAccountUpdate;
  };

  return (
    <FormDrawer
      open={open}
      onClose={onClose}
      screen="PTY-06"
      size="md"
      title={account ? t("bank.editTitle", { label: account.label }) : t("bank.addTitle")}
      description={t("contacts.drawerDescription", { party: party.display_name ?? party.legal_name })}
      fields={fields}
      initial={initial}
      submitLabel={account ? t("form.saveChanges") : t("bank.add")}
      intro={(form) => {
        if (!account) return <Callout tone="info">{t("bank.newNeedsVerify")}</Callout>;
        const resets = changesBankDetails(account, toPatch(form.values));
        return (
          <Callout tone={resets ? "warn" : "info"} title={resets ? t("bank.resetTitle") : undefined}>
            {t("bank.resetWarning")}
            {masked && <span className="mt-1 block">{t("bank.maskedEdit")}</span>}
          </Callout>
        );
      }}
      check={(v) => {
        const body = toBody(v);
        const r = normalizeBankValues(body, body.country);
        const errs: Record<string, string> = {};
        for (const i of r.issues) errs[i.field === "_" ? "_" : i.field] ??= bankIssue(t, i.code, i.params);
        if (!account && !hasAccountIdentifier(body)) errs[iban ? "iban" : "account_number"] = t("bank.issues.number_required");
        return errs;
      }}
      onSubmit={async (v) => {
        if (account) {
          const patch = toPatch(v);
          if (Object.keys(patch).length === 0) return;
          const resets = changesBankDetails(account, patch);
          await update.mutateAsync({ account, patch });
          toast(resets ? t("bank.savedNeedsVerify") : t("bank.saved"), { tone: resets ? "warn" : "ok" });
        } else {
          await create.mutateAsync(toBody(v));
          toast(t("bank.added"), { tone: "ok", description: t("bank.secondPerson") });
        }
      }}
    />
  );
}

/** PTY-07 Verify bank change — the second person confirms the details on a channel they already trusted. */
export function VerifyDialog({ party, account, onClose }: { party: PartyDetail; account: PartyBankAccount; onClose: () => void }) {
  const t = usePartiesT();
  const toast = useToast();
  const verify = useVerifyBankAccount(party.id);
  const canReveal = usePermission("bank:reveal");
  const name = usePersonName();
  const actor = usePartyActor();
  const refusal = actor ? verifyRefusal(account, actor) : "no_permission";
  const fields = useMemo<FieldSpec[]>(
    () => [
      { name: "method", label: t("verify.method"), type: "select", required: true, options: VERIFICATION_METHODS.map((m) => ({ value: m, label: t(`bank.methods.${m}`) })) },
      {
        name: "note",
        label: t("verify.note"),
        type: "textarea",
        required: true,
        span: 2,
        maxLength: 500,
        placeholder: t("verify.notePlaceholder"),
        validate: (v) => {
          const i = verifyNoteIssue(v);
          return i ? t(`verify.noteIssues.${i}`) : null;
        },
      },
    ],
    [t],
  );
  const form = useForm(fields, { method: "call_back" });
  const [summary, setSummary] = useState<string | null>(null);
  const submit = async () => {
    setSummary(null);
    if (refusal) return setSummary(t(`bank.refusals.${refusal}`));
    if (!form.validateAll()) return;
    try {
      await verify.mutateAsync({ accountId: account.id, body: { method: String(form.values.method) as BankVerificationMethod, note: String(form.values.note ?? "").trim() } });
      toast(t("verify.done", { label: account.label }), { tone: "ok", description: t("verify.doneBody") });
      onClose();
    } catch (err) {
      setSummary(form.applyServerErrors(err));
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      title={t("verify.title", { label: account.label })}
      description={t("verify.description", { party: party.display_name ?? party.legal_name })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("form.cancel")}
          </Button>
          <Button variant="primary" loading={verify.isPending} disabled={!!refusal} onClick={() => void submit()} icon={<IconShield size={14} />}>
            {t("verify.submit")}
          </Button>
        </>
      }
    >
      <DialogBody>
      <form
        noValidate
        data-screen="PTY-07"
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            void submit();
          }
        }}
      >
        <Callout tone="warn" title={t("verify.ruleTitle")}>
          {t("verify.rule")}
        </Callout>
        <dl className="m-0 grid gap-2 rounded-card border border-hairline bg-subtle p-3.5 text-[13px]">
          <Line label={t("verify.changedBy")}>
            {name(account.details_changed_by) ?? t("bank.someone")} · <DateText value={account.details_changed_at} />
          </Line>
          <Line label={t("bank.fields.holder")}>{account.account_holder}</Line>
          <Line label={t("bank.fields.bankName")}>{account.bank_name}</Line>
          <Line label={account.iban ? t("bank.fields.iban") : t("bank.fields.accountNumber")} mono>
            <span className="inline-flex items-center gap-1.5" dir="ltr">
              {account.masked && <IconLock size={12} className="text-ink-4" aria-label={t("bank.maskedLabel")} />}
              {accountIdentifier(account)}
            </span>
          </Line>
          {account.swift_bic && (
            <Line label={t("bank.fields.swift")} mono>
              {account.swift_bic}
            </Line>
          )}
          {account.routing_code && (
            <Line label={account.routing_type ?? t("bank.fields.routing")} mono>
              {account.routing_code}
            </Line>
          )}
          {!canReveal && <p className="m-0 text-[12px] text-ink-4">{t("verify.maskedNote")}</p>}
        </dl>
        {refusal && <Callout tone="block">{t(`bank.refusals.${refusal}`)}</Callout>}
        <RecordForm fields={fields} form={form} disabled={verify.isPending || !!refusal} summary={summary} />
      </form>
      </DialogBody>
    </Dialog>
  );
}
