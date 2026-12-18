"use client";

// PTY-02 New party — add someone you trade with in under a minute, without creating a duplicate. Identity,
// registrations (rendered from the country's pack and checked as typed), contact points and defaults.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { CountryPicker, CurrencyPicker, IncotermPicker, MultiSelect, Callout, Button, useToast } from "@/components/ui";
import { FormDraftButton } from "@/components/ai";
import { useDraftOutcome } from "@/lib/api/ai-drafts/form-drafts";
import { applyPartyDraft, partyOutcomeNormaliser } from "./draft-adapters";
import { useDebounced, type FieldSpec, type FormState, type FormValues } from "@/components/patterns";
import { ApiError } from "@/lib/api/core/errors";
import { useAddContactToParty, useCreateParty, usePartyTaxMatches, useParties, type Channel, type Incoterm, type Party, type PartyCreate, type PartyRole } from "@/lib/api/parties";
import { companyEmailDomain, contactFromLead, findDuplicates, nameKey, normalizeEmailDomain, PARTY_ROLES, partyName, validateParty, type DuplicateMatch } from "@/lib/api/parties/logic";
import { OTHER_FIELD, registrationWarnings, taxField, taxIdsFromValues, useRegistrationFields } from "./registrations";
import { FormDrawer, intOrNull, issuesToErrors, languageOptions, orNull, usePartiesT, validationError, type PartiesT } from "./shared";

const CHANNELS: Channel[] = ["email", "phone", "portal"];

export function partyIssueText(t: PartiesT, code: string, params: Record<string, string | number> = {}): string {
  if (code.startsWith("tax_id_")) return t(`taxIds.issues.${code as "tax_id_format"}`, { name: String(params.name ?? params.type ?? ""), hint: String(params.hint ?? ""), prefix: String(params.prefix ?? ""), type: String(params.type ?? ""), allowed: String(params.allowed ?? "") });
  return t(`issues.${code as "legal_name_required"}`);
}

/** The party fields shared by create (PTY-02) and edit (PTY-03 Edit details). */
export function usePartyFields(country: string, opts: { mode: "create" | "edit"; onCountry: (c: string) => void }): FieldSpec[] {
  const { onCountry } = opts;
  const t = usePartiesT();
  const registrations = useRegistrationFields(country, t("form.sections.registrations"));
  const roleOptions = useMemo(() => PARTY_ROLES.map((r) => ({ value: r, label: t(`roles.${r}`) })), [t]);
  return useMemo<FieldSpec[]>(() => {
    const identity = t("form.sections.identity");
    const points = t("form.sections.contactPoints");
    const defaults = t("form.sections.defaults");
    return [
      { name: "legal_name", label: t("fields.legalName"), type: "text", required: true, maxLength: 300, section: identity, span: 2, autoComplete: "organization", help: t("fields.legalNameHelp") },
      { name: "display_name", label: t("fields.displayName"), type: "text", maxLength: 120, section: identity, help: t("fields.displayNameHelp") },
      {
        name: "country",
        label: t("fields.country"),
        type: "custom",
        required: true,
        section: identity,
        render: (p) => (
          <CountryPicker
            id={p.id}
            value={p.value}
            invalid={p.invalid}
            disabled={p.disabled}
            onChange={(v) => {
              p.onChange(v);
              onCountry(v);
            }}
          />
        ),
      },
      {
        name: "roles",
        label: t("fields.roles"),
        type: "custom",
        required: true,
        section: identity,
        span: 2,
        help: t("fields.rolesHelp"),
        render: (p) => <MultiSelect id={p.id} value={p.value ? p.value.split(",") : []} invalid={p.invalid} disabled={p.disabled} options={roleOptions} placeholder={t("fields.rolesPlaceholder")} onChange={(v) => p.onChange(v.join(","))} />,
      },
      ...registrations,
      { name: "website", label: t("fields.website"), type: "text", section: points, autoComplete: "url", placeholder: "example.com" },
      { name: "email_domains", label: t("fields.emailDomains"), type: "text", section: points, help: t("fields.emailDomainsHelp"), placeholder: "example.com" },
      {
        name: "default_currency",
        label: t("fields.currency"),
        type: "custom",
        section: defaults,
        render: (p) => <CurrencyPicker id={p.id} value={p.value} invalid={p.invalid} disabled={p.disabled} onChange={(v) => p.onChange(v)} />,
      },
      { name: "payment_terms_days", label: t("fields.paymentTerms"), type: "number", unit: t("fields.days"), min: "0", max: "365", section: defaults },
      {
        name: "default_incoterm",
        label: t("fields.incoterm"),
        type: "custom",
        section: defaults,
        render: (p) => <IncotermPicker id={p.id} value={p.value} invalid={p.invalid} disabled={p.disabled} showHint={false} onChange={(v) => p.onChange(v)} />,
      },
      { name: "default_incoterm_place", label: t("fields.incotermPlace"), type: "text", section: defaults, placeholder: t("fields.incotermPlaceHint") },
      { name: "preferred_channel", label: t("fields.channel"), type: "select", options: CHANNELS.map((c) => ({ value: c, label: t(`channels.${c}`) })), section: defaults },
      { name: "language", label: t("fields.language"), type: "select", options: languageOptions(), section: defaults, help: t("fields.languageHelp") },
      ...(opts.mode === "edit" ? [{ name: "notes", label: t("fields.notes"), type: "textarea" as const, maxLength: 2000, span: 2 as const, section: defaults }] : []),
    ];
  }, [t, registrations, roleOptions, opts.mode, onCountry]);
}

/** Form values → API body fields (validated by `validateParty`). */
export function partyBodyFrom(values: FormValues, fields: FieldSpec[]): PartyCreate {
  const allowed = new Set(fields.map((f) => f.name));
  const taxValues = Object.fromEntries(Object.entries(values).filter(([k]) => k.startsWith("tax:") && allowed.has(k)));
  const domains = orNull(values.email_domains);
  return {
    legal_name: String(values.legal_name ?? "").trim(),
    display_name: orNull(values.display_name),
    roles: (orNull(values.roles) ?? "").split(",").filter(Boolean) as PartyRole[],
    country: String(values.country ?? "").toUpperCase(),
    tax_ids: taxIdsFromValues(taxValues),
    website: orNull(values.website),
    email_domains: domains ? domains.split(/[\s,;]+/).map(normalizeEmailDomain).filter(Boolean) : [],
    default_currency: orNull(values.default_currency),
    default_incoterm: orNull(values.default_incoterm) as Incoterm | null,
    default_incoterm_place: orNull(values.default_incoterm_place),
    payment_terms_days: intOrNull(values.payment_terms_days),
    preferred_channel: orNull(values.preferred_channel) as Channel | null,
    language: orNull(values.language),
    ...("notes" in values ? { notes: orNull(values.notes) } : {}),
  };
}

/** Logic checks → field errors keyed by form field names (tax ids by type). */
export function partyCheck(t: PartiesT, body: PartyCreate, mode: "create" | "update", current?: Pick<Party, "country" | "tax_ids">): Record<string, string> {
  const r = validateParty(body, mode, current);
  return issuesToErrors(r.issues, (i) => partyIssueText(t, i.code, i.params), Object.fromEntries((body.tax_ids ?? []).map((x, i) => [`tax_ids.${i}.value`, x.type === "OTHER" ? OTHER_FIELD : taxField(x.type)])));
}

/** A 422 from the server with `tax_ids.N.value` paths → the registration field it belongs to. */
export function remapServerErrors(err: unknown, body: PartyCreate): unknown {
  if (!(err instanceof ApiError) || err.kind !== "validation") return err;
  const fe = err.fieldErrors;
  const out: Record<string, string> = {};
  for (const [k, msg] of Object.entries(fe)) {
    const m = /^tax_ids\.(\d+)/.exec(k);
    const tax = m ? body.tax_ids?.[Number(m[1])] : undefined;
    out[tax ? (tax.type === "OTHER" ? OTHER_FIELD : taxField(tax.type)) : k] = msg;
  }
  return validationError(out);
}

function DuplicateHint({ form, onAcknowledge, acknowledged, onBlockedChange }: { form: FormState; acknowledged: string | null; onAcknowledge: (key: string) => void; onBlockedChange: (blocked: boolean) => void }) {
  const t = usePartiesT();
  const v = form.values;
  const legal = String(v.legal_name ?? "");
  const firstWord = nameKey(legal).split(" ").find((w) => w.length >= 3) ?? "";
  const taxValue = JSON.stringify([...new Set(taxIdsFromValues(v).map((id) => id.value).filter((q) => q.length >= 6))]);
  const nameQ = useDebounced(firstWord, 250);
  const taxQ = useDebounced(taxValue, 250);
  const byName = useParties({ q: nameQ, include_inactive: true }, { enabled: nameQ.length >= 3, limit: 25 });
  const byTax = usePartyTaxMatches(JSON.parse(taxQ) as string[]);
  const matches: DuplicateMatch<Party>[] = useMemo(() => {
    if (!legal.trim() && !byTax.length) return [];
    const pool = new Map<string, Party>();
    for (const p of [...byName.items, ...byTax.flatMap((query) => query.data?.items ?? [])]) pool.set(p.id, p);
    const domains = orNull(v.email_domains);
    return findDuplicates(
      { legal_name: legal, country: String(v.country ?? ""), tax_ids: taxIdsFromValues(v), email_domains: domains ? domains.split(/[\s,;]+/) : [] },
      [...pool.values()],
    ).filter((m) => m.score >= 60);
  }, [byName.items, byTax, legal, v]);
  const probable = (matches[0]?.score ?? 0) >= 80;
  const nameFailed = !!nameQ && byName.query.isError;
  const taxFailed = byTax.some((q) => q.isError);
  const unavailable = nameFailed || taxFailed;
  const checking = (nameFailed && byName.query.isFetching) || byTax.some((q) => q.isError && q.isFetching) ||
    firstWord !== nameQ || taxValue !== taxQ ||
    byName.query.isLoading || byTax.some((q) => q.isLoading);
  const matchKey = JSON.stringify([
    nameFailed, taxFailed, legal.trim(), v.country, taxIdsFromValues(v), v.email_domains,
    matches.filter((m) => m.score >= 80).map((m) => m.party.id).sort(),
  ]);
  const blocked = checking || ((unavailable || probable) && acknowledged !== matchKey);
  useLayoutEffect(() => onBlockedChange(blocked), [blocked, onBlockedChange]);
  const warning = unavailable && !checking ? (
      <Callout tone="warn" title={t("create.duplicateUnavailable")}>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => {
            if (nameFailed) void byName.query.refetch();
            for (const query of byTax) if (query.isError) void query.refetch();
          }}>{t("create.duplicateRetry")}</Button>
          {!probable && acknowledged !== matchKey && (
            <Button size="sm" variant="ghost" onClick={() => onAcknowledge(matchKey)}>{t("create.addAnyway")}</Button>
          )}
        </div>
      </Callout>
  ) : null;
  if (!matches.length) return warning;
  const top = matches[0];
  return (
    <>{warning}
    <Callout tone={probable ? "warn" : "info"} title={probable ? t("create.duplicateTitle") : t("create.similarTitle")}>
      <ul className="m-0 mt-1 flex list-none flex-col gap-1.5 p-0" aria-label={t("create.duplicateList")}>
        {matches.slice(0, 3).map((m) => (
          <li key={m.party.id} className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
            <Link href={`/parties/${m.party.id}`} className="font-medium text-action hover:underline">
              {m.party.legal_name}
            </Link>
            <span className="text-ink-4">{m.reasons.map((r) => t(`merge.duplicateReasons.${r}`)).join(" · ")}</span>
          </li>
        ))}
      </ul>
      {probable && !checking && acknowledged !== matchKey && (
        <div className="mt-2.5 flex flex-wrap gap-2">
          <Link href={`/parties/${top.party.id}`} className="inline-flex h-8 items-center rounded-control border border-control bg-panel px-3 text-[13px] font-medium text-ink-2 hover:bg-subtle max-md:h-11">
            {t("create.openExisting", { name: partyName(top.party) })}
          </Link>
          <Button size="sm" variant="ghost" onClick={() => onAcknowledge(matchKey)}>
            {t("create.addAnyway")}
          </Button>
        </div>
      )}
    </Callout></>
  );
}

/** What a caller already knows about the party (a lead's details). Country prefills the form, and so does the email's company
 * domain (never a public mail provider's). Email and phone are kept as the party's first primary contact once it is created,
 * named `contactName`, or after the party itself when there is none. */
export type NewPartyInitial = { email?: string | null; phone?: string | null; country?: string | null; contactName?: string | null };

export function NewPartyDrawer({
  open,
  onClose,
  defaultRole,
  initialName,
  initial: known,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  defaultRole?: PartyRole | null;
  initialName?: string;
  initial?: NewPartyInitial;
  /** When set, the drawer does not open the new party: it closes and hands the party to the caller. */
  onCreated?: (party: Party) => void;
}) {
  const t = usePartiesT();
  const toast = useToast();
  const router = useRouter();
  const create = useCreateParty();
  const knownCountry = /^[A-Za-z]{2}$/.test(known?.country?.trim() ?? "") ? known!.country!.trim().toUpperCase() : "";
  const [country, setCountry] = useState(knownCountry);
  const [ack, setAck] = useState<string | null>(null);
  const [duplicateBlocked, setDuplicateBlocked] = useState(false);
  const openAfter = useRef<string | null>(null);
  const fields = usePartyFields(country, { mode: "create", onCountry: setCountry });
  const outcome = useDraftOutcome(partyOutcomeNormaliser);
  const knownEmail = known?.email?.trim() ?? "";
  const addContact = useAddContactToParty();
  // The lead's email and phone become the first contact. Best effort: the party exists either way, and the member is told what was not saved.
  const addKnownContact = async (party: Party) => {
    const c = contactFromLead(known?.email, known?.phone);
    if (!c.email && !c.phone) {
      if (c.dropped) toast(t("create.contactPartial"), { tone: "warn" });
      return;
    }
    try {
      await addContact.mutateAsync({ partyId: party.id, body: { name: known?.contactName?.trim() || partyName(party), email: c.email, phone: c.phone, is_primary: true } });
      if (c.dropped) toast(t("create.contactPartial"), { tone: "warn" });
    } catch {
      toast(t("create.contactNotSaved"), { tone: "warn" });
    }
  };
  const initial = useMemo<FormValues>(() => {
    const domain = companyEmailDomain(knownEmail);
    return { roles: defaultRole ?? "customer", legal_name: initialName ?? "", ...(knownCountry ? { country: knownCountry } : {}), ...(domain ? { email_domains: domain } : {}) };
  }, [defaultRole, initialName, knownCountry, knownEmail]);

  return (
    <FormDrawer
      open={open}
      onClose={() => {
        outcome.discarded();
        setAck(null);
        setCountry(knownCountry);
        // After "Add party" the record opens; closing must not put the list URL back over it.
        const to = openAfter.current;
        openAfter.current = null;
        if (to) router.push(to);
        else onClose();
      }}
      screen="PTY-02"
      title={t("create.title")}
      description={t("create.description")}
      size="md"
      fields={fields}
      initial={initial}
      submitLabel={t("create.submit")}
      anotherLabel={onCreated ? undefined : t("create.another")}
      blockedReason={() => (duplicateBlocked ? t("create.duplicateBlocked") : null)}
      check={(values) => partyCheck(t, partyBodyFrom(values, fields), "create")}
      intro={(form) => (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="m-0 text-[13px] text-ink-3">{t("create.intro")}</p>
            <FormDraftButton
              kind="party"
              size="sm"
              label={t("create.fillFromDocument")}
              outcome={outcome}
              current={() => ({ ...partyBodyFrom(form.values, fields) })}
              apply={(picked, draft) => applyPartyDraft(form, picked, setCountry, draft.fields)}
            />
          </div>
          <DuplicateHint form={form} acknowledged={ack} onAcknowledge={setAck} onBlockedChange={setDuplicateBlocked} />
        </>
      )}
      outro={(form) => {
        const warnings = registrationWarnings(t, country, form.values);
        return warnings.length ? (
          <Callout tone="warn">
            {warnings.map((w) => (
              <p key={w} className="m-0">
                {w}
              </p>
            ))}
          </Callout>
        ) : null;
      }}
      onSubmit={async (values, { another }) => {
        const body = partyBodyFrom(values, fields);
        const r = validateParty(body, "create");
        try {
          const party = await create.mutateAsync(r.value as PartyCreate);
          outcome.saved(r.value);
          await addKnownContact(party);
          setAck(null);
          if (onCreated) {
            toast(t("create.created", { name: partyName(party) }), { tone: "ok" });
            onCreated(party);
            return;
          }
          toast(t("create.created", { name: partyName(party) }), { tone: "ok", action: { label: t("create.open"), onClick: () => router.push(`/parties/${party.id}`) } });
          if (!another) openAfter.current = `/parties/${party.id}`;
        } catch (err) {
          throw remapServerErrors(err, body);
        }
      }}
    />
  );
}
