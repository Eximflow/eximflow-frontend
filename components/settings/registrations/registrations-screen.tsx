"use client";

// SET-03 Registrations: tax and trade ids from the country pack (PackForm), expiry, what prints on documents.
import { useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import {
  addableTypes,
  checkRegistrationNumber,
  needsAttention,
  registrationTone,
  validateRegistrationForm,
  registrationsApi,
  type Registration,
  type RegistrationCreate,
} from "@/lib/api/registrations";
import { registrationKeys, useArchiveRegistration, useCreateRegistration, useRegistration, useRegistrations, useRegistrationTypes, useUpdateRegistration } from "@/lib/api/registrations/hooks";
import { useT } from "@/lib/i18n";
import { useWorkspace } from "@/lib/api/workspace/hooks";
import type { Entity } from "@/lib/api/entities";
import { useEntities } from "@/lib/api/entities/hooks";
import { DataTable, PackForm, SectionDrawer, type FieldSpec, type FormValues, type TableColumn } from "@/components/patterns";
import { Button, Callout, ConfirmDialog, CountryPicker, Drawer, Select, Switch, RefChip, Flag } from "@/components/ui";
import { countryName } from "@/components/ui/display";
import { IconPlus, IconEdit, IconArchive } from "@/components/ui/icons";
import { formatDate } from "@/lib/format";
import { FormDraftButton } from "@/components/ai";
import { useDraftOutcome } from "@/lib/api/ai-drafts/form-drafts";
import { DraftMarksSync, withMarks, type DraftMarks } from "../draft-marks";
import { applyRegistrationDraft, filledStrings, putValues } from "../draft-adapters";
import { EInvoicingSection } from "./e-invoicing-section";
import { DATE_Y, DrawerBody, Panel, ReadOnlyNote, SettingsPage, str, throwIfErrors, useHas, useRun, useSettingsT, StatusLabel } from "../kit";

export function RegistrationsScreen() {
  const { t, tx } = useSettingsT();
  const has = useHas();
  const canEdit = has("settings:manage");
  const ws = useWorkspace();
  const home = ws.data?.country ?? "";
  const [archived, setArchived] = useState(false);
  const regs = useRegistrations(archived ? { include_archived: true } : {});
  const types = useRegistrationTypes(home || null);
  const update = useUpdateRegistration();
  const archive = useArchiveRegistration();
  const run = useRun();
  const router = useRouter();
  const params = useSearchParams();
  const linkedId = params.get("id");
  const common = useT("common");
  // BEGIN #227 REX: "Add REX number" links here with ?new=<type>&entity=<id>; the drawer opens prefilled.
  const prefill = useMemo(() => {
    const type = params.get("new");
    // A person who can't manage settings can't add a registration: the link's prefill is ignored.
    return type && canEdit ? { type: type.toUpperCase(), entity: params.get("entity") ?? "" } : null;
  }, [params, canEdit]);
  const entities = useEntities();
  const liveEntities = useMemo(() => (entities.data?.items ?? []).filter((e) => !e.archived_at), [entities.data]);
  const [picked, setEditing] = useState<Registration | "new" | null>(null);
  const [dismissed, setDismissed] = useState(false);
  // permissions load after the first render, so the prefill opens the drawer as soon as it applies
  const editing = picked ?? (prefill && !dismissed ? "new" : null);
  const closeDrawer = () => {
    setEditing(null);
    setDismissed(true);
    if (prefill) router.replace("/settings/registrations");
  };
  // END #227 REX
  const [packOpen, setPackOpen] = useState(false);
  const [archiving, setArchiving] = useState<Registration | null>(null);

  const rows = useMemo(() => [...(regs.data ?? [])].sort((a, b) => (a.country === home ? 0 : 1) - (b.country === home ? 0 : 1) || a.type_name.localeCompare(b.type_name)), [regs.data, home]);
  const listed = linkedId ? rows.find((r) => r.id === linkedId) : null;
  const linked = useRegistration(linkedId && regs.isSuccess && !listed ? linkedId : null);
  const match = listed ?? (linked.data?.id === linkedId && (!linked.data.archived_at || archived) ? linked.data : null);
  const shown = linkedId ? (match ? [match] : []) : rows;
  const attention = needsAttention(shown);
  const countries = new Set(rows.map((r) => r.country));
  const statusText = (r: Registration) =>
    r.status === "expired"
      ? t("registrations.status.expired", {
          days: Math.abs(r.days_to_expiry ?? 0),
        })
      : r.status === "expiring"
        ? t("registrations.status.expiring", { days: r.days_to_expiry ?? 0 })
        : tx(`registrations.status.${r.status}`);

  // BEGIN #227 REX
  const entityCode = (id: string | null | undefined) => liveEntities.find((e) => e.id === id)?.code ?? "";
  // END #227 REX
  const columns: TableColumn<Registration>[] = [
    {
      id: "type",
      header: t("registrations.col.type"),
      value: (r) => r.type_name,
      width: 250,
      card: "title",
      cell: (r) => (
        <span className="flex min-w-0 items-center gap-2">
          {countries.size > 1 && <Flag country={r.country} size={14} />}
          <span className="truncate font-medium text-ink">{r.type_name}</span>
          <span className="mono text-[11.5px] text-ink-4">{r.type_code}</span>
        </span>
      ),
    },
    // BEGIN #227 REX: the legal entity, when the workspace has more than one
    ...(liveEntities.length > 1
      ? [
          {
            id: "entity",
            header: t("registrations.col.entity"),
            value: (r: Registration) => entityCode(r.entity_id),
            width: 120,
            card: "hidden",
            cell: (r: Registration) => <span className="mono text-[12.5px] text-ink-3">{entityCode(r.entity_id) || "–"}</span>,
          } satisfies TableColumn<Registration>,
        ]
      : []),
    // END #227 REX
    {
      id: "number",
      header: t("registrations.col.number"),
      value: (r) => r.number,
      width: 200,
      card: "subtitle",
      cell: (r) => <RefChip value={r.number} size="sm" />,
    },
    {
      id: "scope",
      header: t("registrations.col.scope"),
      value: (r) => r.scope ?? "",
      width: 160,
      cell: (r) => (r.scope ? <span className="truncate">{r.scope}</span> : <span className="text-ink-4">{t("registrations.wholeCompany")}</span>),
    },
    {
      id: "valid",
      header: t("registrations.col.valid"),
      value: (r) => r.valid_to ?? "",
      width: 210,
      card: "meta",
      cell: (r) => (
        <span className="tabular text-ink-3">
          {r.valid_from || r.valid_to
            ? `${r.valid_from ? formatDate(r.valid_from, DATE_Y) : "…"} – ${r.valid_to ? formatDate(r.valid_to, DATE_Y) : t("registrations.noExpiry")}`
            : t("registrations.noExpiry")}
        </span>
      ),
    },
    {
      id: "status",
      header: t("registrations.col.status"),
      value: (r) => r.status,
      width: 160,
      card: "badge",
      cell: (r) => (r.archived_at ? <StatusLabel tone="neutral">{t("common.archived")}</StatusLabel> : <StatusLabel tone={registrationTone(r.status)}>{statusText(r)}</StatusLabel>),
    },
    {
      id: "print",
      header: t("registrations.col.print"),
      value: (r) => (r.print_on_documents ? "1" : "0"),
      width: 120,
      cell: (r) => (
        <Switch
          size="sm"
          checked={r.print_on_documents}
          disabled={!canEdit || !!r.archived_at}
          ariaLabel={t("registrations.printToggle", { name: r.type_name })}
          onChange={(on) =>
            run(
              () =>
                update.mutateAsync({
                  registration: r,
                  patch: { print_on_documents: on },
                }),
              {
                success: on ? t("registrations.willPrint", { name: r.type_name }) : t("registrations.wontPrint", { name: r.type_name }),
              },
            )
          }
        />
      ),
    },
  ];

  return (
    <SettingsPage
      screen="SET-03"
      title={t("sections.registrations.label")}
      description={t("registrations.intro", {
        country: home ? countryName(home) : "",
      })}
      actions={
        canEdit ? (
          <>
            <Button variant="secondary" size="sm" disabled={ws.isLoading} onClick={() => setPackOpen(true)}>
              {t("registrations.fillFromPack")}
            </Button>
            <Button variant="primary" size="sm" icon={<IconPlus size={13} />} disabled={ws.isLoading || entities.isLoading} onClick={() => setEditing("new")}>
              {t("registrations.add")}
            </Button>
          </>
        ) : null
      }
    >
      {linkedId && (
        <div>
          <Button size="sm" variant="secondary" onClick={() => router.replace("/settings/registrations")}>{t("common.back")}</Button>
        </div>
      )}
      {!canEdit && <ReadOnlyNote>{t("registrations.readOnly")}</ReadOnlyNote>}
      {attention.length > 0 && (
        <Callout tone={attention.some((r) => r.status === "expired") ? "block" : "warn"} title={t("registrations.attention", { count: attention.length })}>
          <ul className="m-0 mt-1 flex list-none flex-col gap-1 p-0">
            {attention.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-2">
                <span className="font-medium text-ink-2">{r.type_name}</span>
                <span className="mono text-[12px]">{r.number}</span>
                <span>· {statusText(r)}</span>
                {canEdit && (
                  <button type="button" onClick={() => setEditing(r)} className="font-medium text-ink underline underline-offset-2 hover:no-underline touch:min-h-11">
                    {t("registrations.renew")}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </Callout>
      )}
      <Panel className="overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-line-soft px-4 py-2.5">
          <span className="text-[12.5px] text-ink-4">
            {t("registrations.count", {
              count: shown.filter((r) => !r.archived_at).length,
            })}
          </span>
          <Switch size="sm" checked={archived} onChange={setArchived} label={t("common.showArchived")} />
        </div>
        <DataTable
          label={t("sections.registrations.label")}
          rows={shown}
          columns={columns}
          getRowId={(r) => r.id}
          loading={regs.isPending || linked.isLoading}
          fill={false}
          rowMuted={(r) => !!r.archived_at}
          onRowOpen={canEdit ? (r) => !r.archived_at && setEditing(r) : undefined}
          rowActions={
            canEdit
              ? (r) =>
                  r.archived_at
                    ? []
                    : [
                        {
                          id: "edit",
                          label: t("common.edit"),
                          icon: <IconEdit size={14} />,
                          onSelect: () => setEditing(r),
                        },
                        {
                          id: "archive",
                          label: t("common.archive"),
                          icon: <IconArchive size={14} />,
                          tone: "danger",
                          onSelect: () => setArchiving(r),
                        },
                      ]
              : undefined
          }
          empty={linkedId ? <p role="status" className="p-4">{common("errors.not_found")}</p> : (
            <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
              <div className="text-[14px] font-medium text-ink">{t("registrations.empty.title")}</div>
              <p className="m-0 max-w-md text-[13px] text-ink-4">
                {t("registrations.empty.body", {
                  names:
                    (types.data?.types ?? [])
                      .slice(0, 3)
                      .map((x) => x.name)
                      .join(", ") || t("registrations.empty.yourIds"),
                })}
              </p>
              {canEdit && (
                <Button variant="primary" size="sm" disabled={ws.isLoading} onClick={() => setPackOpen(true)} className="mt-2">
                  {t("registrations.fillFromPack")}
                </Button>
              )}
            </div>
          )}
        />
      </Panel>

      <RegistrationDrawer editing={prefill && (!entities.isSuccess || ws.isLoading) ? null : editing} home={home} held={rows} entities={liveEntities} prefill={prefill} onClose={closeDrawer} />
      <PackDrawer open={packOpen} onClose={() => setPackOpen(false)} country={home} held={rows.filter((r) => !r.archived_at && r.country === home)} />
      <ConfirmDialog
        open={!!archiving}
        onClose={() => setArchiving(null)}
        tone="danger"
        title={t("registrations.archiveTitle", {
          name: archiving?.type_name ?? "",
        })}
        confirmLabel={t("registrations.archiveConfirm")}
        onConfirm={async () => {
          const r = archiving!;
          setArchiving(null);
          await run(() => archive.mutateAsync(r), {
            success: t("common.archivedToast", {
              name: `${r.type_name} ${r.number}`,
            }),
          });
        }}
      >
        {t("registrations.archiveBody")}
      </ConfirmDialog>
      <EInvoicingSection />
    </SettingsPage>
  );
}

/** Add or edit one registration (any country: an EORI for an EU warehouse, a TRN for a UAE branch). */
function RegistrationDrawer({ editing, home, held, entities, prefill, onClose }: { editing: Registration | "new" | null; home: string; held: Registration[]; entities: Entity[]; prefill: { type: string; entity: string } | null; onClose: () => void }) {
  const { t } = useSettingsT();
  const create = useCreateRegistration();
  const update = useUpdateRegistration();
  const client = useQueryClient();
  const isNew = editing === "new";
  const r = isNew ? null : editing;
  // BEGIN #227 REX: with one legal entity there is nothing to choose (entity_id is omitted).
  const multi = entities.length > 1;
  const preEntity = prefill ? entities.find((e) => e.id === prefill.entity) : undefined;
  // a link that names no entity leaves the choice to the person (the shipment's entity isn't exposed yet)
  const startEntity = preEntity ?? (prefill ? undefined : (entities.find((e) => e.is_default) ?? entities[0]));
  const entityField: FieldSpec[] = multi
    ? [
        {
          name: "entity_id",
          label: t("registrations.fields.entity"),
          type: "custom",
          required: true,
          readOnly: !isNew,
          help: t("registrations.help.entity"),
          render: (p) => (
            <Select
              id={p.id}
              value={p.value}
              onChange={(v) => {
                p.onChange(v);
                // the registration's country follows the entity's; the type is kept while that stays the same
                const country = entities.find((e) => e.id === v)?.country ?? home;
                if (country !== String(p.values.country ?? "")) {
                  p.setValue("country", country);
                  // a type the link asked for stays (the server refuses it for a country whose pack lacks it)
                  if (String(p.values.type_code ?? "") !== prefill?.type) p.setValue("type_code", "");
                }
              }}
              options={entities.map((e) => ({ value: e.id, label: e.legal_name, hint: e.code }))}
              disabled={p.disabled}
              invalid={p.invalid}
            />
          ),
        },
      ]
    : [];
  // END #227 REX

  // Draft with AI (New registration only): the certificate fills type, number, country, issuer and dates; the drawer keeps the
  // certificate's document id so the saved registration has it attached. Nothing is saved until "Add registration".
  const outcome = useDraftOutcome();
  const [documentId, setDocumentId] = useState<string | null>(null);
  const [marks, setMarks] = useState<DraftMarks>({});
  const startCountry = (multi && startEntity?.country) || home;
  const forgetDraft = () => {
    setDocumentId(null);
    setMarks({});
  };
  const draftRow: FieldSpec[] = isNew
    ? [
        {
          name: "_draft",
          label: "",
          type: "custom",
          span: 2,
          // A custom field is the only way to reach the drawer's form values from here: SectionDrawer (components/patterns,
          // do not touch) has no slot above its fields. Follow-up: give it an `intro` slot like the create drawers have.
          render: (p) => (
            <>
            <FormDraftButton
              kind="registration"
              className="max-md:min-h-11 max-md:w-full md:self-start"
              outcome={outcome}
              // The country the drawer opened with is a default, not something the person filled in.
              current={() => {
                const filled = filledStrings(p.values, ["type_code", "number", "country", "issuer", "valid_from", "valid_to"]);
                if (filled.country === startCountry) delete filled.country;
                return { ...filled, ...(documentId ? { document_id: documentId } : {}) };
              }}
              apply={(picked) => {
                const r = applyRegistrationDraft(picked);
                putValues(p.setValue, r.values);
                // A new country with no type from the draft: the old type may not exist there (the country picker clears it the
                // same way). A type the link asked for stays when the country is the one the drawer opened with.
                const moved = r.values.country && r.values.country !== String(p.values.country ?? "");
                if (moved && !r.values.type_code) p.setValue("type_code", r.values.country === startCountry && prefill?.type ? prefill.type : "");
                if (r.documentId) setDocumentId(r.documentId);
                setMarks((prev) => ({ ...prev, ...Object.fromEntries(r.applied.filter((f) => f.path !== "document_id").map((f) => [f.path, { confidence: f.confidence, value: r.values[f.path] }])) }));
                return r.applied;
              }}
            />
            <DraftMarksSync values={p.values} marks={marks} onChange={setMarks} />
            </>
          ),
        },
      ]
    : [];

  const fields: FieldSpec[] = [
    ...draftRow,
    // BEGIN #227 REX
    ...entityField,
    // END #227 REX
    {
      name: "country",
      label: t("registrations.fields.country"),
      type: "custom",
      required: true,
      readOnly: !isNew,
      help: t("registrations.help.country"),
      render: (p) => (
        <CountryPicker
          id={p.id}
          value={p.value}
          disabled={p.disabled}
          invalid={p.invalid}
          onChange={(v) => {
            p.onChange(v);
            p.setValue("type_code", "");
          }}
        />
      ),
    },
    {
      name: "type_code",
      label: t("registrations.fields.type"),
      type: "custom",
      required: true,
      readOnly: !isNew,
      render: (p) => <TypeSelect id={p.id} country={String(p.values.country ?? "")} value={p.value} onChange={p.onChange} disabled={p.disabled} invalid={p.invalid} held={multi ? held.filter((h) => (h.entity_id ?? null) === (String(p.values.entity_id ?? "") || null)) : held} keep={r?.type_code} />,
    },
    {
      name: "number",
      label: t("registrations.fields.number"),
      type: "text",
      required: true,
      help: t("registrations.help.number"),
      validate: (v, values) => {
        if (!v || !values.type_code) return null;
        const c = checkRegistrationNumber(String(values.country ?? home), String(values.type_code), v);
        return c.ok ? null : c.message;
      },
    },
    {
      name: "valid_from",
      label: t("registrations.fields.validFrom"),
      type: "date",
    },
    {
      name: "valid_to",
      label: t("registrations.fields.validTo"),
      type: "date",
      validate: (v, values) => (v && values.valid_from && v < String(values.valid_from) ? t("registrations.errors.dates") : null),
    },
    {
      name: "issuer",
      label: t("registrations.fields.issuer"),
      type: "text",
      placeholder: t("registrations.placeholders.issuer"),
    },
    {
      name: "scope",
      label: t("registrations.fields.scope"),
      type: "text",
      placeholder: t("registrations.placeholders.scope"),
      help: t("registrations.help.scope"),
    },
    {
      name: "print_on_documents",
      label: t("registrations.fields.print"),
      type: "checkbox",
      span: 2,
      help: t("registrations.help.print"),
    },
    {
      name: "notes",
      label: t("registrations.fields.notes"),
      type: "textarea",
      span: 2,
    },
  ];

  return (
    <SectionDrawer
      key={isNew ? "new" : (r?.id ?? "none")}
      open={!!editing}
      onClose={() => {
        outcome.discarded();
        forgetDraft();
        onClose();
      }}
      title={isNew ? t("registrations.add") : t("registrations.editTitle", { name: r?.type_name ?? "" })}
      saveLabel={isNew ? t("registrations.addConfirm") : t("common.save")}
      fields={withMarks(fields, marks)}
      initial={
        r
          ? {
              // BEGIN #227 REX
              entity_id: r.entity_id ?? "",
              // END #227 REX
              country: r.country,
              type_code: r.type_code,
              number: r.number,
              valid_from: r.valid_from ?? "",
              valid_to: r.valid_to ?? "",
              issuer: r.issuer ?? "",
              scope: r.scope ?? "",
              print_on_documents: r.print_on_documents,
              notes: r.notes ?? "",
            }
          : {
              // BEGIN #227 REX
              entity_id: multi ? (startEntity?.id ?? "") : "",
              country: (multi && startEntity?.country) || home,
              type_code: prefill?.type ?? "",
              // END #227 REX
              number: "",
              print_on_documents: true,
            }
      }
      onSave={async (v: FormValues) => {
        const country = str(v.country) || home;
        const body: RegistrationCreate = {
          // BEGIN #227 REX
          ...(multi && str(v.entity_id) ? { entity_id: str(v.entity_id) } : {}),
          // END #227 REX
          country,
          type_code: str(v.type_code),
          number: str(v.number).toUpperCase().replace(/\s+/g, ""),
          valid_from: str(v.valid_from) || null,
          valid_to: str(v.valid_to) || null,
          issuer: str(v.issuer) || null,
          scope: str(v.scope) || null,
          notes: str(v.notes) || null,
          print_on_documents: v.print_on_documents === true,
          ...(isNew && documentId ? { document_id: documentId } : {}),
        };
        const types = await client.ensureQueryData({
          queryKey: registrationKeys.types(country),
          queryFn: () => registrationsApi().types(country),
        });
        throwIfErrors(
          validateRegistrationForm(
            body,
            types.types.find((x) => x.code === body.type_code),
            country,
          ),
        );
        if (r) {
          const { country: _c, type_code: _t, entity_id: _e, ...patch } = body; // #227 REX: entity_id
          void _c;
          void _t;
          void _e; // #227 REX
          await update.mutateAsync({ registration: r, patch });
        } else await create.mutateAsync(body);
        outcome.saved(body);
        forgetDraft();
        // BEGIN #227 REX: the entity detail lists its registrations ("Add REX number" goes away once one is live)
        void client.invalidateQueries({ queryKey: ["entities"] });
        // END #227 REX
      }}
    />
  );
}

function TypeSelect({
  id,
  country,
  value,
  onChange,
  disabled,
  invalid,
  held,
  keep,
}: {
  id: string;
  country: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  held: Registration[];
  keep?: string;
}) {
  const { t } = useSettingsT();
  const types = useRegistrationTypes(country || null);
  const list = types.data?.types ?? [];
  const options = (
    keep
      ? list
      : addableTypes(
          list,
          held.filter((r) => r.country === country),
        )
  ).map((x) => ({ value: x.code, label: x.name, hint: x.code }));
  const hint = list.find((x) => x.code === value)?.hint;
  return (
    <div className="flex flex-col gap-1">
      <Select
        id={id}
        value={value}
        onChange={onChange}
        options={options}
        disabled={disabled || types.isPending}
        invalid={invalid}
        placeholder={types.isPending ? t("registrations.loadingTypes") : t("registrations.chooseType")}
      />
      {hint && <span className="text-[12px] leading-[17px] text-ink-4">{hint}</span>}
    </div>
  );
}

/** PackForm over every registration the home pack knows: fill several at once (onboarding uses the same). */
function PackDrawer({ open, onClose, country, held }: { open: boolean; onClose: () => void; country: string; held: Registration[] }) {
  const { t } = useSettingsT();
  const save = usePackSave(country, held);
  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={t("registrations.packTitle", {
        country: country ? countryName(country) : "",
      })}
      description={t("registrations.packBody")}
      size="md"
    >
      {open && country && (
        <DrawerBody>
          <PackForm
            country={country}
            section="registrations"
            initial={packInitial(held)}
            saveLabel={t("registrations.packSave")}
            onSave={async (values) => {
              await save(values);
              onClose();
            }}
          />
        </DrawerBody>
      )}
    </Drawer>
  );
}

/** Current registrations as PackForm values: one number (or one per line) and the expiry per type. */
export function packInitial(held: readonly Registration[]): FormValues {
  const out: FormValues = {};
  for (const r of held) {
    out[r.type_code] = out[r.type_code] ? `${out[r.type_code]}\n${r.number}` : r.number;
    if (r.valid_to) out[`${r.type_code}.expires_on`] = r.valid_to;
  }
  return out;
}

/** Save PackForm values: new numbers are created, a changed single number or expiry is updated. Nothing is archived here. */
export function usePackSave(country: string, held: readonly Registration[]) {
  const create = useCreateRegistration();
  const update = useUpdateRegistration();
  return async (values: FormValues) => {
    const codes = Object.keys(values).filter((k) => !k.includes("."));
    for (const code of codes) {
      const raw = typeof values[code] === "string" ? (values[code] as string) : "";
      const numbers = raw
        .split(/[\n,;]+/)
        .map((x) => x.trim())
        .filter(Boolean);
      const expires = (values[`${code}.expires_on`] as string | undefined) || null;
      const existing = held.filter((r) => r.type_code === code);
      for (const n of numbers) {
        const same = existing.find((r) => r.number === n);
        if (same) {
          if (expires && same.valid_to !== expires)
            await update.mutateAsync({
              registration: same,
              patch: { valid_to: expires },
            });
          continue;
        }
        if (existing.length === 1 && numbers.length === 1)
          await update.mutateAsync({
            registration: existing[0],
            patch: { number: n, valid_to: expires ?? existing[0].valid_to },
          });
        else
          await create.mutateAsync({
            country,
            type_code: code,
            number: n,
            valid_to: expires,
            print_on_documents: true,
          });
      }
    }
  };
}
