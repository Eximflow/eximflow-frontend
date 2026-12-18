"use client";

// One proposed record opened: every field of its kind with value, confidence and issues, the quotes it came from,
// and edit / accept / link / reject. Decided proposals and finished imports are read-only.
import Link from "next/link";
import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { isApiError } from "@/lib/api/core/errors";
import { usePermissions, canRevealBank } from "@/lib/permissions";
import { useErrorText } from "@/lib/i18n/errors";
import { Button, Callout, Drawer, StatusLabel, TextInput, useToast } from "@/components/ui";
import { Confidence } from "@/components/ai";
import { cn } from "@/lib/cn";
import {
  changedValues,
  downloadOnboardingFile,
  isMaskedField,
  LOW_FIELD_CONFIDENCE,
  PROPOSAL_FIELDS,
  proposalName,
  recordHref,
  useEditProposal,
  type OnboardingProposal,
} from "@/lib/api/onboarding-import";
import { useOiT } from "../reasons";
import { isSuggestion, ProposalActions, reconcileAfterError, SourceNote, useFieldLabel, useIssueText, useProposalErrorText } from "./fields";

const draftOf = (p: OnboardingProposal): Record<string, string> => Object.fromEntries(PROPOSAL_FIELDS[p.kind].map((f) => [f, p.values[f] ?? ""]));

export function ProposalSheet({ proposal, closed, refreshing = false, onClose }: { proposal: OnboardingProposal; closed: boolean; refreshing?: boolean; onClose: () => void }) {
  const { tx } = useOiT();
  const toast = useToast();
  const label = useFieldLabel();
  const issueText = useIssueText();
  const errorText = useProposalErrorText();
  const fileError = useErrorText();
  const { permissions } = usePermissions();
  const canReveal = canRevealBank(permissions);
  const editor = useEditProposal();
  const client = useQueryClient();
  const [draft, setDraft] = useState(() => draftOf(proposal));
  const [error, setError] = useState<string | null>(null);
  const [fileProblem, setFileProblem] = useState<string | null>(null);
  const decided = proposal.status !== "proposed";
  const readOnly = decided || closed || refreshing;
  // Start again from the server's values when the proposal changes under the sheet (saved, re-validated, reloaded).
  const stamp = `${proposal.id}:${proposal.version}`;
  const [seen, setSeen] = useState(stamp);
  if (seen !== stamp) {
    setSeen(stamp);
    setDraft(draftOf(proposal));
  }
  const masked = useMemo(() => new Set(PROPOSAL_FIELDS[proposal.kind].filter((f) => isMaskedField(proposal, f, canReveal))), [proposal, canReveal]);
  const changes = changedValues(proposal, draft, masked);
  const dirty = Object.keys(changes).length > 0;
  const name = proposalName(proposal) || tx("review.untitled");
  const href = recordHref(proposal.created_record);
  const issues = (field: string, list: OnboardingProposal["errors"]) => list.filter((i) => i.field === field);
  const fieldless = proposal.errors.filter((e) => !e.field || !PROPOSAL_FIELDS[proposal.kind].includes(e.field));

  const save = async () => {
    setError(null);
    try {
      await editor.edit(proposal, changes);
      toast(tx("review.action.saved"), { tone: "ok" });
    } catch (err) {
      setError(errorText(err));
      reconcileAfterError(client, proposal.onboarding_import_id, err);
    }
  };
  const openFile = async (e: OnboardingProposal["evidence"][number]) => {
    setFileProblem(null);
    if (!e.file_id) return;
    try {
      await downloadOnboardingFile({ id: e.file_id, onboarding_import_id: proposal.onboarding_import_id, filename: e.filename ?? "file" });
    } catch (err) {
      setFileProblem(isApiError(err) && err.code === "file_not_stored" ? tx("file.notKept") : fileError(err));
    }
  };

  return (
    <Drawer
      open
      onClose={onClose}
      title={name}
      description={tx(`review.kind.${proposal.kind}`)}
      size="md"
      footer={
        readOnly ? undefined : (
          <div className="flex w-full flex-wrap items-start justify-between gap-3">
            <ProposalActions proposal={proposal} onError={setError} blocked={dirty ? tx("review.saveFirst") : null} size="md" />
            <Button variant="secondary" className="max-md:min-h-11" disabled={!dirty} loading={editor.isPending} onClick={() => void save()}>
              {tx("review.action.save")}
            </Button>
          </div>
        )
      }
    >
      <div className="flex flex-col gap-5 px-5 py-4" data-testid="proposal-sheet">
        <div className="flex flex-wrap items-center gap-3">
          <SourceNote proposal={proposal} />
          {decided && (
            <StatusLabel tone={proposal.status === "rejected" ? "neutral" : "ok"}>{tx(`review.status.${proposal.status}`)}</StatusLabel>
          )}
          {decided && href && (
            <Link href={href} className="hit-y text-[13px] font-medium text-action hover:underline">
              {tx("review.openRecord")}
            </Link>
          )}
        </div>
        {closed && <Callout tone="info">{tx("review.errors.onboarding_import_closed")}</Callout>}
        {error && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {error}
          </p>
        )}
        {proposal.duplicate_of && !decided && (
          <Callout tone="info" title={proposal.duplicate_of.label ? tx("review.alreadyHave", { label: proposal.duplicate_of.label }) : tx("review.alreadyHaveShort")}>
            {proposal.duplicate_reason}
            {recordHref(proposal.duplicate_of) && (
              <Link href={recordHref(proposal.duplicate_of)!} className="ms-2 font-medium text-action hover:underline">
                {tx("review.openRecord")}
              </Link>
            )}
          </Callout>
        )}
        {fieldless.length > 0 && (
          <Callout tone="block" title={tx("review.sheet.fixes")}>
            <ul className="m-0 list-disc ps-4">
              {fieldless.map((e, i) => (
                <li key={i}>{issueText(e)}</li>
              ))}
            </ul>
          </Callout>
        )}
        <section aria-label={tx("review.sheet.details")} className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          {PROPOSAL_FIELDS[proposal.kind].map((field) => {
            const errs = issues(field, proposal.errors);
            const warns = issues(field, proposal.warnings);
            const conf = proposal.field_confidence[field];
            const edited = proposal.edited_fields.includes(field);
            // The reading was unsure of the old value: once the person has typed their own, there is nothing to check.
            const low = !edited && conf != null && conf < LOW_FIELD_CONFIDENCE && !!(proposal.values[field] ?? "");
            const isMasked = masked.has(field);
            const hint = [
              edited ? <span key="e" className="font-medium text-ink-3">{tx("review.edited")}</span> : null,
              conf != null && !edited && proposal.source === "ai" ? <Confidence key="c" value={conf} threshold={LOW_FIELD_CONFIDENCE} /> : null,
              isMasked ? <span key="m">{tx("review.sheet.masked")}</span> : null,
              ...warns.map((w, i) => (
                <span key={`w${i}`} className={cn(isSuggestion(w) ? "text-ink-3" : "text-warn-ink")}>
                  {issueText(w)}
                </span>
              )),
            ].filter(Boolean);
            return (
              <TextInput
                key={field}
                label={label(field)}
                value={draft[field] ?? ""}
                onChange={(v) => setDraft((d) => ({ ...d, [field]: v }))}
                readOnly={readOnly || isMasked}
                data-field={field}
                data-low-confidence={low ? "true" : undefined}
                boxClassName={low ? "ring-1 ring-warn" : undefined}
                error={errs.length ? errs.map(issueText).join(" ") : undefined}
                hint={hint.length ? <span className="flex flex-wrap items-center gap-x-2">{hint}</span> : undefined}
                mono={isMasked}
                className={cn(field === "legal_name" || field === "name" || field === "description" || field === "notes" ? "md:col-span-2" : undefined)}
              />
            );
          })}
        </section>
        <section aria-label={tx("review.sheet.evidence")} className="flex flex-col gap-2">
          <h3 className="m-0 text-[13px] font-semibold text-ink">{tx("review.sheet.evidence")}</h3>
          {proposal.evidence.length === 0 ? (
            <p className="m-0 text-[13px] text-ink-3">{tx("review.sheet.noEvidence")}</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {proposal.evidence.map((e, i) => (
                <li key={i} data-testid="proposal-evidence" className="flex flex-col gap-1 rounded-control border border-hairline bg-subtle px-3 py-2 text-[13px]">
                  <span className="text-[12px] text-ink-3">{e.page != null && e.filename ? tx("review.sheet.evidencePage", { file: e.filename, page: e.page }) : (e.filename ?? "")}</span>
                  <q className="text-ink">{e.quote}</q>
                  {e.file_id && (
                    <Button size="sm" variant="ghost" className="self-start max-md:min-h-11" onClick={() => void openFile(e)}>
                      {tx("review.sheet.openFile")}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {fileProblem && (
            <p role="alert" className="m-0 text-[12.5px] text-block-ink">
              {fileProblem}
            </p>
          )}
        </section>
      </div>
    </Drawer>
  );
}
