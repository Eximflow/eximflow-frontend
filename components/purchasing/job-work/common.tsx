"use client";

/** Job work display bits and error text shared by JW-01 and JW-02. */
import { useMemo } from "react";
import { StatusText } from "@/components/patterns";
import { unitLabel } from "@/components/ui";
import { qtyText } from "@/components/stock/common";
import { useApiErrorText, useLooseT, type IssueLike } from "@/components/products/shared";
import { isApiError, isConflictError } from "@/lib/api/core/errors";
import { JOB_WORK_TONE } from "@/lib/api/job-work/logic";
import type { JobWorkStatus } from "@/lib/api/job-work/types";

export function JobWorkStatusText({ status }: { status: JobWorkStatus }) {
  const lt = useLooseT("purchasing");
  return <StatusText tone={JOB_WORK_TONE[status]}>{lt(`jobWork.statuses.${status}`)}</StatusText>;
}

/** Quantities in a message read with grouping and a unit symbol, whatever the server sent as plain decimals. */
function readable(params: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...params };
  for (const k of ["available", "open", "asked", "quantity"]) if (typeof out[k] === "string" && /^-?\d+(\.\d+)?$/.test(out[k] as string)) out[k] = qtyText(out[k] as string);
  for (const k of ["unit", "product_unit"]) if (typeof out[k] === "string") out[k] = unitLabel(out[k] as string);
  return out;
}

/** The copy for a problem code under `jobWork.errors`, with the server's parameters. */
export function useJobWorkProblemText(): (issue: IssueLike) => string {
  const lt = useLooseT("purchasing");
  return useMemo(() => (i) => lt(`jobWork.errors.${i.code}`, readable({ ...(i.params ?? {}) })), [lt]);
}

/** Text for a failed job work call: the order's own copy for its 409/422 codes, one line for a stale version (412). */
export function useJobWorkError(): (err: unknown) => string {
  const lt = useLooseT("purchasing");
  const generic = useApiErrorText("purchasing");
  return useMemo(
    () => (err) => {
      if (isConflictError(err)) return lt("jobWork.actions.conflict");
      if (isApiError(err) && err.code) {
        const details = (err.problem.details ?? {}) as Record<string, unknown>;
        let key = err.code;
        // One code, three meanings: material still out, a status that can't move, or nothing issued yet.
        if (key === "transition_not_allowed") key = typeof details.open === "string" ? "transition_open" : typeof details.status === "string" ? "transition_not_allowed" : "transition_no_issues";
        if (lt.has(`jobWork.errors.${key}`)) {
          const status = typeof details.status === "string" && lt.has(`jobWork.statuses.${details.status}`) ? lt(`jobWork.statuses.${details.status}`).toLowerCase() : details.status;
          const to = typeof details.to === "string" && lt.has(`jobWork.statuses.${details.to}`) ? lt(`jobWork.statuses.${details.to}`).toLowerCase() : details.to;
          return lt(`jobWork.errors.${key}`, readable({ ...details, status, to }));
        }
      }
      return generic(err);
    },
    [lt, generic],
  );
}

/** 422 field errors keyed like the forms' fields, with the server's code turned into the order's copy. */
export function useJobWorkFieldErrors(): (err: unknown) => Record<string, string> {
  const lt = useLooseT("purchasing");
  return useMemo(
    () => (err) => {
      if (!isApiError(err)) return {};
      const out: Record<string, string> = {};
      const details = (err.problem.details ?? {}) as Record<string, unknown>;
      for (const [k, v] of Object.entries(err.fieldErrors)) out[k] = /^[a-z_0-9]+$/.test(v) && lt.has(`jobWork.errors.${v}`) ? lt(`jobWork.errors.${v}`, readable(details)) : v;
      return out;
    },
    [lt],
  );
}
