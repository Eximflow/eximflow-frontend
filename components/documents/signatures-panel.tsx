"use client";

// DOC-05 / DOC-06: the digital signatures in a document's current file, as the server checked them offline.
// A check mark only when a signature is valid, intact and covers the whole document; otherwise warn/block with the
// problems found. Revocation is never checked by the server, and the panel says so.
import { isApiError } from "@/lib/api/core/errors";
import { useDocumentSignatures, type DocumentSignature } from "@/lib/api/signing";
import { formatFingerprint, listedProblems, signatureVerdict } from "@/lib/api/signing/logic";
import { ErrorPanel, StatusText } from "@/components/patterns";
import { IconAlert, IconCheckCircle } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import { formatDateTime } from "@/lib/format";
import { useDocT } from "./shared";

export function SignaturesPanel({ documentId, className }: { documentId: string; className?: string }) {
  const t = useDocT();
  const q = useDocumentSignatures(documentId);
  return (
    <section aria-label={t("signatures.title")} className={cn("flex min-w-0 flex-col gap-2", className)} data-testid="signatures-panel">
      <h3 className="eyebrow m-0 px-1">{t("signatures.title")}</h3>
      {q.isLoading ? (
        <div className="flex flex-col gap-2" aria-busy="true" aria-label={t("signatures.loading")}>
          <span className="skeleton h-14 rounded-control" />
        </div>
      ) : q.error ? (
        isApiError(q.error, "forbidden") ? (
          <p className="m-0 px-1 text-[13px] text-ink-4">{t("signatures.noAccess")}</p>
        ) : (
          <ErrorPanel error={q.error} onRetry={() => q.refetch()} compact />
        )
      ) : !q.data?.length ? (
        <p className="m-0 px-1 text-[13px] text-ink-4">{t("signatures.empty")}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {q.data.map((s, i) => (
            <SignatureRow key={`${s.field_name}-${i}`} sig={s} />
          ))}
        </ul>
      )}
    </section>
  );
}

function SignatureRow({ sig }: { sig: DocumentSignature }) {
  const t = useDocT();
  const tx = t as unknown as { (key: string): string; has: (key: string) => boolean };
  const verdict = signatureVerdict(sig);
  const problems = verdict === "ok" ? [] : listedProblems(sig);
  const name = sig.signer_name ?? sig.certificate_subject ?? t("signatures.unknownSigner");
  const meta = [sig.signed_at ? formatDateTime(sig.signed_at) : null, sig.covers_whole_document ? t("signatures.wholeDocument") : t("signatures.partOfDocument"), sig.revocation_checked ? null : t("signatures.revocationNotChecked")].filter(Boolean);
  const problemText = (p: string) => {
    const key = `signatures.problems.${p}`;
    return tx.has(key) ? tx(key) : p;
  };
  return (
    <li className={cn("flex min-w-0 flex-col gap-1.5 rounded-card border bg-panel px-3 py-2.5", verdict === "ok" ? "border-hairline" : verdict === "warn" ? "border-warn-line" : "border-block-line")} data-verdict={verdict}>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2 text-[13.5px] font-medium text-ink">
          {verdict === "ok" ? <IconCheckCircle size={14} className="shrink-0 text-ok" aria-hidden="true" /> : <IconAlert size={14} className={cn("shrink-0", verdict === "warn" ? "text-warn" : "text-block")} aria-hidden="true" />}
          <span className="min-w-0 break-words">{name}</span>
        </span>
        <StatusText tone={verdict}>{t(`signatures.state.${verdict}`)}</StatusText>
      </div>
      <p className="m-0 text-[12.5px] text-ink-3">{meta.join(" · ")}</p>
      {sig.certificate_fingerprint_sha256 && <span className="break-all font-mono text-[11.5px] text-ink-4">{t("signatures.fingerprint", { value: formatFingerprint(sig.certificate_fingerprint_sha256) })}</span>}
      {problems.length > 0 && (
        <ul className={cn("m-0 flex list-disc flex-col gap-0.5 ps-5 text-[12.5px]", verdict === "warn" ? "text-warn-ink" : "text-block-ink")}>
          {problems.map((p) => (
            <li key={p}>{problemText(p)}</li>
          ))}
        </ul>
      )}
    </li>
  );
}
