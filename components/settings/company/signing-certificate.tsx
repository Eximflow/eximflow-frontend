"use client";

// SET-02 Signatories → signing certificate (E08, DOC-06). A signatory can hold one PKCS#12 certificate that signs
// documents finalised with "Sign digitally". Settings managers upload (file + password), replace and remove it;
// everyone else sees the public facts only. The password is used for one request and never kept: no storage, no
// logs, no cache, and the field clears as soon as the request settles.
//
// This section sits inside the signatories editor's <form>, so it renders no <form> of its own: its buttons are
// type="button" and Enter in the password field uploads instead of saving the signatories.
import { useState, type KeyboardEvent } from "react";
import { isApiError } from "@/lib/api/core/errors";
import { useRemoveSigningCertificate, useSigningCertificate, useUploadSigningCertificate } from "@/lib/api/signing";
import { CERTIFICATE_ACCEPT, CERTIFICATE_MAX_BYTES, formatFingerprint, isUsableCertificate, signingErrorCode } from "@/lib/api/signing/logic";
import type { SigningCertificate } from "@/lib/api/signing";
import { Button, ConfirmDialog, FileDrop, KeyValueList, TextInput } from "@/components/ui";
import { IconTrash, IconUpload } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { ErrorPanel } from "@/components/patterns";
import { formatDate } from "@/lib/format";
import { useErrorText } from "@/lib/i18n/errors";
import { ReadOnlyNote, StatusLabel, useHas, useSettingsT } from "../kit";

export function SigningCertificateSection({ signatoryId, name }: { signatoryId: string | null | undefined; name: string }) {
  const { t } = useSettingsT();
  const has = useHas();
  const canManage = has("settings:manage");
  const q = useSigningCertificate(signatoryId);

  return (
    <section aria-label={t("signing.title")} className="flex min-w-0 flex-col gap-2 border-t border-hairline pt-3" data-testid="signing-certificate">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="m-0 text-[13px] font-medium text-ink">{t("signing.title")}</h3>
        {q.data && <StatusLabel tone={isUsableCertificate(q.data) ? "ok" : "block"}>{isUsableCertificate(q.data) ? t("signing.valid") : t("signing.expired")}</StatusLabel>}
      </div>
      {!signatoryId ? (
        <p className="m-0 text-[12.5px] text-ink-4">{t("signing.saveFirst")}</p>
      ) : q.isLoading ? (
        <div className="flex flex-col gap-2" aria-busy="true" aria-label={t("signing.loading")}>
          <span className="skeleton h-4 w-2/3 rounded" />
          <span className="skeleton h-4 w-1/2 rounded" />
        </div>
      ) : q.error ? (
        isApiError(q.error, "forbidden") ? (
          <ReadOnlyNote>{t("signing.noAccess")}</ReadOnlyNote>
        ) : (
          <ErrorPanel error={q.error} onRetry={() => q.refetch()} compact />
        )
      ) : (
        <>
          {q.data ? <CertificateFacts cert={q.data} /> : <p className="m-0 text-[12.5px] text-ink-4">{t("signing.none")}</p>}
          {canManage ? <ManageCertificate signatoryId={signatoryId} name={name} current={q.data ?? null} /> : <ReadOnlyNote>{t("signing.readOnly")}</ReadOnlyNote>}
        </>
      )}
    </section>
  );
}

/** Certificate validity is an instant in UTC; show the calendar date in UTC so it doesn't shift a day by zone. */
function certDate(iso: string): string {
  return formatDate(iso, { day: "numeric", month: "short", year: "numeric" }, "UTC");
}

/** The certificate's holder: the subject's common name, else the whole subject. */
function holderOf(subject: string): string {
  return /(?:^|,\s*)CN=([^,]+)/.exec(subject)?.[1]?.trim() || subject;
}

/**
 * The read-only line in the company screen's signatories list (everyone who can see the company sees it): holder,
 * valid until, status. Quiet when there's nothing to say (loading, no access).
 */
export function SigningCertificateSummary({ signatoryId }: { signatoryId: string }) {
  const { t } = useSettingsT();
  const q = useSigningCertificate(signatoryId);
  if (q.isLoading) return <span className="skeleton inline-block h-3.5 w-40 rounded" aria-hidden="true" />;
  if (q.error) return isApiError(q.error, "forbidden") ? null : <span className="text-[12.5px] text-ink-4">{t("signing.unavailable")}</span>;
  if (!q.data) return <span className="text-[12.5px] text-ink-4">{t("signing.none")}</span>;
  const usable = isUsableCertificate(q.data);
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] text-ink-3" data-testid="signing-certificate-summary">
      <span className="min-w-0 break-all">{t("signing.summary", { holder: holderOf(q.data.subject), date: certDate(q.data.not_after) })}</span>
      <StatusLabel tone={usable ? "ok" : "block"}>{usable ? t("signing.valid") : t("signing.expired")}</StatusLabel>
    </span>
  );
}

function CertificateFacts({ cert }: { cert: SigningCertificate }) {
  const { t } = useSettingsT();
  const date = certDate;
  return (
    <div className="flex min-w-0 flex-col gap-1">
    <KeyValueList
      layout="rows"
      items={[
        { key: "subject", label: t("signing.subject"), value: <span className="break-all">{cert.subject}</span>, wide: true },
        { key: "issuer", label: t("signing.issuer"), value: <span className="break-all">{cert.issuer}</span>, wide: true },
        { key: "validity", label: t("signing.validity"), value: t("signing.validRange", { from: date(cert.not_before), to: date(cert.not_after) }) },
        { key: "fingerprint", label: t("signing.fingerprint"), value: <span className="break-all">{formatFingerprint(cert.fingerprint_sha256)}</span>, mono: true, wide: true },
        { key: "serial", label: t("signing.serial"), value: <span className="break-all">{cert.serial}</span>, mono: true },
      ]}
    />
    <p className="m-0 text-[12px] text-ink-4">{t("signing.uploadedOn", { date: date(cert.uploaded_at) })}</p>
    </div>
  );
}

function ManageCertificate({ signatoryId, name, current }: { signatoryId: string; name: string; current: SigningCertificate | null }) {
  const { t } = useSettingsT();
  const toast = useToast();
  const errorText = useErrorText();
  const { upload, isPending } = useUploadSigningCertificate(signatoryId);
  const remove = useRemoveSigningCertificate(signatoryId);
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [open, setOpen] = useState(!current);

  const message = (e: unknown) => {
    const code = signingErrorCode(e);
    return code ? t(`signing.errors.${code}`) : errorText(e);
  };

  const submit = async () => {
    if (isPending) return;
    if (!file) {
      setError(t("signing.errors.fileRequired"));
      return;
    }
    setError(null);
    try {
      await upload(file, password);
      setFile(null);
      setOpen(false);
      toast(t("signing.saved"), { tone: "ok" });
    } catch (e) {
      setError(message(e));
    } finally {
      // Never keep the password past its request, whatever the outcome.
      setPassword("");
    }
  };

  const onPasswordKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    // Inside the signatories form: Enter uploads the certificate instead of saving the signatories.
    e.preventDefault();
    void submit();
  };

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {current && !open && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" icon={<IconUpload size={13} />} onClick={() => setOpen(true)}>
            {t("signing.replace")}
          </Button>
          <Button size="sm" variant="ghost" icon={<IconTrash size={13} />} onClick={() => setConfirm(true)} aria-label={t("signing.removeLabel", { name })}>
            {t("signing.remove")}
          </Button>
        </div>
      )}
      {open && (
        <div className="flex min-w-0 flex-col gap-3">
          <p className="m-0 text-[12.5px] leading-5 text-ink-3">{t("signing.help")}</p>
          <FileDrop
            compact
            multiple={false}
            accept={CERTIFICATE_ACCEPT}
            maxSize={CERTIFICATE_MAX_BYTES}
            disabled={isPending}
            title={t("signing.file")}
            hint={file ? t("signing.chosen", { name: file.name }) : t("signing.fileHint")}
            onFiles={(files) => {
              setFile(files[0] ?? null);
              setError(null);
            }}
            onReject={() => setError(t("signing.errors.fileType"))}
          />
          <TextInput
            type="password"
            label={t("signing.password")}
            hint={t("signing.passwordHint")}
            value={password}
            onChange={setPassword}
            onKeyDown={onPasswordKey}
            autoComplete="off"
            spellCheck={false}
            disabled={isPending}
            name="signing-certificate-password"
          />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="primary" icon={<IconUpload size={13} />} loading={isPending} onClick={() => void submit()}>
              {current ? t("signing.replace") : t("signing.upload")}
            </Button>
            {current && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setOpen(false);
                  setFile(null);
                  setPassword("");
                  setError(null);
                }}
                disabled={isPending}
              >
                {t("common.cancel")}
              </Button>
            )}
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="m-0 text-[12.5px] text-block-ink">
          {error}
        </p>
      )}
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        tone="danger"
        title={t("signing.removeTitle", { name })}
        confirmLabel={t("signing.removeConfirm")}
        busy={remove.isPending}
        onConfirm={async () => {
          try {
            await remove.mutateAsync();
            setConfirm(false);
            setOpen(true);
            toast(t("signing.removed"), { tone: "ok" });
          } catch (e) {
            setConfirm(false);
            setError(message(e));
          }
        }}
      >
        {t("signing.removeBody")}
      </ConfirmDialog>
    </div>
  );
}
