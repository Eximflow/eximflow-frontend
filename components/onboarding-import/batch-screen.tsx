"use client";

// IMX-05, one batch: Files and Review tabs, and a slot below them for the suggested-templates ticket.
import { useState } from "react";
import { isApiError } from "@/lib/api/core/errors";
import { usePermissions } from "@/lib/permissions";
import { FocusBar } from "@/components/shell/focus-shell";
import { ErrorPanel } from "@/components/patterns";
import { Segmented } from "@/components/ui";
import { BATCHES_HREF, useOnboardingImport } from "@/lib/api/onboarding-import";
import { useBatchTitle } from "./batches-screen";
import { FilesPanel } from "./files-panel";
import { ImportNoAccess } from "./no-access";
import { useOiT } from "./reasons";
import { ReviewPanel } from "./review-panel";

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
            {tab === "files" ? <FilesPanel id={id} /> : <ReviewPanel batch={batch.data} />}
            {/* --- slot: suggested templates (sibling ticket #251) renders here --- */}
            <div data-slot="onboarding-import-templates" />
            {/* --- end slot --- */}
          </>
        )}
      </main>
    </div>
  );
}
