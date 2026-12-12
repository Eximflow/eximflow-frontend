"use client";

/**
 * useRun lives on its own so light screens (the home getting-started panel) can use it without pulling in
 * `./kit`, which registers every setup domain's mock operations (#556). `./kit` re-exports it.
 */
import { useCallback } from "react";
import { useErrorText } from "@/lib/i18n/errors";
import { useToast } from "@/components/ui/toast";

/** Run a write with the standard toasts: success text, or the error in plain words. Rejects again for forms. */
export function useRun() {
  const toast = useToast();
  const errorText = useErrorText();
  return useCallback(
    async <R,>(fn: () => Promise<R>, opts: { success?: string; rethrow?: boolean } = {}): Promise<R | undefined> => {
      try {
        const r = await fn();
        if (opts.success) toast(opts.success, { tone: "ok" });
        return r;
      } catch (err) {
        if (opts.rethrow) throw err;
        toast(errorText(err), { tone: "block" });
        return undefined;
      }
    },
    [toast, errorText],
  );
}
