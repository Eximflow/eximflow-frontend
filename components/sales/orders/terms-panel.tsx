"use client";

import { useSalesT } from "../shared";
import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, TextInput } from "@/components/ui";
import { api } from "@/lib/api/core/typed";
import { isApiError, problemCode } from "@/lib/api/core/errors";
import { etagFor } from "@/lib/api/core/etag";
import { useIdempotencyKey } from "@/lib/api/core/mutations";
import { useErrorText } from "@/lib/i18n/errors";

const endpoint = "/orders/sales-orders/{sales_order_id}/lc-terms-sheets";

export function TermsPanel({ id, write }: { id: string; write: boolean }) {
  const t = useSalesT();
  const path = { sales_order_id: id };
  const queryKey = ["sales-order-terms", id];
  const qc = useQueryClient();
  const errorText = useErrorText();
  const idem = useIdempotencyKey();
  const [draft, setDraft] = useState<{ base: number; port: string }>();
  const port = draft?.port ?? "";
  const [edit, setEdit] = useState<{ id: string; version: number; days: string }>();
  const days = edit?.days;
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => api.get(endpoint, { path, signal }),
  });
  const sheet = query.data?.[0];
  const base = sheet?.revision_no ?? 0;
  const createBody = { port_of_discharge: port.trim() || null, expected_revision: draft?.base ?? base };
  const save = useMutation({
    mutationFn: () => sheet?.status === "draft"
      ? api.patch("/orders/sales-orders/{sales_order_id}/lc-terms-sheets/{lc_terms_sheet_id}", {
          path: { ...path, lc_terms_sheet_id: sheet.id },
          ifMatch: etagFor(sheet.version),
          body: { terms: { ...sheet.terms, presentation_days: Number(days) } },
        })
      : api.post(endpoint, {
          path, body: createBody, idempotencyKey: idem.key(),
        }),
    onSuccess: async () => {
      idem.reset();
      setDraft(undefined);
      await qc.invalidateQueries({ queryKey });
      setEdit(undefined);
    },
  });
  const [confirm, setConfirm] = useState<string>();
  const version = sheet && sheet.id + ":" + sheet.version;
  const mark = useMutation({
    mutationFn: () => {
      if (!sheet || confirm !== version || edit || sheet.status !== "draft") throw new Error("Review the current terms first.");
      return api.post("/orders/sales-orders/{sales_order_id}/lc-terms-sheets/{lc_terms_sheet_id}/mark-sent", {
        path: { ...path, lc_terms_sheet_id: sheet.id },
        ifMatch: etagFor(sheet.version), body: {},
      });
    },
    onSettled: async () => {
      setConfirm(undefined);
      await qc.invalidateQueries({ queryKey });
    },
  });
  const revisionConflict = (draft && draft.base !== base) ||
    (isApiError(save.error) && problemCode(save.error.problem) === "terms_sheet_revision_changed");
  const stale = !!edit && (edit.id !== sheet?.id || edit.version !== sheet.version || isApiError(save.error, "precondition_failed"));
  const loadSavedTerms = async () => {
    const result = await query.refetch();
    if (result.isSuccess) {
      setEdit(undefined);
      save.reset();
      setDraft(undefined);
      idem.reset();
    }
  };
  const valid = days !== undefined && /^\d+$/.test(days) && Number.isSafeInteger(Number(days));
  if (query.isLoading) return <p role="status">{t("lcSheet.loading")}</p>;
  if (query.error) return <Button onClick={() => void query.refetch()}>{t("lcSheet.retry")}</Button>;
  return (
    <section aria-label={t("lcSheet.title")} className="mb-4 grid gap-3 rounded-card border border-line bg-panel p-4 text-sm">
      <h2 className="font-semibold">{t("lcSheet.title")}</h2>
      {sheet && <>
        <p>{t("lcSheet.revision")} {sheet.revision_no} · {sheet.status}</p>
        {sheet.document_id && <Link className="text-action underline" href={`/documents/${sheet.document_id}`}>{t("lcSheet.open")} {sheet.ref}</Link>}
        <dl className="grid gap-2">
          {sheet.clauses.map((c, i) => <div key={i} className="border-b border-line-soft pb-2">
            <dt className="font-medium">{c.tag} · {c.label}</dt>
            <dd className="whitespace-pre-wrap break-words">{c.text}</dd>
            <dd className="text-xs text-ink-3">{c.source}</dd>
          </div>)}
        </dl>
      </>}
      {write && !revisionConflict && sheet?.status === "draft" && <>
        <TextInput label={t("lcSheet.days")} value={days ?? String(sheet.terms.presentation_days)} onChange={(value) => setEdit({ id: edit?.id ?? sheet.id, version: edit?.version ?? sheet.version, days: value })} disabled={save.isPending || mark.isPending || !!(confirm && confirm === version)} />
        <Button disabled={!valid || stale || save.isPending} onClick={() => save.mutate()}>{t("lcSheet.save")}</Button>
      </>}
      {write && !revisionConflict && sheet?.status === "draft" && (
        confirm === version ? (
          <div className="grid gap-2">
            <p>{t("lcSheet.ask")}</p>
            <Button disabled={mark.isPending} onClick={() => setConfirm(undefined)}>{t("lcSheet.cancel")}</Button>
            <Button disabled={mark.isPending} onClick={() => mark.mutate()}>{t("lcSheet.confirm")}</Button>
          </div>
        ) : <Button disabled={!!edit || save.isPending || mark.isPending} onClick={() => { mark.reset(); setConfirm(version); }}>{t("lcSheet.sent")}</Button>
      )}
      {mark.error && sheet?.status === "draft" && <p role="alert">{errorText(mark.error)}</p>}
      {query.data?.slice(1).map((past) => (
        <div key={past.id} className="flex flex-wrap gap-2">
          <span>{t("lcSheet.revision")} {past.revision_no} · {past.status}</span>
          {past.document_id && <Link className="text-action underline" href={`/documents/${past.document_id}`}>{t("lcSheet.older")} {past.revision_no}</Link>}
        </div>
      ))}
      {write && !stale && (revisionConflict || !sheet || sheet.status === "sent") && <>
        <TextInput label={t("lcSheet.port")} value={port} onChange={(value) => { idem.reset(); setDraft({ base, port: value }); }} disabled={!!revisionConflict || save.isPending} />
        <Button disabled={!!revisionConflict || save.isPending} onClick={() => save.mutate()}>{sheet ? t("lcSheet.create") : t("lcSheet.generate")}</Button>
      </>}
      {revisionConflict ? (
        <div role="alert" className="grid gap-2">
          <p>{t("lcSheet.conflict")}</p>
          <Button disabled={query.isFetching} onClick={() => void loadSavedTerms()}>{t("lcSheet.load")}</Button>
        </div>
      ) : stale ? (
        <div role="alert" className="grid gap-2">
          <p>{t("lcSheet.stale", { days: days ?? "" })}</p>
          <Button disabled={query.isFetching} onClick={() => void loadSavedTerms()}>{t("lcSheet.saved")}</Button>
        </div>
      ) : save.error && <p role="alert">{errorText(save.error)}</p>}
    </section>
  );
}
