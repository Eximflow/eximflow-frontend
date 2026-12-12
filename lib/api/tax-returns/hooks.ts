"use client";

/** TanStack Query hooks for the GSTR-1 check (INC-04). */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { opKey } from "@/lib/api/core/ops";
import { GSTR1_KIND } from "./api";
import { taxReturnsApi } from "./mock";

export const taxReturnKeys = {
  all: ["tax-returns"] as const,
  check: (period: string) => opKey("get_tax_return_check", { query: { kind_code: GSTR1_KIND, period } }),
  uploads: (period: string, includeSuperseded: boolean) => opKey("list_tax_return_uploads", { query: { kind_code: GSTR1_KIND, period, include_superseded: includeSuperseded } }),
};

/** The match of the month, read live. `enabled` stays off without `finance:read` so no request is made. */
export function useTaxReturnCheck(period: string, opts: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: taxReturnKeys.check(period), queryFn: () => taxReturnsApi.check({ kind_code: GSTR1_KIND, period }), enabled: opts.enabled ?? true });
}

/** The month's uploads; with `includeSuperseded` the earlier versions too. */
export function useTaxReturnUploads(period: string, includeSuperseded = false, opts: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: taxReturnKeys.uploads(period, includeSuperseded),
    queryFn: () => taxReturnsApi.uploads({ kind_code: GSTR1_KIND, period, include_superseded: includeSuperseded, limit: 100 }),
    enabled: opts.enabled ?? true,
  });
}

/** Upload a GSTR-1; the match, the uploads of every month and the incentive claims are read again after it. */
export function useUploadTaxReturn() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (file: Blob & { name?: string }) => taxReturnsApi.upload(file, GSTR1_KIND),
    // #366: a new return re-evaluates the claims on the server (tax_return_mismatch / tax_return_missing), so read them again too.
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: taxReturnKeys.all }), qc.invalidateQueries({ queryKey: ["incentives"] })]),
  });
}
