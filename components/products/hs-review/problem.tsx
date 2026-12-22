"use client";

import { useState } from "react";
import { Button } from "@/components/ui";
import { isApiError } from "@/lib/api/core/errors";
import { useT } from "@/lib/i18n";
import { useApiErrorText } from "../shared";

/** Deciding again makes no sense until the person reloads or asks again. */
export function blocksDecision(error: Error | null): boolean {
  return isApiError(error, "precondition_failed") || isApiError(error, "precondition_required") || isApiError(error, "conflict");
}

/** Why a request failed, with the one step that gets the person further: reload, ask again, or read the server's message. */
export function HsProblem({ error, onReload, onAskAgain }: { error: Error; onReload: () => Promise<unknown>; onAskAgain?: () => void }) {
  const t = useT("products");
  const errorText = useApiErrorText("products");
  const [reloading, setReloading] = useState(false);
  const stale = isApiError(error) && error.code === "hs_run_stale";
  const changed = isApiError(error, "precondition_failed") || isApiError(error, "precondition_required");
  const reloadable = blocksDecision(error) && !stale;
  const issue = isApiError(error, "validation") && !error.problem.details ? Object.values(error.fieldErrors)[0] : undefined;
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-block-line bg-block-tint px-3 py-2 text-[13px] text-block-ink">
      <p className="m-0 min-w-0 [overflow-wrap:anywhere]">{changed ? t("hsReview.changed") : stale ? t("hsReview.stale") : (issue ?? errorText(error))}</p>
      {reloadable && (
        <Button
          size="sm"
          className="max-md:min-h-11"
          loading={reloading}
          onClick={() => {
            setReloading(true);
            void onReload().finally(() => setReloading(false));
          }}
        >
          {t("classification.conflictReload")}
        </Button>
      )}
      {stale && onAskAgain && (
        <Button size="sm" className="max-md:min-h-11" onClick={onAskAgain}>
          {t("hsReview.askAgain")}
        </Button>
      )}
    </div>
  );
}
