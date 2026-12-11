"use client";

// IMX-05 "Import from old documents": the batches list and "Start an import".
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { isApiError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { formatDate, formatNumber, formatRelative } from "@/lib/format";
import { usePermissions } from "@/lib/permissions";
import { FocusBar } from "@/components/shell/focus-shell";
import { ErrorPanel } from "@/components/patterns";
import { Button, EmptyState } from "@/components/ui";
import { IconUpload } from "@/components/ui/icons";
import { StatusLabel } from "@/components/settings/kit";
import { batchHref, useCreateOnboardingImport, useOnboardingImports, type OnboardingImport } from "@/lib/api/onboarding-import";
import { ImportNoAccess } from "./no-access";
import { useOiT } from "./reasons";

export function useBatchTitle() {
  const { tx } = useOiT();
  return (b: Pick<OnboardingImport, "name" | "created_at">) => b.name?.trim() || tx("list.untitled", { date: formatDate(b.created_at) });
}

export function BatchesScreen() {
  const { tx } = useOiT();
  const { permissions, ready } = usePermissions();
  const allowed = permissions.includes("master:write");
  return (
    <div data-screen="IMX-05" className="min-h-dvh">
      <FocusBar title={tx("title")} doneHref="/settings/data" />
      <main className="mx-auto flex w-full max-w-[1080px] flex-col gap-5 px-4 py-6 md:px-6">
        {!ready ? <div className="skeleton h-40 rounded-card" aria-busy="true" /> : allowed ? <Batches /> : <ImportNoAccess />}
      </main>
    </div>
  );
}

function Batches() {
  const { tx } = useOiT();
  const q = useOnboardingImports();
  const create = useCreateOnboardingImport();
  const router = useRouter();
  const errorText = useErrorText();
  const title = useBatchTitle();
  const [error, setError] = useState<string | null>(null);
  if (q.query.error && isApiError(q.query.error, "forbidden")) return <ImportNoAccess />;
  const start = async () => {
    setError(null);
    try {
      const made = await create.mutateAsync({ body: { name: null } });
      router.push(batchHref(made.id));
    } catch (err) {
      if (isApiError(err, "forbidden")) setError(tx("noAccess.body"));
      else setError(errorText(err));
    }
  };
  const startButton = (
    <Button variant="primary" size="sm" icon={<IconUpload size={13} />} loading={create.isPending} onClick={() => void start()}>
      {tx("list.start")}
    </Button>
  );
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="m-0 max-w-[60ch] text-[13.5px] leading-[21px] text-ink-3">{tx("list.intro")}</p>
        {startButton}
      </div>
      {error && (
        <p role="alert" className="m-0 text-[12.5px] text-block-ink">
          {error}
        </p>
      )}
      <section aria-labelledby="oi-batches" className="overflow-hidden rounded-card border border-hairline bg-panel shadow-raise">
        <h2 id="oi-batches" className="m-0 border-b border-line-soft px-4 py-3 text-[14px] font-semibold text-ink">
          {tx("list.heading")}
        </h2>
        {q.query.error ? (
          <ErrorPanel error={q.query.error} onRetry={() => q.query.refetch()} compact />
        ) : q.query.isPending ? (
          <div className="skeleton m-4 h-24 rounded-control" aria-busy="true" />
        ) : q.items.length === 0 ? (
          <EmptyState title={tx("list.emptyTitle")} drawing="doc" action={startButton}>
            {tx("list.emptyBody")}
          </EmptyState>
        ) : (
          <ul className="m-0 list-none divide-y divide-hairline p-0">
            {q.items.map((b) => (
              <li key={b.id}>
                <Link href={batchHref(b.id)} className="grid items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-subtle md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,0.8fr)_120px]">
                  <span className="min-w-0">
                    <span className="block truncate text-[13.5px] font-medium text-ink">{title(b)}</span>
                    <span className="block text-[12px] text-ink-4">{tx("list.created", { when: formatRelative(b.created_at) })}</span>
                  </span>
                  <span className="text-[12.5px] text-ink-3">{tx("list.filesRead", { read: b.files.read + b.files.needs_manual + b.files.failed, total: b.files.total })}</span>
                  <span className="text-[12.5px] text-ink-3">{tx("list.toReview", { count: formatNumber(b.proposals.proposed) })}</span>
                  <StatusLabel tone={b.status === "closed" ? "ok" : b.reading ? "info" : "neutral"} live={b.reading}>
                    {b.status === "closed" ? tx("status.closed") : b.reading ? tx("status.reading") : tx("status.open")}
                  </StatusLabel>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {q.hasMore && (
          <div className="border-t border-line-soft p-3 text-center">
            <Button size="sm" variant="ghost" loading={q.isLoadingMore} onClick={() => q.loadMore()}>
              {tx("list.more")}
            </Button>
          </div>
        )}
      </section>
    </>
  );
}
