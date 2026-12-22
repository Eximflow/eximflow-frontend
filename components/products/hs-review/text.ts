"use client";

import { useMemo } from "react";
import type { HsFact } from "@/lib/api/products";
import { useT } from "@/lib/i18n";

export const FULL_DATE = { day: "numeric", month: "short", year: "numeric" } as const;

/** Labels and values of the facts a suggestion used. Product fields keep the names the Details tab uses. */
export function useFactText() {
  const t = useT("products");
  return useMemo(() => {
    const fields: Record<string, string> = {
      name: t("fields.name"),
      description: t("fields.description"),
      technical_name: t("fields.technicalName"),
      cas_number: t("fields.cas"),
      grade: t("fields.grade"),
      customs_description: t("fields.customsDescription"),
    };
    // A fact a question asked for has a key only ("freeze_dried"): show it as words.
    const label = (f: HsFact) => fields[f.fact] ?? (f.fact.charAt(0).toUpperCase() + f.fact.slice(1)).replace(/_/g, " ");
    const value = (f: HsFact) => f.value ?? t("hsReview.dontKnow");
    return { label, value };
  }, [t]);
}
