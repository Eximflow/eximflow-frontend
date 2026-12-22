"use client";

/** Query hooks for HS code suggestions (PRD-03b). Nothing here is optimistic: the saved code changes only when the server says so. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { hsReviewApi, hsReviewKey, type HsAnswer, type HsDecisionCreate, type HsOverview } from "./hs-review";
import { productKeys } from "./index";

/** `data` is null when the feature is off for the deployment. */
export function useHsOverview(productId: string, country: string, enabled = true) {
  return useQuery({
    queryKey: hsReviewKey(productId, country),
    queryFn: ({ signal }) => hsReviewApi().overview(productId, country, signal),
    enabled,
  });
}

export function useAskHs(productId: string, country: string) {
  const client = useQueryClient();
  const key = hsReviewKey(productId, country);
  return useMutation({
    mutationFn: (v: { on: string; answers: HsAnswer[] }) => hsReviewApi().run(productId, { country, ...v }),
    onSuccess: async (run) => {
      // An overview read that started earlier must not put the previous suggestion back.
      await client.cancelQueries({ queryKey: key, exact: true });
      client.setQueryData<HsOverview | null>(key, (old) => old && { ...old, latest_run: run });
    },
  });
}

export function useDecideHs(productId: string, country: string) {
  const client = useQueryClient();
  const key = hsReviewKey(productId, country);
  return useMutation({
    mutationFn: ({ version, ...body }: Omit<HsDecisionCreate, "country"> & { version: number | null }) => hsReviewApi().decide(productId, { country, ...body }, version),
    // On an error nothing refetches by itself: the person reloads, sees what changed, then decides again.
    onSuccess: async ({ decision, classification }) => {
      await client.cancelQueries({ queryKey: key, exact: true });
      client.setQueryData<HsOverview | null>(key, (old) => old && { ...old, classification: classification ?? old.classification, decisions: [decision, ...old.decisions] });
      void client.invalidateQueries({ queryKey: productKeys.all });
    },
  });
}
