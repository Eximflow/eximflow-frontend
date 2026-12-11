"use client";

// SET-03 › E-invoicing: per legal entity, which e-invoicing schemes of its country apply and since when (#35).
import { useState } from "react";
import { useEntities } from "@/lib/api/entities/hooks";
import type { Entity } from "@/lib/api/entities/logic";
import { useEntityEInvoicing, usePutEntityEInvoicing } from "@/lib/api/e-invoicing/hooks";
import { scopeBody, scopeState, scopeTone, sortedPhases, type EInvoiceScope, type ScopeState } from "@/lib/api/e-invoicing/logic";
import { etagOf } from "@/lib/api/core/etag";
import { formatDay } from "@/lib/dates";
import { Button, DateInput, RadioGroup, Textarea, Flag } from "@/components/ui";
import { formatAmount } from "@/components/ui/lib/money";
import { countryName } from "@/components/ui/display";
import { DATE_Y, Panel, PanelHead, QueryGate, ReadOnlyNote, StatusLabel, useHas, useRun, useSettingsT } from "../kit";

export function EInvoicingSection() {
  const { t } = useSettingsT();
  const has = useHas();
  const entities = useEntities();
  const canEdit = has("settings:manage");
  return (
    <section aria-labelledby="e-invoicing-heading" data-section="e-invoicing" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 id="e-invoicing-heading" className="m-0 text-[15px] font-semibold text-ink">
          {t("eInvoicing.title")}
        </h2>
        <p className="m-0 max-w-[68ch] text-[13px] text-ink-3">{t("eInvoicing.intro")}</p>
      </div>
      {!canEdit && has("tenant:read") && <ReadOnlyNote>{t("eInvoicing.readOnly")}</ReadOnlyNote>}
      {!has("tenant:read") ? (
        <ReadOnlyNote>{t("eInvoicing.noAccess")}</ReadOnlyNote>
      ) : (
        <QueryGate query={entities} fields={3}>
          {() =>
            (entities.data?.items ?? []).length === 0 ? (
              <p className="m-0 text-[13px] text-ink-4">{t("eInvoicing.noEntities")}</p>
            ) : (
              <div className="flex flex-col gap-4">
                {(entities.data?.items ?? [])
                  .filter((e) => !e.archived_at)
                  .map((e) => (
                    <EntitySchemes key={e.id} entity={e} canEdit={canEdit} />
                  ))}
              </div>
            )
          }
        </QueryGate>
      )}
    </section>
  );
}

function EntitySchemes({ entity, canEdit }: { entity: Entity; canEdit: boolean }) {
  const { t } = useSettingsT();
  const q = useEntityEInvoicing(entity.id);
  const items = q.data?.items ?? [];
  return (
    <Panel>
      <PanelHead
        title={
          <span className="flex min-w-0 items-center gap-2">
            <Flag country={entity.country} size={14} />
            <span className="truncate">{entity.legal_name}</span>
            <span className="mono text-[11.5px] font-normal text-ink-4">{entity.code}</span>
          </span>
        }
      />
      <div className="px-4 pb-4">
        <QueryGate query={q} fields={2}>
          {() =>
            items.length === 0 ? (
              <p className="m-0 text-[13px] text-ink-4">{t("eInvoicing.noSchemes", { country: countryName(entity.country) })}</p>
            ) : (
              <ul aria-label={t("eInvoicing.list", { name: entity.legal_name })} className="m-0 flex list-none flex-col divide-y divide-hairline p-0">
                {items.map((s) => (
                  <li key={`${s.scheme_code}:${s.version ?? 0}`} className="py-4 first:pt-0 last:pb-0">
                    <Scheme entityId={entity.id} scheme={s} canEdit={canEdit} />
                  </li>
                ))}
              </ul>
            )
          }
        </QueryGate>
      </div>
    </Panel>
  );
}

function stateText(t: ReturnType<typeof useSettingsT>["t"], s: EInvoiceScope): string {
  const state = scopeState(s);
  if (state === "in") return s.since ? t("eInvoicing.state.inSince", { date: formatDay(s.since, DATE_Y) }) : t("eInvoicing.state.in");
  return state === "out" ? t("eInvoicing.state.out") : t("eInvoicing.state.unanswered");
}

function Scheme({ entityId, scheme, canEdit }: { entityId: string; scheme: EInvoiceScope; canEdit: boolean }) {
  const { t } = useSettingsT();
  const save = usePutEntityEInvoicing();
  const run = useRun();
  const saved = scopeState(scheme);
  const [state, setState] = useState<ScopeState>(saved);
  const [since, setSince] = useState<string | null>(scheme.since);
  const [basis, setBasis] = useState(scheme.basis ?? "");
  const dirty = state !== saved || (state === "in" && since !== scheme.since) || basis.trim() !== (scheme.basis ?? "");
  const [tried, setTried] = useState(false);
  const canSave = canEdit && state !== "unanswered" && dirty;
  // The API refuses "in scope" without a date (422 e_invoice_since_required).
  const sinceMissing = state === "in" && !since;
  const phases = sortedPhases(scheme.phases);

  return (
    <div className="flex flex-col gap-3" data-scheme={scheme.scheme_code}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <h3 className="m-0 text-[14px] font-semibold text-ink">{scheme.scheme_name}</h3>
          <div className="text-[12.5px] text-ink-4">{t("eInvoicing.issuedThrough", { name: scheme.issued_through })}</div>
        </div>
        <StatusLabel tone={scopeTone(saved)}>{stateText(t, scheme)}</StatusLabel>
      </div>
      {phases.length > 0 && (
        <ol aria-label={t("eInvoicing.phases", { name: scheme.scheme_name })} className="m-0 flex list-none flex-col gap-1 p-0 text-[13px] text-ink-3">
          {phases.map((p) => (
            <li key={`${p.starts}:${p.scope}`}>
              {p.threshold && p.currency
                ? t("eInvoicing.phaseWithThreshold", { date: formatDay(p.starts, DATE_Y), scope: p.scope, amount: `${p.currency} ${formatAmount(p.threshold, p.currency)}` })
                : t("eInvoicing.phase", { date: formatDay(p.starts, DATE_Y), scope: p.scope })}
            </li>
          ))}
        </ol>
      )}
      {saved === "unanswered" && <p className="m-0 text-[12.5px] text-warn-ink">{t("eInvoicing.unansweredHint")}</p>}
      {canEdit ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!canSave) return;
            if (sinceMissing) {
              setTried(true);
              return;
            }
            void run(
              () =>
                save.mutateAsync({
                  path: { entity_id: entityId, scheme_code: scheme.scheme_code },
                  body: scopeBody(state, since, basis),
                  ifMatch: scheme.version != null ? etagOf({ version: scheme.version }) : undefined,
                }),
              { success: t("eInvoicing.saved", { name: scheme.scheme_name }) },
            );
          }}
        >
          <RadioGroup<ScopeState>
            label={t("eInvoicing.choice", { name: scheme.scheme_name })}
            orientation="horizontal"
            value={state}
            onChange={setState}
            options={[
              { value: "in", label: t("eInvoicing.state.in") },
              { value: "out", label: t("eInvoicing.state.out") },
              { value: "unanswered", label: t("eInvoicing.state.unanswered"), disabled: true },
            ]}
          />
          {state === "in" && <DateInput label={t("eInvoicing.since")} value={since} onChange={(v) => setSince(v)} required error={tried && sinceMissing ? t("eInvoicing.sinceRequired") : undefined} className="max-w-[260px]" />}
          {state !== "unanswered" && <Textarea label={t("eInvoicing.basis")} hint={t("eInvoicing.basisHint")} optional value={basis} onChange={setBasis} rows={2} maxLength={500} />}
          <div>
            <Button type="submit" variant="primary" size="sm" disabled={!canSave} loading={save.isPending}>
              {t("eInvoicing.save")}
            </Button>
          </div>
        </form>
      ) : (
        scheme.basis && <p className="m-0 text-[13px] text-ink-3">{t("eInvoicing.basisLine", { basis: scheme.basis })}</p>
      )}
    </div>
  );
}
