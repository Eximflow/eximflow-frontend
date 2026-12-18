"use client";

/**
 * The focus-layout document page shared by QUO-04 (quotation preview) and PI-02 (proforma preview): the document
 * on white paper, a side panel with the language, Download PDF, Send and Back. http mode shows the server's
 * rendering (HTML); mock mode draws the same content with the F0 DocumentPaper.
 */
import { useState, type ReactNode } from "react";
import { useErrorText } from "@/lib/i18n/errors";
import { getApiMode } from "@/lib/api/core";
import { PaperHtml } from "@/components/documents/paper-html";
import { FocusBar } from "@/components/shell/focus-shell";
import { Button, IconDownload, IconPrint, IconSend, Select, Skeleton, useToast } from "@/components/ui";
import { DocumentPaper, type DocumentPaperProps } from "@/components/ui/documents";
import { ErrorPanel } from "@/components/patterns";
import { downloadDraftPdf, downloadGeneratedPdf, useSalesDocumentHtml, type SalesDocRequest } from "@/lib/api/sales/documents";
import { useSalesT } from "./shared";

const LANGUAGES = ["en", "de", "es", "fr", "pt", "ar", "ja", "vi"] as const;

export function SalesDocumentPreview({
  screen,
  title,
  subtitle,
  backHref,
  paper,
  request,
  generatedDocumentId,
  downloadName,
  send,
  loading,
  error,
  onRetry,
  extra,
}: {
  screen: string;
  title: string;
  subtitle?: string;
  backHref: string;
  paper: DocumentPaperProps | null;
  request: SalesDocRequest | null;
  generatedDocumentId: string | null;
  downloadName: string;
  send?: { label: string; onClick: () => void; disabledReason?: string | null; hidden?: boolean };
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  extra?: ReactNode;
}) {
  const t = useSalesT();
  const toast = useToast();
  const errorText = useErrorText();
  const [language, setLanguage] = useState<string>("en");
  // A pending lookup does not mean this is a draft. Do not regenerate an issued document.
  const http = getApiMode() === "http";
  const unresolved = !!loading || !!error || (http && !request && !generatedDocumentId);
  const html = useSalesDocumentHtml(unresolved ? null : generatedDocumentId ? { generatedDocumentId } : request, language);
  const [downloading, setDownloading] = useState(false);

  const draft = request && "type" in request && request.type === "QUOTATION" ? request : null;
  const hasPdf = http && !!(generatedDocumentId || draft);
  const download = async () => {
    if (unresolved || downloading) return;
    if (!hasPdf) {
      // No stored version yet (or the demo): the browser's own PDF of this page.
      window.print();
      return;
    }
    setDownloading(true);
    try {
      if (generatedDocumentId) await downloadGeneratedPdf(generatedDocumentId, downloadName);
      else if (draft) await downloadDraftPdf(draft, downloadName, language);
    } catch (err) {
      toast(errorText(err), { tone: "block" });
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div data-screen={screen} className="flex min-h-dvh flex-col bg-sunken print:block print:min-h-0 print:bg-white">
      <FocusBar className="print:hidden" title={title} subtitle={subtitle} doneHref={backHref} doneLabel={t("preview.backToEditor")} />
      <div className="mx-auto grid w-full max-w-[1120px] flex-1 grid-cols-1 gap-6 px-4 py-6 md:px-6 lg:grid-cols-[minmax(0,760px)_280px] lg:justify-center print:block print:p-0">
        <main className="min-w-0 [container-type:inline-size] print:[container-type:normal]">
          {loading ? (
            <Skeleton className="mx-auto aspect-[1/1.414] w-full max-w-[720px]" rounded="card" />
          ) : unresolved ? (
            <ErrorPanel error={error} onRetry={onRetry} />
          ) : http ? (
            html.isLoading ? (
              <Skeleton className="mx-auto aspect-[1/1.414] w-full max-w-[720px]" rounded="card" />
            ) : html.error ? (
              <ErrorPanel error={html.error} onRetry={() => void html.refetch()} />
            ) : (
              <>
                <iframe title={title} sandbox="" srcDoc={html.data ?? ""} className="mx-auto block aspect-[1/1.414] w-full max-w-[720px] rounded-[4px] bg-paper shadow-lift print:hidden" />
                {/* A fixed-height iframe clips all but the first page in Chrome print. */}
                <div data-sales-print className="hidden print:block">
                  <PaperHtml html={html.data ?? ""} title={title} className="print:overflow-visible" />
                </div>
              </>
            )
          ) : paper ? (
            <DocumentPaper {...paper} className="print:aspect-auto print:overflow-visible print:shadow-none print:ring-0 print:[&_tr]:break-inside-avoid" locale={language === "en" ? undefined : language} />
          ) : null}
        </main>
        <aside className="flex h-fit flex-col gap-4 rounded-card border border-hairline bg-panel p-4 print:hidden lg:sticky lg:top-[64px]">
          {/* Stored HTML and PDF are immutable. Only a fresh render can use a language choice. */}
          {(!http || (!loading && !generatedDocumentId && request)) && (
            <>
              <Select label={t("preview.language")} value={language} onChange={setLanguage} options={LANGUAGES.map((l) => ({ value: l, label: t(`preview.languages.${l}` as "preview.languages.en") }))} />
              <p className="m-0 text-[12px] text-ink-4">{t("preview.languageHint")}</p>
            </>
          )}
          <div className="flex flex-col gap-2">
            {send && !send.hidden && (
              <Button variant="primary" icon={<IconSend size={14} />} onClick={send.onClick} disabled={!!send.disabledReason} title={send.disabledReason ?? undefined}>
                {send.label}
              </Button>
            )}
            <Button disabled={unresolved} icon={hasPdf ? <IconDownload size={14} /> : <IconPrint size={14} />} onClick={() => void download()} loading={downloading}>
              {hasPdf ? t("preview.download") : t("preview.print")}
            </Button>
          </div>
          {send?.disabledReason && <p className="m-0 text-[12px] text-warn-ink">{send.disabledReason}</p>}
          {extra}
        </aside>
      </div>
    </div>
  );
}
