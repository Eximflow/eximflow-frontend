"use client";

import Link from "next/link";
import { isDocType } from "@/components/lc/labels";
import { requiredDocuments } from "@/lib/api/lc/logic";
import { useLetterOfCredit } from "@/lib/api/lc/hooks";
import type { RequiredDocument } from "@/lib/api/shipments";
import { useT } from "@/lib/i18n";
import { Section, SectionState } from "./section";

// A linked credit is the source of truth, including amendments. Don't copy its text into
// the starter rules or count another approval for the same document.
export function LcChecklist({ lcId, requirements }: { lcId: string; requirements: RequiredDocument[] }) {
  const t = useT("lc");
  const query = useLetterOfCredit(lcId);
  const lc = query.data;
  const clauses = new Map<string, { code: string; wording: string; positions: number[] }>();
  for (const d of lc ? requiredDocuments(lc) : []) {
    const key = JSON.stringify([d.documentTypeCode, d.wording]);
    const existing = clauses.get(key);
    if (existing) existing.positions.push(d.position);
    else clauses.set(key, { code: d.documentTypeCode, wording: d.wording, positions: [d.position] });
  }
  return (
    <Section
      id="lc-46a"
      className="scroll-mt-24"
      title={`46A · ${t("tabs.documents")}`}
      count={lc ? clauses.size : undefined}
      description={lc && (
        <>
          <Link className="text-action hover:underline" href={`/letters-of-credit/${lc.id}?tab=documents`}>
            {t("register.columns.number")} · {lc.lc_number || lc.id}
          </Link>
          {" · "}{t(`status.${lc.status}`)}
        </>
      )}
    >
      <SectionState loading={query.isLoading} error={query.error} onRetry={() => void query.refetch()} />
      {lc && !clauses.size && <p className="m-0 text-[13px] text-ink-3">{t("documents.none")}</p>}
      <ol className="m-0 list-none divide-y divide-hairline p-0">
        {Array.from(clauses, ([key, { code, wording, positions }]) => {
          const match = requirements.find((doc) => doc.document_type_code === code);
          return (
            <li key={key} className="py-2 text-[13px]">
              <span className="mono me-2 text-ink-4">{positions.map((n) => `46A.${n}`).join(", ")}</span>
              {match ? (
                <a className="text-action hover:underline" href={`#doc-${code}`}>{match.name}</a>
              ) : isDocType(code) ? t(`docType.${code}`) : code}
              <p dir="auto" className="m-0 mt-1 whitespace-pre-wrap break-words text-ink-2">{wording}</p>
            </li>
          );
        })}
      </ol>
    </Section>
  );
}
