"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSetupMutation } from "@/lib/api/setup/query";
import type { BackendStep, Onboarding } from "./api";
import { onboardingApi } from "./index";

export const onboardingKeys = { state: ["onboarding"] as const };

/** Wizard progress + checklist. Steps read "done" from the real data, so refetch after any step's write. */
export function useOnboarding(options: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: onboardingKeys.state, queryFn: () => onboardingApi().get(), enabled: options.enabled });
}

function useCache() {
  const client = useQueryClient();
  return (data: Onboarding) => client.setQueryData(onboardingKeys.state, data);
}

/** Mark backend steps completed, in order (each only when its data is ready; the backend says 409 otherwise). */
export function useCompleteSteps() {
  const put = useCache();
  return useSetupMutation({
    mutationFn: async (steps: readonly BackendStep[]) => {
      let last: Onboarding | undefined;
      for (const step of steps) last = await onboardingApi().complete(step);
      return last;
    },
    onSuccess: (result) => result && put(result),
    invalidate: () => [onboardingKeys.state],
  });
}

export function useSkipStep() {
  const put = useCache();
  return useSetupMutation({
    mutationFn: (step: BackendStep) => onboardingApi().skip(step),
    onSuccess: put,
    invalidate: () => [onboardingKeys.state],
  });
}

/** Hide (true) or bring back (false) the getting-started checklist on Home, for the signed-in person. */
export function useSetChecklistDismissed() {
  const put = useCache();
  return useSetupMutation({
    mutationFn: (dismissed: boolean) => (dismissed ? onboardingApi().dismiss() : onboardingApi().restore()),
    onSuccess: put,
    invalidate: () => [onboardingKeys.state],
  });
}
