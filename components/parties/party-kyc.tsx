"use client";

import { useState } from "react";
import { ErrorPanel } from "@/components/patterns";
import { Button, Skeleton } from "@/components/ui";
import { getApiMode } from "@/lib/api/core/config";
import { useInfiniteOp, useOp, useOpMutation } from "@/lib/api/core/hooks";
import { hasMockOp } from "@/lib/api/core/ops";
import type { Schema } from "@/lib/api/core/typed";
import type { FileItem } from "@/lib/api/files";
import { useErrorText } from "@/lib/i18n/errors";
import { Section, usePartiesT } from "./shared";

const kinds = ["trade_licence", "company_registration", "tax_registration", "import_export_licence", "bank_letter", "beneficial_ownership", "identity_document", "address_proof", "sanctions_declaration", "credit_report", "other"] as const satisfies readonly Schema<"KycDocumentKind">[];
const field = "block h-11 w-full min-w-0 rounded-control border border-control bg-panel px-2 text-sm text-ink";

export function PartyKyc({ id, readOnly }: { id: string; readOnly: boolean }) {
  const t = usePartiesT();
  const errorText = useErrorText();
  const path = { party_id: id };
  const enabled = getApiMode() !== "mock" || hasMockOp("list_party_kyc_documents");
  const list = useOp("list_party_kyc_documents", { path }, { enabled });
  const files = useInfiniteOp("list_files", { query: { subject_type: "party", subject_id: id } }, { enabled: enabled && !readOnly, limit: 50 });
  const create = useOpMutation("create_party_kyc_document");
  const [selected, setSelected] = useState("");
  const [kind, setKind] = useState("");
  const [expires, setExpires] = useState("");
  if (!enabled) return null;
  if (list.error) return <ErrorPanel compact error={list.error} onRetry={() => void list.refetch()} />;
  if (!list.data) return <Skeleton className="h-20" />;
  const records = list.data.items.filter((r) => !r.archived_at);
  const attached = (files.items as FileItem[]).filter((f) =>
    f.is_current && f.subject_type === "party" && f.subject_id === id && !records.some((r) => r.document_id === f.document_id)
  );
  const file = attached.find((f) => f.document_id === selected);
  const type = kinds.find((k) => k === kind);
  return (
    <Section title={t("kyc.heading")} count={records.length}>
      <div className="space-y-3 p-4 text-sm">
        {records.map((r) => (
          <div key={r.id} className="flex flex-wrap justify-between gap-2 border-b border-hairline py-2">
            <span className="min-w-0 break-all">{t(`kyc.${r.kind}`)} · {r.title ?? r.number ?? r.kind_label}</span>
            <span className={r.status === "expired" ? "text-block-ink" : "text-ink-3"}>{r.expires_on && <time dateTime={r.expires_on}>{r.expires_on} · </time>}{r.status_label}</span>
          </div>
        ))}
        {!readOnly && files.query.error && <ErrorPanel compact error={files.query.error} onRetry={() => void files.query.refetch()} />}
        {!readOnly && attached.length > 0 && (
          <form onSubmit={(event) => {
            event.preventDefault();
            if (!file || !type || !expires || create.isPending || list.isFetching) return;
            create.mutate({ path, body: { document_id: file.document_id, kind: type, title: Array.from(file.original_filename).slice(0, 200).join(""), expires_on: expires } }, {
              onSuccess: () => { setSelected(""); setKind(""); setExpires(""); },
            });
          }}>
            <fieldset disabled={create.isPending} className="grid min-w-0 gap-3 md:grid-cols-2">
              <label className="min-w-0">{t("kyc.file")}
                <select className={field} required value={selected} onChange={(e) => setSelected(e.target.value)}>
                  <option value="">—</option>
                  {attached.map((f) => <option key={f.document_id} value={f.document_id}>{f.original_filename}</option>)}
                </select>
              </label>
              <label className="min-w-0">{t("kyc.type")}
                <select className={field} required value={kind} onChange={(e) => setKind(e.target.value)}>
                  <option value="">—</option>
                  {kinds.map((k) => <option key={k} value={k}>{t(`kyc.${k}`)}</option>)}
                </select>
              </label>
              <label className="min-w-0">{t("kyc.expiry")}
                <input className={field} required type="date" value={expires} onChange={(e) => setExpires(e.target.value)} />
              </label>
              <Button className="self-end" type="submit" loading={create.isPending} disabled={!file || !type || !expires || list.isFetching}>{t("kyc.add")}</Button>
            </fieldset>
            {create.error && <p role="alert" className="text-block-ink">{errorText(create.error)}</p>}
          </form>
        )}
        {!readOnly && files.hasMore && <Button onClick={() => void files.loadMore()}>{t("kyc.more")}</Button>}
      </div>
    </Section>
  );
}
