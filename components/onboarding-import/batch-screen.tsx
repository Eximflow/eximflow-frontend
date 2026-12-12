"use client";

// IMX-05, one batch: Files and Review tabs, and a slot below them for the suggested-templates ticket.
import { useState } from "react";
import { isApiError } from "@/lib/api/core/errors";
import { usePermissions } from "@/lib/permissions";
import { FocusBar } from "@/components/shell/focus-shell";
import Link from "next/link";
import { ErrorPanel } from "@/components/patterns";
import { Segmented } from "@/components/ui";
import { BATCHES_HREF, useOnboardingImport } from "@/lib/api/onboarding-import";
import { useBatchTitle } from "./batches-screen";
import { FilesPanel } from "./files-panel";
import { ImportNoAccess } from "./no-access";
import { useOiT } from "./reasons";
import { ReviewPanel } from "./review-panel";
import { TemplateCandidates } from "./template-candidates";

export function BatchScreen({ id }: { id: string }) {
  const { tx } = useOiT();
  const { permissions, ready } = usePermissions();
  const allowed = permissions.includes("master:write");
  const batch = useOnboardingImport(ready && allowed ? id : null);
  const title = useBatchTitle();
  const [tab, setTab] = useState<"files" | "review">("files");
  const forbidden = ready && (!allowed || isApiError(batch.error, "forbidden"));
  return (
    <div data-screen="IMX-05" className="min-h-dvh">
      <FocusBar title={batch.data ? title(batch.data) : tx("title")} doneHref={BATCHES_HREF} doneLabel={tx("batch.done")} />
      <main className="mx-auto flex w-full max-w-[1080px] flex-col gap-5 px-4 py-6 md:px-6">
        {!ready ? (
          <div className="skeleton h-40 rounded-card" aria-busy="true" />
        ) : forbidden ? (
          <ImportNoAccess />
        ) : isApiError(batch.error) && batch.error.code === "onboarding_import_not_found" ? (
          <div role="status" data-testid="onboarding-import-not-found" className="flex flex-col items-center gap-2 px-6 py-16 text-center">
            <div className="text-[15px] font-semibold text-ink">{tx("batch.notFoundTitle")}</div>
            <p className="m-0 max-w-sm text-[13px] text-ink-3">{tx("batch.notFoundBody")}</p>
            <Link href={BATCHES_HREF} className="hit-y text-[13px] font-medium text-action hover:underline">
              {tx("batch.done")}
            </Link>
          </div>
        ) : batch.error ? (
          <ErrorPanel error={batch.error} onRetry={() => batch.refetch()} />
        ) : !batch.data ? (
          <div className="skeleton h-40 rounded-card" aria-busy="true" />
        ) : (
          <>
            <Segmented
              label={tx("tabs.label")}
              value={tab}
              onChange={setTab}
              className="self-start"
              items={[
                { key: "files", label: tx("tabs.files"), count: batch.data.files.total },
                { key: "review", label: tx("tabs.review"), count: batch.data.proposals.proposed },
              ]}
            />
            {/* Both panels stay mounted (the hidden one is not shown), so reading keeps being followed on the Review tab. */}
            <div role="tabpanel" aria-label={tx("tabs.files")} hidden={tab !== "files"}>
              <FilesPanel id={id} />
            </div>
            <div role="tabpanel" aria-label={tx("tabs.review")} hidden={tab !== "review"}>
              <ReviewPanel batch={batch.data} />
            </div>
            {/* --- slot: suggested templates (sibling ticket #251) renders here --- */}
            <div data-slot="onboarding-import-templates">
              <TemplateCandidates batch={batch.data} />
            </div>
            {/* --- end slot --- */}
          </>
        )}
      </main>
    </div>
  );
}
