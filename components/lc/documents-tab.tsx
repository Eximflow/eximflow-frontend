"use client";

// LC-03b Required documents: one card per 46A clause — document, originals and copies, issuer, the structured
// requirements, the verbatim wording, soft-clause flag and the 47A conditions that bind it.
import { useT } from "@/lib/i18n";
import { ButtonLink, Callout, Pill, Tag } from "@/components/ui";
import { IconExternal } from "@/components/ui/icons";
import { requiredDocuments, type LetterOfCredit } from "@/lib/api/lc";
import { cn } from "@/lib/cn";
import { isDocType } from "./labels";

export function DocumentsTab({ lc }: { lc: LetterOfCredit }) {
  const t = useT("lc");
  const rows = requiredDocuments(lc);
  const shipments = (lc.links ?? []).filter((l) => l.subject_type === "shipment" && l.ref);
  const general = (lc.conditions ?? []).filter((c) => c.applies_to.includes("ALL"));
  if (!rows.length) return <Callout tone="info">{t("documents.none")}</Callout>;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-hairline bg-panel px-4 py-3 shadow-raise md:px-5">
        <p className="m-0 text-[13px] text-ink-3">{t("documents.summary", { count: rows.length, risky: rows.filter((r) => r.risky).length })}</p>
        {shipments.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {shipments.map((s) => (
              <ButtonLink key={s.id ?? s.subject_id} size="sm" variant="secondary" href={`/shipments/${s.ref}/documents#lc-46a`} iconEnd={<IconExternal size={13} />}>
                {t("documents.pushTo", { ref: s.ref ?? "" })}
              </ButtonLink>
            ))}
          </div>
        ) : (
          <span className="text-[12.5px] text-ink-4">{t("documents.linkFirst")}</span>
        )}
      </div>
      <ol className="m-0 grid list-none gap-4 p-0 xl:grid-cols-2">
        {rows.map((d) => (
          <li key={d.position} className={cn("flex min-w-0 flex-col gap-3 rounded-card border bg-panel p-4 shadow-raise md:p-5", d.risky ? "border-warn-line" : "border-hairline")}>
            <header className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <span className="mono rounded-chip bg-subtle px-1.5 py-0.5 text-[11.5px] text-ink-3">46A.{d.position}</span>
                <h3 className="m-0 text-[14px] font-semibold text-ink">{isDocType(d.documentTypeCode) ? t(`docType.${d.documentTypeCode}`) : d.documentTypeCode}</h3>
              </div>
              {d.risky && <Pill tone="warn">{t("documents.softClause")}</Pill>}
            </header>
            <div className="flex flex-wrap gap-1.5">
              {d.originals !== null && <Tag>{t("documents.originals", { n: d.originals })}</Tag>}
              {d.copies !== null && <Tag>{t("documents.copies", { n: d.copies })}</Tag>}
              {d.fullSet && <Tag>{t("documents.fullSet")}</Tag>}
              {d.issuer && <Tag>{t("documents.issuer", { issuer: d.issuer })}</Tag>}
              {Object.entries(d.requiredFields).map(([k, v]) => (
                <Tag key={k}>
                  {k.replace(/_/g, " ")}: {v === true ? t("shared.yes") : v === false ? t("shared.no") : String(v)}
                </Tag>
              ))}
            </div>
            <blockquote className="m-0 rounded-control border-s-2 border-line bg-subtle px-3 py-2">
              <p className="mono m-0 whitespace-pre-wrap break-words text-[12px] leading-[1.55] text-ink-2" dir="ltr">
                {d.wording}
              </p>
            </blockquote>
            {d.conditions.filter((c) => !general.some((g) => g.position === c.position)).length > 0 && (
              <div className="flex flex-col gap-1.5">
                <span className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-ink-4">{t("documents.conditions")}</span>
                <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                  {d.conditions
                    .filter((c) => !general.some((g) => g.position === c.position))
                    .map((c) => (
                      <li key={c.position} className="flex flex-col gap-0.5 text-[12.5px]">
                        <span className={cn("font-medium", c.risky ? "text-warn-ink" : "text-ink-2")}>
                          47A.{c.position} · {t(`conditionKind.${c.kind}`)}
                        </span>
                        <span className="mono text-[11.5px] text-ink-4" dir="ltr">
                          {c.wording}
                        </span>
                      </li>
                    ))}
                </ul>
              </div>
            )}
          </li>
        ))}
      </ol>
      {general.length > 0 && (
        <section className="rounded-card border border-hairline bg-panel p-4 shadow-raise md:p-5" aria-labelledby="lc-general">
          <h3 id="lc-general" className="m-0 mb-3 text-[14px] font-semibold">
            {t("documents.allDocuments")}
          </h3>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {general.map((c) => (
              <li key={c.position} className="flex flex-col gap-0.5 text-[12.5px]">
                <span className={cn("font-medium", c.is_risky ? "text-warn-ink" : "text-ink-2")}>
                  47A.{c.position} · {t(`conditionKind.${c.kind}`)}
                </span>
                <span className="mono text-[11.5px] text-ink-4" dir="ltr">
                  {c.raw_clause}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
