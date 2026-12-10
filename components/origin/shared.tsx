"use client";

/** Small pieces the origin tab and the worksheet page share (ORG-01). */
import { useMemo } from "react";
import { Pill } from "@/components/ui";
import { isApiError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import type { OriginWorksheet } from "@/lib/api/origin";
import { useLooseT } from "@/components/products/shared";

/** Text for a failed request: the origin copy for the server's stable code, else the shared error copy. */
export function useOriginErrorText(): (err: unknown) => string {
  const lt = useLooseT("products");
  const generic = useErrorText();
  return useMemo(
    () => (err: unknown) => {
      if (isApiError(err) && err.code && lt.has(`origin.errors.${err.code}`)) return lt(`origin.errors.${err.code}`);
      return generic(err);
    },
    [lt, generic],
  );
}

/** "Qualifies" / "Doesn't qualify", with "Archived" for a replaced version. */
export function WorksheetPill({ worksheet: w }: { worksheet: Pick<OriginWorksheet, "result_status" | "archived_at"> }) {
  const lt = useLooseT("products");
  if (w.archived_at) return <Pill tone="neutral">{lt("origin.status.archived")}</Pill>;
  return <Pill tone={w.result_status === "pass" ? "ok" : "block"}>{lt(`origin.status.${w.result_status}`)}</Pill>;
}
