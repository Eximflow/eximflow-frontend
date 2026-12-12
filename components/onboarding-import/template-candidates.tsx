"use client";

// IMX-05 below the tabs: "Your documents look like these templates" (FE #251). Each row is one kind of document the
// customer issues again and again, with a sample file; "Make a template from this" hands that file to template from a
// sample (FE #238), which uploads it, drafts the template and opens the designer.
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { opKey } from "@/lib/api/core/ops";
import { isApiError } from "@/lib/api/core/errors";
import { useAiFeature } from "@/lib/api/me/ai-features";
import { usePermissions } from "@/lib/permissions";
import { useErrorText } from "@/lib/i18n/errors";
import { AiMark } from "@/components/ai";
import { Button } from "@/components/ui";
import { IconFile } from "@/components/ui/icons";
import { FromSampleDialog } from "@/components/documents/from-sample-dialog";
import { useTypeNames } from "@/components/documents/shared";
import type { ComposeDocType } from "@/lib/api/documents";
import { candidateSampleFile, downloadOnboardingFile, toComposeType, useTemplateCandidates, type OnboardingImport, type TemplateCandidate } from "@/lib/api/onboarding-import";
import { useOiT } from "./reasons";

export function TemplateCandidates({ batch }: { batch: Pick<OnboardingImport, "id" | "reading"> & { ai: Pick<OnboardingImport["ai"], "enabled"> } }) {
  const { tx } = useOiT();
  const { permissions } = usePermissions();
  const canRead = permissions.includes("master:write");
  const canManage = permissions.includes("settings:manage");
  const gate = useAiFeature("form_drafts");
  const typeName = useTypeNames();
  const errorText = useErrorText();
  const candidates = useTemplateCandidates(batch.id, canRead && !batch.reading);
  const client = useQueryClient();
  // Files added after a read batch are read again: the list is fetched anew each time reading finishes.
  const was = useRef(batch.reading);
  useEffect(() => {
    if (was.current && !batch.reading) void client.invalidateQueries({ queryKey: opKey("list_template_candidates", { path: { onboarding_import_id: batch.id } }) });
    was.current = batch.reading;
  }, [batch.reading, batch.id, client]);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ id: string; text: string } | null>(null);
  const [opened, setOpened] = useState<{ type: ComposeDocType; file: File } | null>(null);

  // With AI reading off no file gets a document type, so there is never anything to suggest.
  if (!canRead || !batch.ai.enabled) return null;
  const rows = (candidates.data?.items ?? []).flatMap((c) => {
    const type = toComposeType(c.doc_type);
    return type ? [{ c, type }] : [];
  });
  // After reading, nothing to suggest (or AI reading was off for the batch): the section is not shown.
  if (!batch.reading && candidates.isSuccess && rows.length === 0) return null;

  const make = async (c: TemplateCandidate, type: ComposeDocType) => {
    setProblem(null);
    setBusy(c.sample_file_id);
    try {
      setOpened({ type, file: await candidateSampleFile(batch.id, c) });
    } catch (err) {
      setProblem({ id: c.sample_file_id, text: isApiError(err) && err.code === "file_not_stored" ? tx("templates.notKept") : errorText(err) });
    } finally {
      setBusy(null);
    }
  };
  const open = async (c: TemplateCandidate) => {
    setProblem(null);
    try {
      await downloadOnboardingFile({ id: c.sample_file_id, onboarding_import_id: batch.id, filename: c.filename });
    } catch (err) {
      setProblem({ id: c.sample_file_id, text: isApiError(err) && err.code === "file_not_stored" ? tx("file.notKept") : errorText(err) });
    }
  };

  return (
    <section aria-labelledby="oi-templates-title" data-testid="template-candidates" className="flex flex-col gap-3">
      <h2 id="oi-templates-title" className="m-0 flex items-center gap-2 text-[14px] font-semibold text-ink">
        <AiMark size={14} />
        {tx("templates.title")}
      </h2>
      {batch.reading ? (
        <p data-testid="template-candidates-reading" className="m-0 text-[13px] text-ink-3">
          {tx("templates.reading")}
        </p>
      ) : candidates.isPending ? (
        <div className="skeleton h-24 rounded-card" aria-busy="true" data-testid="template-candidates-loading" />
      ) : candidates.isError ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-[13px] text-ink-3">
          <span>{tx("templates.error")}</span>
          <Button size="sm" variant="secondary" className="max-md:min-h-11" loading={candidates.isFetching} onClick={() => void candidates.refetch()}>
            {tx("templates.retry")}
          </Button>
        </div>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3 p-0 md:gap-0 md:divide-y md:divide-hairline md:rounded-card md:border md:border-hairline md:bg-panel md:shadow-raise">
          {rows.map(({ c, type }) => (
            <li key={c.doc_type} data-testid="template-candidate" data-type={type} className="flex flex-col gap-3 px-4 py-3 max-md:rounded-card max-md:border max-md:border-hairline max-md:bg-panel max-md:shadow-raise md:grid md:grid-cols-[minmax(0,1.3fr)_minmax(0,1.2fr)_auto] md:items-center md:gap-x-4">
              <span className="min-w-0">
                <span className="block text-[13.5px] font-medium text-ink">{typeName(type)}</span>
                <span className="block text-[12px] text-ink-3">{tx("templates.files", { count: c.files })}</span>
              </span>
              <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <IconFile size={14} className="shrink-0 text-ink-4" />
                <span className="min-w-0 truncate text-[12.5px] text-ink-2">{c.filename}</span>
                <Button size="sm" variant="ghost" className="max-md:min-h-11" aria-label={tx("file.openNamed", { name: c.filename })} onClick={() => void open(c)}>
                  {tx("file.open")}
                </Button>
              </span>
              <span className="flex flex-col gap-1 md:items-end">
                {!canManage ? (
                  <span data-testid="template-candidate-no-permission" className="text-[12.5px] leading-[18px] text-ink-3 md:max-w-[260px] md:text-end">
                    {tx("templates.askAdmin")}
                  </span>
                ) : gate.loading ? null : !gate.enabled ? (
                  <span data-testid="template-candidate-manual" className="text-[12.5px] leading-[18px] text-ink-3 md:max-w-[260px] md:text-end">
                    {gate.manual ?? tx("templates.manual")}
                  </span>
                ) : (
                  <Button size="sm" variant="secondary" className="max-md:min-h-11 max-md:w-full" loading={busy === c.sample_file_id} aria-label={tx("templates.makeNamed", { type: typeName(type), name: c.filename })} onClick={() => void make(c, type)}>
                    {tx("templates.make")}
                  </Button>
                )}
                {problem?.id === c.sample_file_id && (
                  <span role="alert" className="text-[12.5px] leading-[18px] text-block-ink md:max-w-[260px] md:text-end">
                    {problem.text}
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {opened && <FromSampleDialog type={opened.type} file={opened.file} onClose={() => setOpened(null)} />}
    </section>
  );
}
