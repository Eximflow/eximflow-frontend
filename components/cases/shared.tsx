"use client";

/** Labels and small pieces shared by the cases screens (CASE-01..03). Strings live in messages/en/inbox.json `cases.*`. */
import { StatusText } from "@/components/patterns";
import { Pill } from "@/components/ui";
import { useT } from "@/lib/i18n";
import { PRIORITY_TONE, STATUS_TONE, type CasePriority, type CaseRead, type CaseStatus } from "@/lib/api/cases";

type Values = Record<string, string | number | Date | null | undefined>;
export type Tx = (key: string, values?: Values) => string;

/** The inbox translator with `tx` for keys built at run time (status, priority and category labels). */
export function useCasesT() {
  const t = useT("inbox");
  const tx = t as unknown as Tx;
  const c = (key: string, values?: Values) => tx(`cases.${key}`, values);
  return { t, tx, c };
}

export function CaseStatusText({ status }: { status: CaseStatus }) {
  const { c } = useCasesT();
  return <StatusText tone={STATUS_TONE[status]}>{c(`status.${status}`)}</StatusText>;
}

export function PriorityPill({ priority }: { priority: CasePriority }) {
  const { c } = useCasesT();
  return <Pill tone={PRIORITY_TONE[priority]}>{c(`priority.${priority}`)}</Pill>;
}

export const caseHref = (c: Pick<CaseRead, "id">) => `/cases/${encodeURIComponent(c.id)}`;
