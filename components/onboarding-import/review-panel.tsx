"use client";

// The Review tab. This ticket shows what was found per kind; the review ticket replaces this file with the real list.
import type { OnboardingImport } from "@/lib/api/onboarding-import";
import { PROPOSAL_KINDS } from "@/lib/api/onboarding-import";
import { formatNumber } from "@/lib/format";
import { useOiT } from "./reasons";

export function ReviewPanel({ batch }: { batch: OnboardingImport }) {
  const { tx } = useOiT();
  const lines = PROPOSAL_KINDS.map((k) => ({ kind: k, count: batch.proposals_by_kind?.[k]?.proposed ?? 0 })).filter((l) => l.count > 0);
  return (
    <section aria-label={tx("tabs.review")} className="flex flex-col gap-3 rounded-card border border-hairline bg-panel p-4 shadow-raise">
      {lines.length === 0 ? (
        <p className="m-0 text-[13px] text-ink-3">{tx("review.empty")}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[13.5px] text-ink">
          {lines.map((l) => (
            <li key={l.kind}>{tx("review.line", { kind: tx(`review.kind.${l.kind}`), count: formatNumber(l.count) })}</li>
          ))}
        </ul>
      )}
      {batch.reading && <p className="m-0 text-[12.5px] text-ink-4">{tx("review.reading")}</p>}
    </section>
  );
}
