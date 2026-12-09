"use client";

// SET-15 "Data region": per legal entity, the suggested hosting regions and the residency rules that apply (ADR 0282).
import { regionLabel } from "@/lib/api/security";
import { useWorkspaceResidency, type EntityResidency } from "@/lib/api/workspace/residency";
import { useWorkspace } from "@/lib/api/workspace/hooks";
import { Button, Callout, Pill } from "@/components/ui";
import { Panel, PanelHead, useSettingsT } from "../kit";

export function ResidencyCard() {
  const { t } = useSettingsT();
  const q = useWorkspaceResidency();
  const ws = useWorkspace();
  const home = q.data?.home_cell ?? ws.data?.home_cell;
  return (
    <Panel as="section" aria-labelledby="residency-h">
      <PanelHead title={<span id="residency-h">{t("residency.title")}</span>} meta={home ? t("residency.meta", { region: regionLabel(home) }) : t("residency.metaNone")} />
      {q.error ? (
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 text-[13px] text-ink-3">
          <span>{t("residency.error")}</span>
          <Button size="sm" variant="secondary" onClick={() => q.refetch()}>
            {t("residency.retry")}
          </Button>
        </div>
      ) : q.isPending ? (
        <div className="skeleton m-4 h-20 rounded-control" aria-busy="true" />
      ) : (
        (() =>
          q.data!.entities.length === 0 ? (
            <p className="m-0 p-4 text-[13px] text-ink-3">{t("residency.empty")}</p>
          ) : (
            <div className="flex min-w-0 flex-col divide-y divide-hairline">
              {q.data!.entities.map((e) => (
                <Entity key={e.entity_id} entity={e} home={q.data!.home_cell} />
              ))}
            </div>
          ))()
      )}
    </Panel>
  );
}

function Entity({ entity, home }: { entity: EntityResidency; home: string }) {
  const { t } = useSettingsT();
  const regions = entity.suggested_cells.map(regionLabel).join(", ");
  return (
    <section className="flex min-w-0 flex-col gap-3 p-4" aria-label={t("residency.entity", { country: entity.country })}>
      <div className="min-w-0">
        <div className="text-[13.5px] font-medium text-ink">{t("residency.entity", { country: entity.country })}</div>
        <div className="text-[12.5px] text-ink-3">{entity.suggested_cells.length ? t("residency.suggested", { regions }) : t("residency.noSuggestion")}</div>
      </div>
      {!entity.matches_suggestion && <Callout tone="warn">{t("residency.mismatch", { region: regionLabel(home), regions })}</Callout>}
      {entity.rules.length === 0 ? (
        <p className="m-0 text-[12.5px] text-ink-3">{t("residency.noRules")}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {entity.rules.map((r) => (
            <li key={r.code} className="min-w-0 rounded-card bg-subtle p-3">
              <div className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-ink">
                <span className="min-w-0">{r.summary}</span>
                {r.status === "to_verify" && <Pill tone="warn">{t("residency.toVerify")}</Pill>}
              </div>
              <div className="mt-1 text-[12.5px] text-ink-3">{r.legal_basis}</div>
              {r.authorisation && <p className="m-0 mt-1 text-[12.5px] text-ink-3">{r.authorisation}</p>}
              {r.tenant_duty && (
                <p className="m-0 mt-2 text-[12.5px] text-ink-2">
                  <span className="font-medium">{t("residency.duty")}</span> {r.tenant_duty}
                </p>
              )}
              {r.status === "to_verify" && r.verify && <p className="m-0 mt-1 text-[12.5px] text-ink-3">{r.verify}</p>}
              {r.sources.length > 0 && (
                <ul className="m-0 mt-2 flex list-none flex-wrap gap-x-3 gap-y-1 p-0 text-[12.5px]">
                  {r.sources.map((s, i) => (
                    <li key={s}>
                      <a href={s} target="_blank" rel="noopener noreferrer">
                        {t("residency.source", { n: i + 1 })}
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
