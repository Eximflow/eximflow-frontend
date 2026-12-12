"use client";

// Words for the file statuses and reasons of the onboarding import (IMX-05). Every reason the backend can give has a
// catalogue key; a code we don't know falls back to the backend's own sentence, then to a generic one.
import { useCallback } from "react";
import { useT } from "@/lib/i18n";
import type { OnboardingFile } from "@/lib/api/onboarding-import";

export type OiTx = (key: string, values?: Record<string, string | number | Date | null | undefined>) => string;

/** The onboarding translator, plus `tx` for keys built at run time and `has` to test them. */
export function useOiT() {
  const t = useT("onboarding");
  const has = useCallback(
    (key: string): boolean => {
      try {
        return typeof (t as unknown as { has?: (k: string) => boolean }).has === "function" ? (t as unknown as { has: (k: string) => boolean }).has(`onboardingImport.${key}`) : true;
      } catch {
        return false;
      }
    },
    [t],
  );
  const tx = useCallback<OiTx>((key, values) => (t as unknown as OiTx)(`onboardingImport.${key}`, values), [t]);
  return { tx, has };
}

/** The sentence under a file: why it wasn't read. Null when there is nothing to explain. */
export function useReasonText() {
  const { tx, has } = useOiT();
  return useCallback(
    (file: Pick<OnboardingFile, "reason" | "message" | "status">): string | null => {
      if (file.reason) {
        if (has(`reason.${file.reason}`)) return tx(`reason.${file.reason}`);
        return file.message || tx("reason.unknown");
      }
      return file.status === "failed" || file.status === "needs_manual" ? file.message || tx("reason.unknown") : null;
    },
    [tx, has],
  );
}

export function statusTone(status: OnboardingFile["status"]): "ok" | "warn" | "block" | "neutral" | "info" {
  return status === "read" ? "ok" : status === "needs_manual" ? "warn" : status === "failed" ? "block" : status === "reading" ? "info" : "neutral";
}
