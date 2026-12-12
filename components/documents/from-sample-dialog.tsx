"use client";

// TPL-01 / TPL-02 / TPL-04 Create a template from a sample
// One dialog: choose a file (PDF, scan or photo, Word or Excel), a language and optionally a name; the file is uploaded,
// its pages are prepared (PDF and images only), EximFlow drafts an inactive designer template from it and the designer
// opens that draft with the values it could not map. Nothing is turned on here. `FromSampleEntry` is the button (and the
// manual line when AI drafting is off) that the template screens show; the onboarding import opens `FromSampleDialog`
// with a file it already has.
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { ApiError } from "@/lib/api/core/errors";
import { useAiFeature } from "@/lib/api/me/ai-features";
import { usePermission } from "@/lib/permissions";
import { AiMark } from "@/components/ai";
import { Button, Dialog, FileDrop, Select, TextInput, formatBytes, type Option } from "@/components/ui";
import { IconCheckCircle, IconFile } from "@/components/ui/icons";
import { documentsApi, useTemplateLayoutSchema, useUploadDocument, type ComposeDocType } from "@/lib/api/documents";
import { SAMPLE_ACCEPT, isOfficeSample, useCreateTemplateFromSample } from "@/lib/api/documents/template-sample";
import { UPLOAD_MAX_BYTES } from "@/lib/api/documents/logic";
import { useLanguageName } from "./generate-dialog";
import { useDocT, useErrorCopy } from "./shared";

type Step = "uploading" | "preparing" | "drafting";
type ErrorKey = "sample_format_unsupported" | "sample_too_long" | "document_not_ready" | "draft_failed" | "draft_deferred" | "not_found" | "render_failed";

/** How long the pages of a PDF or image may take to render before the person is asked to try again. */
const RENDER_WAIT_MS = 60_000;

/** Waits `ms`, or less when the signal aborts. */
const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
    signal.addEventListener("abort", done);
  });

/** The dialog's own failures that are not API answers. */
class SampleStop extends Error {
  constructor(readonly key: ErrorKey) {
    super(key);
  }
}

export const designerHref = (type: ComposeDocType, templateId: string, runId: string) => `/settings/templates/${type.toLowerCase()}/design?template=${templateId}&sample_run=${runId}`;

export function FromSampleDialog({ type, file: given, locale = "en", onClose, pollMs = 1500 }: { type: ComposeDocType; file?: File | null; locale?: string; onClose: () => void; pollMs?: number }) {
  const t = useDocT();
  const router = useRouter();
  const errorText = useErrorCopy();
  const languageName = useLanguageName();
  const gate = useAiFeature("form_drafts");
  const schema = useTemplateLayoutSchema();
  const upload = useUploadDocument();
  const draft = useCreateTemplateFromSample();
  const qc = useQueryClient();

  const [file, setFile] = useState<File | null>(given ?? null);
  const [language, setLanguage] = useState(locale);
  const [name, setName] = useState("");
  const [step, setStep] = useState<Step | null>(null);
  const [done, setDone] = useState<Step[]>([]);
  const [error, setError] = useState<string | null>(null);
  // The uploaded document is kept for "Try again" (the file isn't sent twice); one Idempotency-Key per logical draft.
  const uploaded = useRef<{ file: File; id: string } | null>(null);
  const key = useRef<{ sig: string; value: string } | null>(null);
  const alive = useRef(true);
  // Closing the dialog stops the page polling: no request goes out after it.
  const stop = useRef<AbortController | null>(null);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      stop.current?.abort();
    };
  }, []);

  const office = file ? isOfficeSample(file.name) : false;
  const running = step !== null;
  const languages = useMemo<Option[]>(() => {
    const list = schema.data?.languages ?? [];
    const all = list.includes(language) ? list : [language, ...list];
    return all.map((l) => ({ value: l, label: languageName(l), hint: l }));
  }, [schema.data, language, languageName]);

  const explain = (e: unknown): string => {
    if (e instanceof SampleStop) return t(`fromSample.errors.${e.key}`);
    if (e instanceof ApiError) {
      const code = e.code;
      if (code === "ai_feature_disabled") {
        // The switch changed since the screen loaded: read it again so the entry follows.
        void qc.invalidateQueries({ queryKey: ["ai"] });
        return gate.reason ?? errorText(e);
      }
      if (code === "sample_format_unsupported" || e.status === 415) return t("fromSample.errors.sample_format_unsupported");
      if (code === "sample_too_long") return t("fromSample.errors.sample_too_long");
      if (code === "document_not_ready") return t("fromSample.errors.document_not_ready");
      if (code === "draft_failed") return t("fromSample.errors.draft_failed");
      if (code === "draft_deferred" || (e.status === 503 && !code)) return t("fromSample.errors.draft_deferred");
      if (e.status === 404) return t("fromSample.errors.not_found");
    }
    return errorText(e);
  };

  const finish = (s: Step) => setDone((d) => (d.includes(s) ? d : [...d, s]));

  const waitForPages = async (id: string, signal: AbortSignal) => {
    const started = Date.now();
    for (;;) {
      if (signal.aborted) throw new SampleStop("document_not_ready");
      const doc = await documentsApi.get(id, { signal });
      if (!alive.current || signal.aborted) throw new SampleStop("document_not_ready");
      if (doc.render_status === "ready") return;
      if (doc.render_status === "failed") throw new SampleStop("render_failed");
      if (Date.now() - started >= RENDER_WAIT_MS) throw new SampleStop("document_not_ready");
      await sleep(pollMs, signal);
    }
  };

  const run = async () => {
    if (!file || running) return;
    setError(null);
    setDone([]);
    const ctl = new AbortController();
    stop.current = ctl;
    try {
      if (uploaded.current?.file !== file) {
        setStep("uploading");
        const doc = await upload.mutateAsync({ file, source: "manual", filename: file.name });
        uploaded.current = { file, id: doc.id };
        if (!alive.current) return;
      }
      finish("uploading");
      const documentId = uploaded.current.id;
      if (!isOfficeSample(file.name)) {
        setStep("preparing");
        await waitForPages(documentId, ctl.signal);
        finish("preparing");
      }
      setStep("drafting");
      const body = { document_id: documentId, document_type_code: type, locale: language, name: name.trim() || null };
      const sig = JSON.stringify(body);
      if (key.current?.sig !== sig) key.current = { sig, value: crypto.randomUUID() };
      const result = await draft.mutateAsync({ body, idempotencyKey: key.current.value });
      if (!alive.current) return;
      if (!result.template) throw new SampleStop("draft_failed");
      router.push(designerHref(type, result.template.id, result.id));
    } catch (e) {
      if (!alive.current) return;
      // A document that is gone is uploaded again on the next try.
      if (e instanceof ApiError && e.status === 404) uploaded.current = null;
      setError(explain(e));
      setStep(null);
    }
  };

  const choose = (f: File | null) => {
    setFile(f);
    setError(null);
    setDone([]);
    setStep(null);
  };

  const steps: Step[] = office ? ["uploading", "drafting"] : ["uploading", "preparing", "drafting"];

  return (
    <Dialog
      open
      onClose={() => step !== "drafting" && onClose()}
      dismissible={step !== "drafting"}
      size="md"
      className="max-md:h-dvh max-md:max-h-dvh"
      title={
        <span className="inline-flex items-center gap-2">
          <AiMark size={16} />
          {t("fromSample.title")}
        </span>
      }
      description={t("fromSample.description")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={step === "drafting"}>
            {t("common.cancel")}
          </Button>
          {error && file && (
            <Button variant="secondary" onClick={() => choose(null)}>
              {t("fromSample.chooseAnother")}
            </Button>
          )}
          <Button variant="ai" disabled={!file || running} loading={running} onClick={() => void run()}>
            {error ? t("fromSample.tryAgain") : t("fromSample.start")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 px-5 py-4 max-md:px-4">
        {file ? (
          <div className="flex items-center gap-3 rounded-control border border-hairline bg-subtle px-3 py-2.5">
            <IconFile size={16} className="shrink-0 text-ink-4" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium text-ink">{file.name}</span>
              <span className="block text-[12px] text-ink-4">{formatBytes(file.size)}</span>
            </span>
            {!running && !error && (
              <Button size="sm" variant="ghost" onClick={() => choose(null)} className="touch:h-11">
                {t("fromSample.chooseAnother")}
              </Button>
            )}
          </div>
        ) : (
          <FileDrop accept={SAMPLE_ACCEPT} multiple={false} maxSize={UPLOAD_MAX_BYTES} title={t("fromSample.dropTitle")} hint={t("fromSample.dropHint")} onFiles={(fs) => fs[0] && choose(fs[0])} />
        )}
        <div className="grid gap-4 md:grid-cols-2">
          <Select label={t("fromSample.language")} value={language} onChange={setLanguage} options={languages} disabled={running} />
          <TextInput label={t("fromSample.name")} value={name} onChange={setName} maxLength={200} placeholder={t("fromSample.namePlaceholder")} disabled={running} />
        </div>
        {(running || done.length > 0) && (
          <ol aria-label={t("fromSample.progress")} className="m-0 flex list-none flex-col gap-2 p-0">
            {steps.map((s) => {
              const isDone = done.includes(s);
              const current = step === s;
              return (
                <li key={s} aria-current={current ? "step" : undefined} className={cn("flex items-center gap-2 text-[13px]", isDone ? "text-ink-2" : current ? "text-ink" : "text-ink-4")}>
                  {isDone ? <IconCheckCircle size={14} className="shrink-0 text-ok-ink" /> : <span aria-hidden="true" className={cn("size-3.5 shrink-0 rounded-full border border-line", current && "animate-pulse border-action bg-action/30")} />}
                  <span className={cn(current && "ai-shimmer")}>{t(`fromSample.steps.${s}`)}</span>
                </li>
              );
            })}
          </ol>
        )}
        {error && (
          <p role="alert" className="m-0 rounded-control border border-block-line bg-block-tint px-3 py-2 text-[13px] text-block-ink">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}

/**
 * "Create from a sample" where a template screen offers it. Nothing for a person without `settings:manage` (and while
 * the gate loads); with drafting off, the gate's manual line stands in when `showManual` is set.
 */
export function FromSampleEntry({ type, locale, showManual = false, variant = "secondary", className }: { type: ComposeDocType; locale?: string; showManual?: boolean; variant?: "secondary" | "primary"; className?: string }) {
  const t = useDocT();
  const canManage = usePermission("settings:manage");
  const gate = useAiFeature("form_drafts");
  const [open, setOpen] = useState(false);
  // An open dialog stays up when a refused draft turns the switch off, so its reason can be read.
  if (!open && (!canManage || gate.loading)) return null;
  if (!open && !gate.enabled)
    return showManual ? (
      <p data-testid="from-sample-manual" className={cn("m-0 max-w-[320px] text-[12.5px] leading-[18px] text-ink-4", className)}>
        {t("fromSample.manual")}
      </p>
    ) : null;
  return (
    <>
      <Button variant={variant} onClick={() => setOpen(true)} className={className}>
        {t("fromSample.button")}
      </Button>
      {open && <FromSampleDialog type={type} locale={locale} onClose={() => setOpen(false)} />}
    </>
  );
}
