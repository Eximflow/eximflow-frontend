"use client";

// SET-02 Company: identity, registered address, money and time, signatories, brand, data region.
import { useState } from "react";
import { cn } from "@/lib/cn";
import {
  companyGaps,
  fiscalYearLabel,
  formatAddress,
  isTimeZone,
  MONTHS,
  tenantPatch,
  checkBrandFile,
  BRAND_LIMITS,
  type Tenant,
  type TenantUpdate,
  type TradeRole,
  type BrandKind,
} from "@/lib/api/workspace";
import { useBrand, useUpdateWorkspace, useUploadBrandImage, useWorkspace } from "@/lib/api/workspace/hooks";
import { useMembers } from "@/lib/api/members/hooks";
import { regionLabel } from "@/lib/api/security";
import { SectionDrawer, type FieldSpec, type FormValues } from "@/components/patterns";
import { FormDraftButton } from "@/components/ai";
import { DraftMarksSync, withMarks, type DraftMarks } from "../draft-marks";
import type { DraftField } from "@/lib/api/ai-drafts";
import { useDraftOutcome } from "@/lib/api/ai-drafts/form-drafts";
import { useToast } from "@/components/ui/toast";
import { Button, Callout, CountryPicker, CurrencyPicker, Combobox, FileDrop, KeyValueList, Pill, ConfirmDialog } from "@/components/ui";
import { IconEdit, IconPlus } from "@/components/ui/icons";
import { countryName } from "@/components/ui/display";
import { formatDate } from "@/lib/format";
import { zoneOptions, fieldError, flattenErrors, Panel, PanelHead, QueryGate, ReadOnlyNote, SettingsPage, str, useHas, useRun, useSettingsT, StatusLabel } from "../kit";
import { applyCompanyAddressDraft, applyCompanyIdentityDraft, filledStrings, putValues, type DraftPatch } from "../draft-adapters";
import { SignatoriesDrawer } from "./signatories";
import { SigningCertificateSummary } from "./signing-certificate";

type Drawer = "identity" | "address" | "money" | "signatories" | null;
const TRADE_ROLES: TradeRole[] = ["exporter", "importer", "trader"];

export function CompanyScreen() {
  const { t } = useSettingsT();
  const q = useWorkspace();
  const has = useHas();
  const canEdit = has("settings:manage");
  return (
    <SettingsPage screen="SET-02" title={t("sections.company.label")} description={t("company.intro")}>
      <QueryGate query={q} fields={8}>
        {() => <CompanyBody tenant={q.data!} canEdit={canEdit} />}
      </QueryGate>
    </SettingsPage>
  );
}

function CompanyBody({ tenant, canEdit }: { tenant: Tenant; canEdit: boolean }) {
  const { t, tx } = useSettingsT();
  const update = useUpdateWorkspace();
  const members = useMembers();
  const run = useRun();
  const [open, setOpen] = useState<Drawer>(null);
  const [pendingMoney, setPendingMoney] = useState<TenantUpdate | null>(null);
  // Draft with AI (edit drawers only): what the draft put in the open drawer shows "Suggested by AI" until it is saved.
  const outcome = useDraftOutcome();
  const [marks, setMarks] = useState<DraftMarks>({});
  const toast = useToast();
  const closeDrawer = () => {
    outcome.discarded();
    setMarks({});
    setOpen(null);
  };
  const ADDRESS_PARTS = ["line1", "line2", "city", "region", "postal_code"] as const;
  const draftCurrent = (identity: FormValues, address: FormValues): Record<string, unknown> => {
    const parts = filledStrings(address, ADDRESS_PARTS);
    const country = String(address.country ?? "").trim();
    return { ...filledStrings(identity, ["legal_name", "trade_name"]), ...(Object.keys(parts).length ? { registered_address: { ...parts, ...(country ? { country } : {}) } } : {}) };
  };
  const tenantIdentity: FormValues = { legal_name: tenant.legal_name ?? "", trade_name: tenant.trade_name ?? "" };
  const tenantAddress: FormValues = { country: tenant.registered_address?.country ?? tenant.country, line1: tenant.registered_address?.line1 ?? "", line2: tenant.registered_address?.line2 ?? "", city: tenant.registered_address?.city ?? "", region: tenant.registered_address?.region ?? "", postal_code: tenant.registered_address?.postal_code ?? "" };
  /** The "Draft with AI" row at the top of an edit drawer (a custom field: it gets the live form values). */
  // A custom field is the only way to reach the drawer's form values from here: SectionDrawer (components/patterns, do not
  // touch) has no slot above its fields. Follow-up: give it an `intro` slot like the create drawers have.
  const draftRow = (apply: (picked: readonly DraftField[]) => DraftPatch, current: (values: FormValues) => Record<string, unknown>, elsewhere: string): FieldSpec => ({
    name: "_draft",
    label: "",
    type: "custom",
    span: 2,
    render: (p) => (
      <>
        <FormDraftButton
          kind="company_profile"
          className="max-md:min-h-11 max-md:w-full md:self-start"
          outcome={outcome}
          current={() => current(p.values)}
          apply={(picked) => {
            const r = apply(picked);
            putValues(p.setValue, r.values);
            setMarks((prev) => ({ ...prev, ...Object.fromEntries(r.applied.map((f) => {
              const name = f.path.replace(/^registered_address\./, "");
              return [name, { confidence: f.confidence, value: r.values[name] }];
            })) }));
            // The other drawer's rows the person ticked are not applied here: say where they go.
            const dropped = picked.filter((f) => !r.applied.includes(f));
            if (dropped.length) toast(t("company.draftElsewhere", { fields: dropped.map((f) => f.label).join(", "), where: elsewhere }), { tone: "info" });
            return [...r.applied];
          }}
        />
        <DraftMarksSync values={p.values} marks={marks} onChange={setMarks} />
      </>
    ),
  });
  const gaps = companyGaps(tenant);
  const fy = fiscalYearLabel(new Date(), tenant.fiscal_year_start_month);

  const save = async (patch: TenantUpdate) => {
    const body = tenantPatch(tenant, patch);
    if (!Object.keys(body).length) return;
    await update.mutateAsync(body);
  };
  const editBtn = (d: Drawer, label: string) =>
    canEdit ? (
      <Button size="sm" variant="secondary" icon={<IconEdit size={13} />} onClick={() => setOpen(d)} aria-label={label}>
        {t("common.edit")}
      </Button>
    ) : null;

  const required = (label: string) => (v: string) => (v.trim() ? null : t("company.errors.required", { field: label }));

  const identityFields: FieldSpec[] = [
    draftRow(applyCompanyIdentityDraft, (v) => draftCurrent(v, tenantAddress), t("company.editAddress")),
    {
      name: "name",
      label: t("company.fields.name"),
      type: "text",
      required: true,
      help: t("company.help.name"),
      validate: required(t("company.fields.name")),
    },
    {
      name: "legal_name",
      label: t("company.fields.legalName"),
      type: "text",
      required: true,
      help: t("company.help.legalName"),
    },
    { name: "trade_name", label: t("company.fields.tradeName"), type: "text" },
    ...TRADE_ROLES.map<FieldSpec>((r) => ({
      name: `role_${r}`,
      label: tx(`company.roles.${r}`),
      type: "checkbox",
      section: t("company.fields.tradeRoles"),
      help: tx(`company.roleHelp.${r}`),
    })),
  ];
  const addressFields: FieldSpec[] = [
    draftRow(applyCompanyAddressDraft, (v) => draftCurrent(tenantIdentity, v), t("company.editIdentity")),
    {
      name: "country",
      label: t("company.fields.country"),
      type: "custom",
      required: true,
      render: (p) => <CountryPicker id={p.id} value={p.value} onChange={(v) => p.onChange(v)} invalid={p.invalid} disabled={p.disabled} />,
    },
    {
      name: "line1",
      label: t("company.fields.line1"),
      type: "text",
      required: true,
      span: 2,
      autoComplete: "address-line1",
    },
    {
      name: "line2",
      label: t("company.fields.line2"),
      type: "text",
      span: 2,
      autoComplete: "address-line2",
    },
    {
      name: "city",
      label: t("company.fields.city"),
      type: "text",
      required: true,
      autoComplete: "address-level2",
    },
    {
      name: "region",
      label: t("company.fields.region"),
      type: "text",
      autoComplete: "address-level1",
    },
    {
      name: "postal_code",
      label: t("company.fields.postalCode"),
      type: "text",
      autoComplete: "postal-code",
    },
  ];
  const moneyFields: FieldSpec[] = [
    {
      name: "base_currency",
      label: t("company.fields.baseCurrency"),
      type: "custom",
      required: true,
      help: t("company.help.baseCurrency"),
      render: (p) => <CurrencyPicker id={p.id} value={p.value} onChange={(v) => p.onChange(v)} invalid={p.invalid} disabled={p.disabled} />,
    },
    {
      name: "fiscal_year_start_month",
      label: t("company.fields.fyStart"),
      type: "select",
      required: true,
      options: MONTHS.map((m, i) => ({
        value: String(i + 1),
        label: tx(`company.months.${m.toLowerCase()}`),
      })),
      help: t("company.help.fyStart"),
    },
    {
      name: "timezone",
      label: t("company.fields.timezone"),
      type: "custom",
      required: true,
      validate: (v) => (v && !isTimeZone(v) ? t("company.errors.timezone", { zone: v }) : null),
      render: (p) => (
        <Combobox id={p.id} value={p.value} onChange={(v) => p.onChange(v)} options={zoneOptions(p.value)} invalid={p.invalid} disabled={p.disabled} />
      ),
    },
    {
      name: "locale",
      label: t("company.fields.locale"),
      type: "select",
      options: LOCALES.map((l) => ({ value: l, label: l })),
      help: t("company.help.locale"),
    },
  ];

  const memberName = (id?: string | null) => members.data?.find((m) => m.membership_id === id)?.full_name;

  return (
    <div className="flex flex-col gap-5">
      {!canEdit && <ReadOnlyNote>{t("company.readOnly")}</ReadOnlyNote>}
      {gaps.length > 0 && (
        <Callout tone="warn" title={t("company.gaps.title")}>
          {gaps.map((g) => tx(`company.gaps.${g}`)).join(" · ")}
        </Callout>
      )}

      <Panel as="section" aria-label={t("company.identity")}>
        <PanelHead title={t("company.identity")} meta={t("company.identityMeta")} actions={editBtn("identity", t("company.editIdentity"))} />
        <div className="p-4">
          <KeyValueList
            items={[
              {
                key: "name",
                label: t("company.fields.name"),
                value: tenant.name,
              },
              {
                key: "legal",
                label: t("company.fields.legalName"),
                value: tenant.legal_name,
              },
              {
                key: "trade",
                label: t("company.fields.tradeName"),
                value: tenant.trade_name,
              },
              {
                key: "roles",
                label: t("company.fields.tradeRoles"),
                value: tenant.trade_roles.length ? (
                  <span className="flex flex-wrap gap-1">
                    {tenant.trade_roles.map((r) => (
                      <Pill key={r}>{tx(`company.roles.${r}`)}</Pill>
                    ))}
                  </span>
                ) : null,
              },
            ]}
          />
        </div>
      </Panel>

      <Panel as="section" aria-label={t("company.address")}>
        <PanelHead title={t("company.address")} meta={t("company.addressMeta")} actions={editBtn("address", t("company.editAddress"))} />
        <div className="p-4">
          <KeyValueList
            items={[
              {
                key: "addr",
                label: t("company.address"),
                value: formatAddress(tenant.registered_address),
                wide: true,
              },
              {
                key: "country",
                label: t("company.fields.country"),
                value: countryName(tenant.country),
              },
            ]}
          />
        </div>
      </Panel>

      <Panel as="section" aria-label={t("company.money")}>
        <PanelHead title={t("company.money")} meta={t("company.moneyMeta")} actions={editBtn("money", t("company.editMoney"))} />
        <div className="p-4">
          <KeyValueList
            items={[
              {
                key: "ccy",
                label: t("company.fields.baseCurrency"),
                value: tenant.base_currency,
                mono: true,
              },
              {
                key: "fy",
                label: t("company.fields.fyStart"),
                value: t("company.fyValue", {
                  month: tx(`company.months.${MONTHS[tenant.fiscal_year_start_month - 1].toLowerCase()}`),
                  fy,
                }),
              },
              {
                key: "tz",
                label: t("company.fields.timezone"),
                value: tenant.timezone,
              },
              {
                key: "locale",
                label: t("company.fields.locale"),
                value: tenant.locale,
                mono: true,
              },
            ]}
          />
        </div>
      </Panel>

      <Panel as="section" aria-label={t("company.signatories")}>
        <PanelHead title={t("company.signatories")} meta={t("company.signatoriesMeta")} actions={editBtn("signatories", t("company.editSignatories"))} />
        {tenant.signatories?.length ? (
          <ul className="m-0 list-none divide-y divide-hairline p-0">
            {tenant.signatories.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <div className="text-[13.5px] font-medium text-ink">{s.name}</div>
                  <div className="text-[12.5px] text-ink-4">
                    {s.designation}
                    {memberName(s.membership_id) ? ` · ${t("company.linkedTo", { name: memberName(s.membership_id)! })}` : ""}
                  </div>
                  <div className="mt-1">
                    <SigningCertificateSummary signatoryId={s.id} />
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {s.is_default && <Pill tone="ok">{t("common.default")}</Pill>}
                  <StatusLabel tone={s.has_signature ? "ok" : "neutral"}>{s.has_signature ? t("company.hasSignature") : t("company.noSignature")}</StatusLabel>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="flex flex-col items-start gap-3 p-4">
            <p className="m-0 text-[13px] text-ink-4">{t("company.noSignatories")}</p>
            {canEdit && (
              <Button size="sm" variant="dashed" icon={<IconPlus size={13} />} onClick={() => setOpen("signatories")}>
                {t("company.addSignatory")}
              </Button>
            )}
          </div>
        )}
      </Panel>

      <BrandPanel canEdit={canEdit} />

      <Panel as="section" aria-label={t("company.region")}>
        <PanelHead title={t("company.region")} meta={t("company.regionMeta")} />
        <div className="p-4">
          <KeyValueList
            items={[
              {
                key: "cell",
                label: t("company.region"),
                value: regionLabel(tenant.home_cell),
              },
              {
                key: "since",
                label: t("company.createdOn"),
                value: formatDate(tenant.created_at),
              },
              {
                key: "slug",
                label: t("company.slug"),
                value: tenant.slug,
                mono: true,
              },
            ]}
          />
        </div>
      </Panel>

      <SectionDrawer
        open={open === "identity"}
        onClose={closeDrawer}
        title={t("company.editIdentity")}
        fields={withMarks(identityFields, marks)}
        initial={{
          name: tenant.name,
          legal_name: tenant.legal_name ?? "",
          trade_name: tenant.trade_name ?? "",
          ...Object.fromEntries(TRADE_ROLES.map((r) => [`role_${r}`, tenant.trade_roles.includes(r)])),
        }}
        onSave={async (v) => {
          const roles = TRADE_ROLES.filter((r) => v[`role_${r}`] === true);
          if (!roles.length) throw fieldError("role_exporter", t("company.errors.tradeRoles"));
          const patch = {
            name: str(v.name),
            legal_name: str(v.legal_name),
            trade_name: str(v.trade_name) || null,
            trade_roles: roles,
          };
          await save(patch);
          outcome.saved(patch);
        }}
      />
      <SectionDrawer
        open={open === "address"}
        onClose={closeDrawer}
        title={t("company.editAddress")}
        fields={withMarks(addressFields, marks)}
        initial={{
          country: tenant.registered_address?.country ?? tenant.country,
          line1: tenant.registered_address?.line1 ?? "",
          line2: tenant.registered_address?.line2 ?? "",
          city: tenant.registered_address?.city ?? "",
          region: tenant.registered_address?.region ?? "",
          postal_code: tenant.registered_address?.postal_code ?? "",
        }}
        onSave={async (v) => {
          const patch = {
            registered_address: {
              country: str(v.country),
              line1: str(v.line1),
              line2: str(v.line2) || null,
              city: str(v.city),
              region: str(v.region) || null,
              postal_code: str(v.postal_code) || null,
            },
          };
          await save(patch).catch(flattenErrors("registered_address"));
          outcome.saved(patch);
        }}
      />
      <SectionDrawer
        open={open === "money"}
        onClose={() => setOpen(null)}
        title={t("company.editMoney")}
        fields={moneyFields}
        initial={{
          base_currency: tenant.base_currency,
          fiscal_year_start_month: String(tenant.fiscal_year_start_month),
          timezone: tenant.timezone,
          locale: tenant.locale,
        }}
        onSave={async (v: FormValues) => {
          const patch: TenantUpdate = {
            base_currency: str(v.base_currency),
            fiscal_year_start_month: Number(v.fiscal_year_start_month),
            timezone: str(v.timezone),
            locale: str(v.locale) || tenant.locale,
          };
          // Changing the base currency or the financial year affects numbering and reports: confirm first.
          if (patch.base_currency !== tenant.base_currency || patch.fiscal_year_start_month !== tenant.fiscal_year_start_month) {
            setPendingMoney(patch);
            return;
          }
          await save(patch);
        }}
      />
      <ConfirmDialog
        open={!!pendingMoney}
        onClose={() => setPendingMoney(null)}
        title={t("company.confirmMoney.title")}
        confirmLabel={t("company.confirmMoney.confirm")}
        onConfirm={async () => {
          const p = pendingMoney!;
          setPendingMoney(null);
          await run(() => save(p), { success: t("common.savedToast") });
        }}
      >
        {t("company.confirmMoney.body")}
      </ConfirmDialog>
      <SignatoriesDrawer open={open === "signatories"} onClose={() => setOpen(null)} tenant={tenant} onSave={(list) => save({ signatories: list })} />
    </div>
  );
}

const LOCALES = ["en-IN", "en-US", "en-GB", "en-AE", "de-DE", "fr-FR", "es-ES", "pt-BR", "vi-VN", "zh-CN", "ja-JP", "ar-AE", "sw-KE"];

/** Logo and letterhead: preview, replace, limits. */
export function BrandPanel({ canEdit }: { canEdit: boolean }) {
  const { t } = useSettingsT();
  const brand = useBrand();
  const upload = useUploadBrandImage();
  const run = useRun();
  const [errors, setErrors] = useState<Partial<Record<BrandKind, string>>>({});
  const put = (kind: BrandKind, file: File) => {
    const problem = checkBrandFile(kind, file);
    if (problem) return setErrors((e) => ({ ...e, [kind]: problem }));
    setErrors((e) => ({ ...e, [kind]: undefined }));
    run(() => upload.mutateAsync({ kind, file }), {
      success: kind === "logo" ? t("company.brand.logoSaved") : t("company.brand.letterheadSaved"),
    });
  };
  return (
    <Panel as="section" aria-label={t("company.brand.title")}>
      <PanelHead title={t("company.brand.title")} meta={t("company.brand.meta")} />
      <div className="grid gap-4 p-4 md:grid-cols-2">
        {(["logo", "letterhead"] as const).map((kind) => {
          const img = brand.data?.[kind];
          return (
            <div key={kind} className="flex min-w-0 flex-col gap-2">
              <div className="text-[12.5px] font-medium text-ink-3">{kind === "logo" ? t("company.brand.logo") : t("company.brand.letterhead")}</div>
              {/* Paper stays white for an uploaded image (it prints on white); the empty state follows the theme. */}
              <div className={cn("flex h-[120px] items-center justify-center overflow-hidden rounded-control border border-hairline p-3", img ? "bg-paper" : "bg-subtle")}>
                {brand.isPending ? (
                  <span className="skeleton h-full w-full rounded-control" />
                ) : img ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={img.url} alt={kind === "logo" ? t("company.brand.logoAlt") : t("company.brand.letterheadAlt")} className="max-h-full max-w-full object-contain" />
                ) : (
                  <span className="text-[12.5px] text-ink-4">{t("company.brand.none")}</span>
                )}
              </div>
              {canEdit && (
                <FileDrop
                  compact
                  accept="image/png,image/jpeg"
                  maxSize={BRAND_LIMITS[kind].maxBytes}
                  onFiles={(files) => files[0] && put(kind, files[0])}
                  onReject={(r) =>
                    setErrors((e) => ({
                      ...e,
                      [kind]:
                        r[0]?.reason === "size"
                          ? t("company.brand.tooLarge", {
                              kb: Math.round(BRAND_LIMITS[kind].maxBytes / 1024),
                            })
                          : t("company.brand.wrongType"),
                    }))
                  }
                  title={img ? t("company.brand.replace") : t("company.brand.upload")}
                  hint={t("company.brand.limit", {
                    kb: Math.round(BRAND_LIMITS[kind].maxBytes / 1024),
                  })}
                />
              )}
              {errors[kind] && (
                <p role="alert" className="m-0 text-[12.5px] text-block-ink">
                  {errors[kind]}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </Panel>
  );
}
