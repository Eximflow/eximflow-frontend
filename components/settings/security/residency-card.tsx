"use client";

// SET-15 "Data region": per legal entity, the suggested hosting regions and the residency rules that apply (ADR 0282).
import { regionLabel } from "@/lib/api/security";
import { useWorkspaceResidency, type EntityResidency } from "@/lib/api/workspace/residency";
import { useWorkspace } from "@/lib/api/workspace/hooks";
import { useEntities } from "@/lib/api/entities/hooks";
import { useLocale } from "@/lib/i18n/provider";
import { Callout, Pill } from "@/components/ui";
import { Panel, PanelHead, QueryGate, useSettingsT } from "../kit";

// Pack sources can include a citation after the URL, or consist entirely of prose.
function Source({ source, label }: { source: string; label: string }) {
  const [href, ...note] = source.trim().split(/\s+/);
  if (!/^https?:\/\//i.test(href) || !URL.canParse(href)) return <>{source}</>;
  return (
    <>
      <a href={href} target="_blank" rel="noopener noreferrer">{label}</a>
      {note.length > 0 && ` ${note.join(" ")}`}
    </>
  );
}

export function ResidencyCard() {
  const { t } = useSettingsT();
  const q = useWorkspaceResidency();
  const ws = useWorkspace();
  const entities = useEntities();
  const names = new Map((entities.data?.items ?? []).map((e) => [e.id, e.legal_name]));
  const home = q.data?.home_cell ?? ws.data?.home_cell;
  return (
    <Panel as="section" aria-labelledby="residency-h">
      <PanelHead title={<span id="residency-h">{t("residency.title")}</span>} meta={home ? t("residency.meta", { region: regionLabel(home) }) : t("residency.metaNone")} />
      <QueryGate query={q} fields={3}>
        {() =>
          q.data!.entities.length === 0 ? (
            <p className="m-0 p-4 text-[13px] text-ink-3">{t("residency.empty")}</p>
          ) : (
            <div className="flex min-w-0 flex-col divide-y divide-hairline">
              {q.data!.entities.map((e) => (
                <Entity key={e.entity_id} entity={e} home={q.data!.home_cell} name={names.get(e.entity_id)} />
              ))}
            </div>
          )
        }
      </QueryGate>
    </Panel>
  );
}

function countryName(code: string, locale: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

function Entity({ entity, home, name }: { entity: EntityResidency; home: string; name?: string }) {
  const { t } = useSettingsT();
  const locale = useLocale();
  const label = name ?? t("residency.entity", { country: countryName(entity.country, locale) });
  const regions = entity.suggested_cells.map(regionLabel).join(", ");
  return (
    <section className="flex min-w-0 flex-col gap-3 p-4" aria-label={label}>
      <div className="min-w-0">
        <div className="text-[13.5px] font-medium text-ink">{label}</div>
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
                      <Source source={s} label={t("residency.source", { n: i + 1 })} />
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
