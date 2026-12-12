"use client";

/**
 * The onboarding translator, on its own so the home getting-started panel does not pull in the whole wizard
 * (`./onboarding-screen` and its steps) just for it (#556). `./onboarding-screen` re-exports it.
 */
import { useT } from "@/lib/i18n";
import type { Tx } from "@/components/settings/kit";

export function useOnbT() {
  const t = useT("onboarding");
  return { t, tx: t as unknown as Tx };
}
