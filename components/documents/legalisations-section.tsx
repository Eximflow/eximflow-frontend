"use client";

// DOC-15 Legalisation
// The shipment's legalisation jobs, mounted in the documents tab: each row shows the destination, how many steps are
// done, the needed-by countdown and the status; a row opens the drawer. "Start legalisation" opens it empty.
import { useState } from "react";
import { ErrorPanel } from "@/components/patterns";
import { Button, EmptyState, Pill } from "@/components/ui";
import { IconPlus } from "@/components/ui/icons";
import { usePermission } from "@/lib/permissions";
import { JOB_STATUS_TONE, useLegalisations } from "@/lib/api/legalisations";
import { Section } from "@/components/shipments/tabs/section";
import { LegalisationDrawer, NeededByLabel } from "./legalisation-drawer";
import { useDocT } from "./shared";

export function LegalisationsSection({ shipmentId, canWrite: shipmentWritable }: { shipmentId: string; canWrite: boolean }) {
  // Writes need the shipment to be editable and the documents:write permission.
  const canWrite = usePermission("documents:write") && shipmentWritable;
  const t = useDocT();
  const q = useLegalisations(shipmentId);
  const [drawer, setDrawer] = useState<{ jobId: string | null } | null>(null);
  const jobs = q.data ?? [];

  return (
    <>
      <Section
        title={t("legalisation.title")}
        count={q.data ? jobs.length : undefined}
        description={t("legalisation.description")}
        actions={
          canWrite ? (
            <Button size="sm" variant="secondary" icon={<IconPlus size={13} />} onClick={() => setDrawer({ jobId: null })}>
              {t("legalisation.start")}
            </Button>
          ) : null
        }
      >
        {q.error ? (
          <ErrorPanel error={q.error} onRetry={() => q.refetch()} compact />
        ) : q.isLoading ? (
          <div className="flex flex-col gap-2" aria-hidden="true">
            {[0, 1].map((i) => (
              <span key={i} className="skeleton h-14 rounded-card" />
            ))}
          </div>
        ) : jobs.length === 0 ? (
          <EmptyState compact drawing="doc" title={t("legalisation.empty")}>
            {t("legalisation.emptyBody")}
          </EmptyState>
        ) : (
          <ul className="m-0 flex list-none flex-col divide-y divide-hairline p-0">
            {jobs.map((j) => {
              const name = j.destination_country ? t("legalisation.jobTitle", { country: j.destination_country }) : t("legalisation.jobTitleNone");
              return (
                <li key={j.id}>
                  <button type="button" aria-label={t("legalisation.open", { name })} onClick={() => setDrawer({ jobId: j.id })} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-start hover:bg-subtle touch:min-h-11">
                    <span className="min-w-0 flex-1 basis-48">
                      <span className="block truncate text-[13.5px] font-medium text-ink">{name}</span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12px] text-ink-4">
                        <span>{t("legalisation.documentsCount", { count: j.documents.length })}</span>
                        <span>· {t("legalisation.stepsProgress", { done: j.steps.filter((s) => s.status === "done").length, total: j.steps.length })}</span>
                        <NeededByLabel job={j} />
                      </span>
                    </span>
                    <Pill tone={JOB_STATUS_TONE[j.status]}>{t(`legalisation.status.${j.status}`)}</Pill>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Section>
      <LegalisationDrawer
        open={drawer !== null}
        onClose={() => setDrawer(null)}
        shipmentId={shipmentId}
        jobId={drawer?.jobId ?? null}
        canWrite={canWrite}
        onCreated={(id) => setDrawer({ jobId: id })}
      />
    </>
  );
}
