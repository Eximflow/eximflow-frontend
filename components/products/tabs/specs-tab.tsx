"use client";

// PRD-03e Specifications: versioned per grade; a draft is edited (PRD-06), an active revision is read-only
import { useState } from "react";
import { formatAbsolute } from "@/components/patterns";
import { Button, Checkbox, ConfirmDialog, DateInput, Dialog, IconEdit, IconPlus, IconTrash, Pill, Skeleton, TextInput, useToast } from "@/components/ui";
import { useT } from "@/lib/i18n";
import { groupByGrade, isDraftSpec, type ProductDetail, type SpecParameter, type SpecRevision, type SpecStatus } from "@/lib/api/products";
import { useCreateSpec, useDeleteSpec, useSpecRevisions, useUpdateSpec } from "@/lib/api/products/hooks";
import { NoAccess } from "@/components/patterns";
import { isApiError } from "@/lib/api/core/errors";
import { Section, useApiErrorText, useApiFieldErrors, usePermSet, useToday } from "../shared";
import { limitText } from "./spec-checks";
import { SpecEditor } from "./spec-editor";

export { checkSpecDraft, limitText } from "./spec-checks";

const STATUS_TONE: Record<SpecStatus, "ok" | "warn" | "neutral"> = { active: "ok", draft: "warn", superseded: "neutral" };

function ParameterLimit({ p }: { p: SpecParameter }) {
  const t = useT("products");
  const text = p.kind === "text" ? p.accepted_values.join(", ") : limitText({ min_value: p.min_value, max_value: p.max_value, text_limit: null, unit: p.unit }, t);
  return <span className={p.kind === "text" ? "" : "mono tabular"}>{text || "—"}</span>;
}

export function SpecsTab({ product: p, readOnly }: { product: ProductDetail; readOnly: boolean }) {
  const t = useT("products");
  const { perms } = usePermSet();
  const canSeeArchived = perms.has("records:archived");
  const [showArchived, setShowArchived] = useState(false);
  const specs = useSpecRevisions(p.id, canSeeArchived && showArchived);
  const [creatingFrom, setCreatingFrom] = useState<string | null>(null);
  const create = useCreateSpec(p.id);
  const toast = useToast();
  const errorText = useApiErrorText("products");
  const [editing, setEditing] = useState<SpecRevision | null>(null);
  const [adding, setAdding] = useState(false);
  const [activating, setActivating] = useState<SpecRevision | null>(null);
  const [archiving, setArchiving] = useState<SpecRevision | null>(null);
  const rows = specs.data ?? [];
  const groups = groupByGrade(rows);

  const newRevision = async (from: SpecRevision) => {
    setCreatingFrom(from.id);
    try {
      const draft = await create.mutateAsync({ based_on_spec_id: from.id, grade: from.grade });
      toast(t("specs.revisionCreated", { n: draft.revision }), { tone: "ok" });
      setEditing(draft);
    } catch (err) {
      toast(errorText(err), { tone: "block" });
    } finally {
      setCreatingFrom(null);
    }
  };

  return (
    <Section
      id="prd-specs"
      title={t("specs.title")}
      description={t("specs.subtitleVersioned")}
      actions={
        <span className="flex flex-wrap items-center gap-3">
          {canSeeArchived && <Checkbox checked={showArchived} onChange={setShowArchived} label={t("specs.showArchived")} />}
          {!readOnly && (
            <Button size="sm" variant="secondary" icon={<IconPlus size={14} />} onClick={() => setAdding(true)}>
              {t("specs.newSpec")}
            </Button>
          )}
        </span>
      }
    >
      {specs.isLoading ? (
        <div className="flex flex-col gap-2 p-4">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-10" />
          ))}
        </div>
      ) : specs.isError && (isApiError(specs.error, "forbidden") || isApiError(specs.error, "costs_hidden")) ? (
        <NoAccess compact permission="master:read" />
      ) : specs.isError ? (
        <div role="alert" className="flex flex-col items-start gap-2 px-5 py-8">
          <p className="m-0 text-[13.5px] text-block-ink">{errorText(specs.error)}</p>
          <Button size="sm" variant="secondary" onClick={() => void specs.refetch()}>
            {t("specs.retry")}
          </Button>
        </div>
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-start gap-2 px-5 py-8">
          <p className="m-0 text-[14px] font-medium text-ink">{t("specs.emptyTitle")}</p>
          <p className="m-0 max-w-prose text-[13px] text-ink-4">{t("specs.emptyBodyVersioned")}</p>
        </div>
      ) : (
        <div className="flex flex-col divide-y divide-line-soft">
          {groups.map((g) => (
            <div key={g.grade} className="flex flex-col" role="group" aria-label={t("specs.gradeGroup", { grade: g.grade })}>
              <h3 className="m-0 px-4 pb-1 pt-3 text-[12px] font-semibold uppercase tracking-wide text-ink-4 md:px-5">{g.grade}</h3>
              <ul className="m-0 list-none p-0">
                {g.revisions.map((r) => {
                  const based = r.based_on_id ? rows.find((x) => x.id === r.based_on_id) : null;
                  return (
                    <li key={r.id} className="flex flex-col gap-2 px-4 py-3 md:px-5" data-testid={`spec-${r.id}`}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="flex min-w-0 flex-wrap items-center gap-2">
                          <span className="text-[13.5px] font-medium text-ink">{t("specs.rev", { n: r.revision })}</span>
                          <Pill tone={STATUS_TONE[r.status]}>{r.status_label}</Pill>
                          {r.archived_at && <Pill tone="neutral">{t("specs.archivedTag")}</Pill>}
                          {r.title && <span className="truncate text-[13px] text-ink-2">{r.title}</span>}
                        </span>
                        {!readOnly && !r.archived_at && (
                          <span className="flex flex-wrap items-center gap-1">
                            {isDraftSpec(r) ? (
                              <>
                                <Button size="sm" variant="ghost" icon={<IconEdit size={14} />} onClick={() => setEditing(r)}>
                                  {t("specs.editParameters")}
                                </Button>
                                <Button size="sm" variant="secondary" onClick={() => setActivating(r)}>
                                  {t("specs.activate")}
                                </Button>
                              </>
                            ) : r.status === "active" ? (
                              <Button size="sm" variant="secondary" loading={creatingFrom === r.id} disabled={creatingFrom !== null} onClick={() => void newRevision(r)}>
                                {t("specs.newRevision")}
                              </Button>
                            ) : null}
                            <button type="button" aria-label={t("specs.archiveOne", { n: r.revision, grade: r.grade })} onClick={() => setArchiving(r)} className="flex size-8 items-center justify-center rounded-control text-ink-4 hover:bg-subtle hover:text-block-ink max-md:size-11">
                              <IconTrash size={14} />
                            </button>
                          </span>
                        )}
                      </div>
                      <p className="m-0 flex flex-wrap gap-x-3 text-[12.5px] text-ink-3">
                        <span>
                          {r.effective_from
                            ? r.effective_to
                              ? t("specs.effFromTo", { from: formatAbsolute(r.effective_from, false), to: formatAbsolute(r.effective_to, false) })
                              : t("specs.effFrom", { from: formatAbsolute(r.effective_from, false) })
                            : t("specs.effNone")}
                        </span>
                        {based && <span>{t("specs.basedOn", { n: based.revision })}</span>}
                        {r.notes && <span className="truncate">{r.notes}</span>}
                      </p>
                      {r.status !== "draft" && <p className="m-0 text-[12px] text-ink-4">{r.status === "active" ? t("specs.frozenActive") : t("specs.frozenSuperseded")}</p>}
                      <details className="group">
                        <summary className="cursor-pointer text-[12.5px] text-action">{t("specs.parameterCount", { count: r.parameters.length })}</summary>
                        {r.parameters.length === 0 ? (
                          <p className="m-0 pt-2 text-[12.5px] text-ink-4">{t("specs.noParameters")}</p>
                        ) : (
                          <ol className="m-0 mt-2 list-none divide-y divide-line-soft p-0">
                            {[...r.parameters]
                              .sort((a, b) => a.position - b.position)
                              .map((q) => (
                                <li key={q.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 py-1.5 text-[13px] md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]">
                                  <span className="truncate font-medium text-ink">{q.name}</span>
                                  <span className="text-ink-2">
                                    <ParameterLimit p={q} />
                                  </span>
                                  <span className="truncate text-ink-3 max-md:hidden">{q.method ?? "—"}</span>
                                </li>
                              ))}
                          </ol>
                        )}
                      </details>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
      {adding && (
        <NewSpecDialog
          productId={p.id}
          grade={p.grade ?? null}
          onClose={() => setAdding(false)}
          onCreated={(s) => {
            setAdding(false);
            setEditing(s);
          }}
        />
      )}
      {editing && <SpecEditor key={editing.id} productId={p.id} spec={editing} onClose={() => setEditing(null)} />}
      {activating && <ActivateDialog productId={p.id} spec={activating} onClose={() => setActivating(null)} />}
      <ArchiveSpecDialog productId={p.id} spec={archiving} onClose={() => setArchiving(null)} />
    </Section>
  );
}

function NewSpecDialog({ productId, grade, onClose, onCreated }: { productId: string; grade: string | null; onClose: () => void; onCreated: (s: SpecRevision) => void }) {
  const t = useT("products");
  const create = useCreateSpec(productId);
  const errorText = useApiErrorText("products");
  const fieldErrorsOf = useApiFieldErrors("products");
  const [f, setF] = useState({ grade: grade ?? "", title: "" });
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const submit = async () => {
    setFormError(null);
    try {
      onCreated(await create.mutateAsync({ grade: f.grade.trim() || null, title: f.title.trim() || null }));
    } catch (err) {
      const fields = fieldErrorsOf(err);
      setErrs(fields);
      if (!Object.keys(fields).length) setFormError(errorText(err));
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("specs.newSpecTitle")}
      description={t("specs.newSpecHint")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("form.cancel")}
          </Button>
          <Button variant="primary" loading={create.isPending} onClick={() => void submit()}>
            {t("specs.createDraft")}
          </Button>
        </>
      }
    >
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        className="grid gap-4 px-5 py-4"
      >
        {formError && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {formError}
          </p>
        )}
        <TextInput label={t("specs.grade")} value={f.grade} onChange={(v) => setF((x) => ({ ...x, grade: v }))} placeholder={t("specs.gradePlaceholder")} error={errs.grade} optional autoFocus />
        <TextInput label={t("specs.titleField")} value={f.title} onChange={(v) => setF((x) => ({ ...x, title: v }))} error={errs.title} optional />
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Dialog>
  );
}

function ActivateDialog({ productId, spec, onClose }: { productId: string; spec: SpecRevision; onClose: () => void }) {
  const t = useT("products");
  const update = useUpdateSpec(productId);
  const toast = useToast();
  const today = useToday();
  const errorText = useApiErrorText("products");
  const [from, setFrom] = useState(spec.effective_from ?? today);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("specs.activateTitle", { n: spec.revision, grade: spec.grade })}
      description={t("specs.activateBody")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("form.cancel")}
          </Button>
          <Button
            variant="primary"
            loading={update.isPending}
            onClick={async () => {
              setError(null);
              if (!from) return setError(t("errors.effective_from_required"));
              try {
                await update.mutateAsync({ specId: spec.id, version: spec.version, body: { effective_from: from, status: "active" } });
                toast(t("specs.activated", { n: spec.revision }), { tone: "ok" });
                onClose();
              } catch (err) {
                setError(errorText(err));
              }
            }}
          >
            {t("specs.activateConfirm")}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 px-5 py-4">
        {error && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {error}
          </p>
        )}
        <DateInput label={t("specs.effectiveFrom")} value={from} onChange={(v) => setFrom(v ?? "")} required />
      </div>
    </Dialog>
  );
}

function ArchiveSpecDialog({ productId, spec, onClose }: { productId: string; spec: SpecRevision | null; onClose: () => void }) {
  const t = useT("products");
  const del = useDeleteSpec(productId);
  const toast = useToast();
  const errorText = useApiErrorText("products");
  return (
    <ConfirmDialog
      open={!!spec}
      onClose={onClose}
      title={t("specs.archiveTitle", { n: spec?.revision ?? 0, grade: spec?.grade ?? "" })}
      confirmLabel={t("specs.archiveConfirm")}
      tone="danger"
      busy={del.isPending}
      onConfirm={async () => {
        if (!spec) return;
        try {
          await del.mutateAsync({ specId: spec.id, version: spec.version });
          onClose();
        } catch (err) {
          toast(errorText(err), { tone: "block" });
        }
      }}
    >
      <p className="m-0 text-[13.5px] text-ink-2">{t("specs.archiveBody")}</p>
    </ConfirmDialog>
  );
}
