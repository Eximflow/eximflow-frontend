"use client";

// PTY-03 Edit details — the party's identity, registrations (by the country's pack), contact points and
// defaults in one drawer. Sends only what changed, with If-Match; a 412 opens the field-by-field compare (W-05).
import { useMemo, useState } from "react";
import { Callout, useToast } from "@/components/ui";
import type { FormValues } from "@/components/patterns";
import type { Party, PartyDetail, PartyUpdate } from "@/lib/api/parties";
import { partyName, validateParty } from "@/lib/api/parties/logic";
import { partyBodyFrom, partyCheck, remapServerErrors, usePartyFields } from "./new-party-drawer";
import { registrationWarnings, valuesFromTaxIds } from "./registrations";
import { usePartyWrite } from "./use-party-write";
import { FormDrawer, usePartiesT } from "./shared";

export function partyFormValues(p: PartyDetail): FormValues {
  return {
    legal_name: p.legal_name,
    display_name: p.display_name ?? "",
    roles: p.roles.join(","),
    country: p.country,
    ...valuesFromTaxIds(p.country, p.tax_ids),
    website: p.website ?? "",
    email_domains: p.email_domains.join(", "),
    default_currency: p.default_currency ?? "",
    payment_terms_days: p.payment_terms_days === null ? "" : String(p.payment_terms_days),
    default_incoterm: p.default_incoterm ?? "",
    default_incoterm_place: p.default_incoterm_place ?? "",
    preferred_channel: p.preferred_channel ?? "",
    language: p.language ?? "",
    notes: p.notes ?? "",
  };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export function EditPartyDrawer({ party, open, onClose }: { party: PartyDetail; open: boolean; onClose: () => void }) {
  const t = usePartiesT();
  const toast = useToast();
  const [country, setCountry] = useState(party.country);
  const fields = usePartyFields(country, { mode: "edit", onCountry: setCountry });
  const initial = useMemo(() => partyFormValues(party), [party]);
  const write = usePartyWrite(party);

  return (
    <>
      <FormDrawer
        open={open}
        onClose={onClose}
        screen="PTY-03"
        title={t("edit.title", { name: partyName(party) })}
        size="md"
        dialogOpen={write.conflictOpen}
        fields={fields}
        initial={initial}
        submitLabel={t("edit.submit")}
        check={(values) => {
          const body = partyBodyFrom(values, fields);
          return partyCheck(t, body, "update", party);
        }}
        intro={() => (country !== party.country ? <Callout tone="info">{t("edit.countryChanged")}</Callout> : null)}
        outro={(form) => {
          const warnings = registrationWarnings(t, country, form.values);
          return warnings.length ? <Callout tone="warn">{warnings.join(" ")}</Callout> : null;
        }}
        onSubmit={async (values) => {
          const body = partyBodyFrom(values, fields);
          const r = validateParty(body, "update", party);
          const next = r.value as PartyUpdate & Record<string, unknown>;
          const patch: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(next)) if (!same(v, (party as unknown as Record<string, unknown>)[k])) patch[k] = v;
          if (Object.keys(patch).length === 0) return;
          try {
            const saved = await write.save(patch as unknown as Partial<Party>);
            if (saved) toast(t("edit.saved"), { tone: "ok" });
          } catch (err) {
            throw remapServerErrors(err, body);
          }
        }}
      />
      {write.dialog}
    </>
  );
}
