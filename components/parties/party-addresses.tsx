"use client";

// PTY-03c Addresses — grouped by kind, one default per kind, printed in the country's order; PTY-05 Address.
import { useMemo, useState } from "react";
import { Button, CountryPicker, DropdownMenu, EmptyState, Flag, IconButton, Skeleton, countryName, useToast } from "@/components/ui";
import { IconMore, IconPlus, IconPin } from "@/components/ui/icons";
import { ErrorPanel, type FieldSpec, type FormValues } from "@/components/patterns";
import { useErrorText } from "@/lib/i18n/errors";
import { useAddAddress, useAddresses, useArchiveAddress, useUpdateAddress, type Address, type AddressCreate, type AddressKind, type PartyDetail } from "@/lib/api/parties";
import { ADDRESS_KINDS, addressFormat, addressLines, groupAddresses, validateAddress } from "@/lib/api/parties/logic";
import { FormDrawer, issuesToErrors, orNull, Section, usePartiesT } from "./shared";

export function PartyAddresses({ party, readOnly }: { party: PartyDetail; readOnly: boolean }) {
  const t = usePartiesT();
  const toast = useToast();
  const errorText = useErrorText();
  const addresses = useAddresses(party.id);
  const update = useUpdateAddress(party.id);
  const archive = useArchiveAddress(party.id);
  const [editing, setEditing] = useState<{ address: Address | null; kind?: AddressKind } | null>(null);
  const groups = useMemo(() => groupAddresses(addresses.data ?? []), [addresses.data]);

  const makeDefault = (a: Address) =>
    update.mutate({ addressId: a.id, patch: { is_default: true } }, { onSuccess: () => toast(t("addresses.madeDefault", { kind: t(`addressKinds.${a.kind}`) }), { tone: "ok" }), onError: (e) => toast(errorText(e), { tone: "block" }) });
  const remove = (a: Address) => archive.mutate(a.id, { onSuccess: () => toast(t("addresses.archived"), { tone: "ok" }), onError: (e) => toast(errorText(e), { tone: "block" }) });

  return (
    <Section
      title={t("tabs.addresses")}
      count={addresses.data?.length || null}
      description={t("addresses.description")}
      actions={
        !readOnly && (
          <Button size="sm" variant="secondary" icon={<IconPlus size={14} />} onClick={() => setEditing({ address: null })}>
            {t("addresses.add")}
          </Button>
        )
      }
    >
      {addresses.isLoading ? (
        <div className="grid gap-3 p-4 md:grid-cols-2 md:p-5">
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
      ) : addresses.error ? (
        <div className="p-4">
          <ErrorPanel error={addresses.error} onRetry={() => void addresses.refetch()} compact />
        </div>
      ) : groups.length === 0 ? (
        <EmptyState compact drawing="box" title={t("addresses.emptyTitle")} action={!readOnly ? <Button size="sm" onClick={() => setEditing({ address: null })}>{t("addresses.add")}</Button> : undefined}>
          {t("addresses.emptyBody")}
        </EmptyState>
      ) : (
        <div className="flex flex-col divide-y divide-line-soft">
          {groups.map((g) => (
            <section key={g.kind} aria-label={t(`addressKinds.${g.kind}`)} className="px-4 py-4 md:px-5">
              <h3 className="m-0 mb-3 flex items-center gap-2 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-ink-4">
                {t(`addressKinds.${g.kind}`)}
                <span className="mono font-normal normal-case">{g.items.length}</span>
              </h3>
              <ul className="m-0 grid list-none gap-3 p-0 md:grid-cols-2 2xl:grid-cols-3">
                {g.items.map((a) => (
                  <li key={a.id} className="flex min-w-0 items-start gap-3 rounded-card border border-hairline bg-panel p-3.5" aria-label={addressLines(a)[0]}>
                    <span className="mt-0.5 shrink-0 text-ink-4">
                      <IconPin size={15} aria-hidden="true" />
                    </span>
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-[13px] text-ink-2">
                      {addressLines(a).map((l, i) => (
                        <span key={`${i}-${l}`} dir="auto" className={i === 0 ? "font-medium text-ink" : undefined}>
                          {l}
                        </span>
                      ))}
                      <span className="mt-1 inline-flex items-center gap-1.5 text-[12px] text-ink-4">
                        <Flag country={a.country} size={13} />
                        {countryName(a.country)}
                        {a.is_default && <span className="ms-1 rounded-full bg-ok-tint px-1.5 py-px text-[11px] font-semibold text-ok-ink">{t("addresses.default")}</span>}
                      </span>
                    </div>
                    {!readOnly && (
                      <DropdownMenu
                        label={t("addresses.actions")}
                        trigger={<IconButton label={t("addresses.actions")} icon={<IconMore size={16} />} size="sm" noTooltip className="max-md:size-11" />}
                        items={[
                          { key: "edit", label: t("actions.edit"), onSelect: () => setEditing({ address: a }) },
                          { key: "default", label: t("addresses.makeDefault"), onSelect: () => makeDefault(a), disabled: a.is_default },
                          { kind: "separator", key: "s" },
                          { key: "archive", label: t("addresses.archive"), tone: "danger", onSelect: () => remove(a) },
                        ]}
                      />
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      <AddressDrawer key={editing?.address?.id ?? (editing ? "new" : "closed")} party={party} address={editing?.address ?? null} open={editing !== null} onClose={() => setEditing(null)} />
    </Section>
  );
}

/** PTY-05 Address — kind, lines, city, region and postal code by the address's country (US needs a state). */
export function AddressDrawer({ party, address, open, onClose }: { party: PartyDetail; address: Address | null; open: boolean; onClose: () => void }) {
  const t = usePartiesT();
  const toast = useToast();
  const add = useAddAddress(party.id);
  const update = useUpdateAddress(party.id);
  const [country, setCountry] = useState(address?.country ?? party.country);
  const fmt = addressFormat(country);
  const fields = useMemo<FieldSpec[]>(
    () => [
      { name: "kind", label: t("addresses.fields.kind"), type: "select", required: true, options: ADDRESS_KINDS.map((k) => ({ value: k, label: t(`addressKinds.${k}`) })) },
      {
        name: "country",
        label: t("addresses.fields.country"),
        type: "custom",
        required: true,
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
      { name: "line1", label: t("addresses.fields.line1"), type: "text", required: true, span: 2, autoComplete: "address-line1" },
      { name: "line2", label: t("addresses.fields.line2"), type: "text", span: 2, autoComplete: "address-line2" },
      { name: "city", label: t("addresses.fields.city"), type: "text", required: true, autoComplete: "address-level2" },
      { name: "region", label: t(`regions.${fmt.region ?? "region"}`), type: "text", required: !!fmt.regionRequired, autoComplete: "address-level1" },
      { name: "postal_code", label: t("addresses.fields.postal"), type: "text", placeholder: fmt.postalExample, hidden: () => !!fmt.noPostal, autoComplete: "postal-code", help: fmt.postalExample ? t("addresses.fields.postalHint", { example: fmt.postalExample }) : undefined },
      { name: "is_default", label: t("addresses.fields.default"), type: "checkbox", span: 2 },
    ],
    [t, fmt.region, fmt.regionRequired, fmt.postalExample, fmt.noPostal],
  );
  const initial = useMemo<FormValues>(
    () =>
      address
        ? { kind: address.kind, country: address.country, line1: address.line1, line2: address.line2 ?? "", city: address.city, region: address.region ?? "", postal_code: address.postal_code ?? "", is_default: address.is_default }
        : { kind: party.addresses.length ? "shipping" : "registered", country: party.country, is_default: true },
    [address, party.addresses.length, party.country],
  );
  const body = (v: FormValues): Partial<AddressCreate> => ({
    kind: (orNull(v.kind) ?? "other") as AddressKind,
    country: String(v.country ?? ""),
    line1: String(v.line1 ?? ""),
    line2: orNull(v.line2),
    city: String(v.city ?? ""),
    region: orNull(v.region),
    postal_code: fmt.noPostal ? null : orNull(v.postal_code),
    is_default: v.is_default === true,
  });
  return (
    <FormDrawer
      open={open}
      onClose={onClose}
      screen="PTY-05"
      title={address ? t("addresses.editTitle") : t("addresses.addTitle")}
      description={t("contacts.drawerDescription", { party: party.display_name ?? party.legal_name })}
      fields={fields}
      initial={initial}
      submitLabel={address ? t("form.saveChanges") : t("addresses.add")}
      check={(v) => {
        const r = validateAddress(body(v));
        return issuesToErrors(r.issues, (i) => t(`addresses.issues.${i.code}`, { example: String(i.params?.example ?? "") }));
      }}
      onSubmit={async (v) => {
        const r = validateAddress(body(v));
        if (address) await update.mutateAsync({ addressId: address.id, patch: r.value });
        else await add.mutateAsync(r.value);
        toast(address ? t("addresses.saved") : t("addresses.added"), { tone: "ok" });
      }}
    />
  );
}
