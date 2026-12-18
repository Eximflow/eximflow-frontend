"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n";
import { clock } from "./player";
import { isApiError } from "@/lib/api/core/errors";
import { MAX_DURATION_SECONDS, MAX_SIZE_BYTES, uploadProblem, useUploadVoiceNote, type VoiceNote } from "@/lib/api/voice-notes";
import { Button, Dialog, FileDrop, Select, formatBytes } from "@/components/ui";
import { IconFile, IconPlay } from "@/components/ui/icons";
import { useErrorText } from "@/lib/i18n/errors";

const LANGUAGES = ["", "en", "es", "ar", "hi", "pt-BR", "vi", "sw", "de", "fr", "zh"] as const;

/** Length of a recording from its metadata; falls back to an estimate from its size (~32 kbit/s speech). */
function durationOf(file: Blob): Promise<string> {
  return new Promise((resolve) => {
    const fallback = () => resolve(Math.max(1, Math.round(file.size / 4000)).toFixed(1));
    if (typeof Audio === "undefined" || typeof URL.createObjectURL !== "function") return fallback();
    const url = URL.createObjectURL(file);
    const a = new Audio();
    const done = (v: string | null) => {
      URL.revokeObjectURL(url);
      if (v) resolve(v);
      else fallback();
    };
    const timer = setTimeout(() => done(null), 2500);
    a.preload = "metadata";
    a.onloadedmetadata = () => {
      clearTimeout(timer);
      done(Number.isFinite(a.duration) && a.duration > 0 ? a.duration.toFixed(1) : null);
    };
    a.onerror = () => {
      clearTimeout(timer);
      done(null);
    };
    a.src = url;
  });
}

// Some browsers label an audio-only WebM as video/webm. Inspect the tracks before accepting it.
async function audioContainer(file: Blob): Promise<Blob | null> {
  const type = file.type.split(";")[0].toLowerCase();
  if (!["video/webm", "audio/webm", "audio/x-m4a", "audio/mp4"].includes(type)) return file;
  const media = document.createElement("video");
  const url = URL.createObjectURL(file);
  try {
    const audioOnly = await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), 5000);
      media.onloadedmetadata = () => {
        clearTimeout(timer);
        resolve(media.videoWidth === 0 && media.videoHeight === 0);
      };
      media.onerror = () => { clearTimeout(timer); resolve(false); };
      media.preload = "metadata";
      media.src = url;
    });
    return audioOnly ? file.slice(0, file.size, type.endsWith("webm") ? "audio/webm" : "audio/mp4") : null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function canRecord(): boolean {
  return typeof window !== "undefined" && typeof window.MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
}

/**
 * Record a note in the browser (MediaRecorder) or upload a recording; then pick its language (or let AI detect
 * it) and save. Uploading is the fallback wherever the microphone isn't available.
 */
export function UploadDialog({ open, onClose, mode, onUploaded }: { open: boolean; onClose: () => void; mode: "record" | "upload"; onUploaded: (n: VoiceNote) => void }) {
  const t = useT("purser");
  const errorText = useErrorText();
  const upload = useUploadVoiceNote();
  const [file, setFile] = useState<{ blob: Blob; name: string; duration: string } | null>(null);
  const [language, setLanguage] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const attempt = useRef(0);
  const started = useRef(0);
  const recordable = canRecord();
  const useRecorder = mode === "record" && recordable;

  const discard = useCallback(() => {
    attempt.current++;
    const rec = recorder.current;
    recorder.current = null;
    if (!rec) return;
    rec.onstop = null;
    rec.ondataavailable = null;
    rec.stream.getTracks().forEach((tr) => tr.stop());
  }, []);

  useEffect(() => discard, [discard]);

  const close = () => {
    setFile(null);
    setProblem(null);
    setLanguage("");
    setElapsed(0);
    discard();
    setRecording(false);
    onClose();
  };

  useEffect(() => {
    if (!recording) return;
    const id = setInterval(() => {
      const s = (Date.now() - started.current) / 1000;
      setElapsed(s);
      if (s >= MAX_DURATION_SECONDS) recorder.current?.stop();
    }, 200);
    return () => clearInterval(id);
  }, [recording]);

  const take = async (f: File | Blob, name: string, known?: string) => {
    const audio = known ? f : await audioContainer(f);
    if (!audio) {
      setFile(null);
      setProblem(t("voice.upload_problem.type"));
      return;
    }
    f = audio;
    const duration = known ?? (await durationOf(f));
    const p = uploadProblem({ type: f.type, size: f.size }, duration);
    setProblem(p ? t(`voice.upload_problem.${p}`) : null);
    setFile(p ? null : { blob: f, name, duration });
  };

  const start = async () => {
    setProblem(null);
    const id = ++attempt.current;
    let acquired: MediaStream | undefined;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      acquired = stream;
      if (id !== attempt.current) {
        stream.getTracks().forEach((tr) => tr.stop());
        return;
      }
      const mime = ["audio/webm", "audio/ogg", "audio/mp4"].find((m) => MediaRecorder.isTypeSupported?.(m)) ?? "";
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach((tr) => tr.stop());
        if (id !== attempt.current) return;
        recorder.current = null;
        setRecording(false);
        const type = (rec.mimeType || mime || "audio/webm").split(";")[0];
        const blob = new Blob(chunks, { type });
        void take(blob, `note-${new Date().toISOString().slice(0, 16)}.${type.split("/")[1]}`, Math.max(0.1, (Date.now() - started.current) / 1000).toFixed(1));
      };
      recorder.current = rec;
      started.current = Date.now();
      rec.start();
      setRecording(true);
    } catch {
      acquired?.getTracks().forEach((tr) => tr.stop());
      if (id !== attempt.current) return;
      discard();
      setProblem(t("voice.micBlocked"));
    }
  };

  const save = () => {
    if (!file) return;
    upload.mutate(
      { file: file.blob, file_name: file.name, duration_seconds: file.duration, language: language || null },
      {
        onSuccess: (n) => {
          onUploaded(n);
          close();
        },
        onError: (e) => setProblem(isApiError(e, "validation") ? Object.values(e.fieldErrors)[0] ?? errorText(e) : errorText(e)),
      },
    );
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      dismissible={!upload.isPending && !recording}
      title={useRecorder ? t("voice.record") : t("voice.upload")}
      description={t("voice.uploadHint")}
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={save} disabled={!file || recording} loading={upload.isPending}>
            {t("voice.saveNote")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 p-5">
        {useRecorder && !file && (
          <div className="flex flex-col items-center gap-3 rounded-card border border-line bg-subtle px-6 py-8">
            <button
              type="button"
              onClick={recording ? () => recorder.current?.stop() : start}
              aria-label={recording ? t("voice.stopRecording") : t("voice.startRecording")}
              className="press relative flex size-16 items-center justify-center rounded-full bg-block text-on-status shadow-lift"
            >
              {recording ? <span className="size-5 rounded-[4px] bg-on-status" /> : <span className="size-5 rounded-full bg-on-status" />}
              {recording && <span aria-hidden="true" className="absolute inset-0 animate-ping rounded-full bg-block/30" />}
            </button>
            <span className="mono text-[15px] text-ink tabular-nums" aria-live="polite">
              {clock(elapsed * 1000)} / {clock(MAX_DURATION_SECONDS * 1000)}
            </span>
            <span className="text-[12.5px] text-ink-4">{recording ? t("voice.recordingNow") : t("voice.pressToRecord")}</span>
          </div>
        )}
        {(!useRecorder || file) &&
          (file ? (
            <div className="flex items-center gap-3 rounded-card border border-line px-4 py-3">
              <span className="flex size-9 items-center justify-center rounded-control bg-subtle text-ink-3">
                <IconPlay size={15} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="m-0 truncate text-[13.5px] font-medium">{file.name}</p>
                <p className="m-0 text-[12px] text-ink-4">
                  {clock(Number(file.duration) * 1000)} · {formatBytes(file.blob.size)}
                </p>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setFile(null)}>
                {t("voice.chooseAnother")}
              </Button>
            </div>
          ) : (
            <FileDrop
              accept="audio/*,.ogg,.mp3,.m4a,.webm,.wav,.aac"
              multiple={false}
              maxSize={MAX_SIZE_BYTES}
              title={t("voice.dropTitle")}
              hint={t("voice.dropHint")}
              onFiles={(files) => files[0] && void take(files[0], files[0].name)}
              onReject={(r) => setProblem(t(r[0]?.reason === "size" ? "voice.upload_problem.tooLarge" : "voice.upload_problem.type"))}
            />
          ))}
        {mode === "record" && !recordable && <p className="m-0 text-[12.5px] text-ink-4">{t("voice.noMic")}</p>}
        <Select
          label={t("voice.language")}
          hint={t("voice.languageHint")}
          value={language}
          onChange={setLanguage}
          options={LANGUAGES.map((l) => ({ value: l, label: l ? languageName(l) : t("voice.detect") }))}
        />
        {problem && (
          <p role="alert" className="m-0 flex items-center gap-2 text-[13px] text-block-ink">
            <IconFile size={14} />
            {problem}
          </p>
        )}
      </div>
    </Dialog>
  );
}

/** "Spanish", "Arabic (United Arab Emirates)" from a BCP 47 tag, in the UI language. */
export function languageName(tag: string, locale?: string): string {
  try {
    return new Intl.DisplayNames([locale ?? (typeof document !== "undefined" ? document.documentElement.lang || "en" : "en")], { type: "language" }).of(tag) ?? tag;
  } catch {
    return tag;
  }
}
