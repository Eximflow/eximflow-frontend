"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { cn } from "@/lib/cn";
import { formatNumber } from "@/lib/format";
import { useLocale, useT } from "@/lib/i18n";
import { MAX_QUESTION_LENGTH, validateQuestion } from "@/lib/api/purser";
import { useOp } from "@/lib/api/core/hooks";
import { fallbackSpeechTag, isSpacelessLanguage, speechTag } from "@/lib/api/purser/languages";
import { IconArrowUp } from "@/components/ui/icons";
import { AnswerLanguagePicker, onAnswerLanguageRejected, useAnswerLanguage } from "./answer-language";
import { useSpeechInput } from "./voice-input";

const IconMic = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="9" y="3" width="6" height="12" rx="3" />
    <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
  </svg>
);

const join = (text: string, more: string, spaceless = false) => (text && !spaceless && !/\s$/.test(text) ? `${text} ${more}` : `${text}${more}`);

export interface ComposerHandle {
  focus: () => void;
  setText: (text: string) => void;
}

function subscribeOnline(fn: () => void) {
  window.addEventListener("online", fn);
  window.addEventListener("offline", fn);
  return () => {
    window.removeEventListener("online", fn);
    window.removeEventListener("offline", fn);
  };
}

/** True while the browser is offline (the shell shows the banner; the composer only disables itself). */
export function useOffline(): boolean {
  return useSyncExternalStore(
    subscribeOnline,
    () => !navigator.onLine,
    () => false,
  );
}

/**
 * The question box: Enter asks, Shift+Enter adds a line, Stop while an answer streams. Grows up to ~8 lines.
 * `onAsk` returns false when the question wasn't taken (keeps the text).
 */
export const Composer = forwardRef<ComposerHandle, { onAsk: (text: string) => boolean | Promise<boolean>; onStop?: () => void; streaming?: boolean; disabledReason?: string | null; compact?: boolean; id?: string; autoFocus?: boolean }>(
  function Composer({ onAsk, onStop, streaming, disabledReason, compact, id = "purser-composer", autoFocus }, ref) {
    const t = useT("purser");
    const [text, setText] = useState("");
    const [problem, setProblem] = useState<"empty" | "tooLong" | null>(null);
    const area = useRef<HTMLTextAreaElement>(null);
    const offline = useOffline();
    const blocked = disabledReason ?? (offline ? t("composer.offline") : null);
    const locale = useLocale();
    const [language] = useAnswerLanguage();
    const [languageNote, setLanguageNote] = useState(false);
    const me = useOp("me", undefined, { staleTime: 5 * 60_000 });
    const lang = language ? speechTag(language) : fallbackSpeechTag(me.data?.language, locale, typeof navigator === "undefined" ? null : navigator.language);
    const spaceless = isSpacelessLanguage(lang);
    const speech = useSpeechInput({ lang, onFinal: useCallback((heard: string) => setText((cur) => join(cur, heard, spaceless)), [spaceless]) });
    const micOff = !!blocked || !!streaming;
    const { listening, cancel: cancelSpeech, clearProblem } = speech;

    useEffect(() => {
      if (micOff && listening) cancelSpeech();
    }, [micOff, listening, cancelSpeech]);

    useImperativeHandle(ref, () => ({
      focus: () => area.current?.focus(),
      setText: (v: string) => {
        setText(v);
        requestAnimationFrame(() => area.current?.focus());
      },
    }));

    useEffect(
      () =>
        onAnswerLanguageRejected((question) => {
          setText((cur) => cur || question);
          setLanguageNote(true);
        }),
      [],
    );

    useLayoutEffect(() => {
      const el = area.current;
      if (!el) return;
      el.style.height = "auto";
      el.style.height = `${Math.min(el.scrollHeight, compact ? 160 : 220)}px`;
    }, [text, compact, speech.interim]);

    const submit = async () => {
      if (streaming || blocked) return;
      // Words still grey (not final) are part of the question; then nothing more may arrive from the recognition.
      const full = speech.interim ? join(text, speech.interim, spaceless) : text;
      cancelSpeech();
      setLanguageNote(false);
      const p = validateQuestion(full);
      setProblem(p);
      if (p) {
        setText(full);
        return;
      }
      const ok = await onAsk(full.trim());
      if (ok !== false) setText("");
    };

    const shown = speech.interim ? join(text, speech.interim, spaceless) : text;
    const near = text.length > MAX_QUESTION_LENGTH * 0.8;
    const hintId = `${id}-hint`;
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        className="w-full"
      >
        <label htmlFor={id} className="sr-only">
          {t("composer.label")}
        </label>
        <div
          className={cn(
            "flex items-end gap-2 rounded-[14px] border border-control bg-panel p-1.5 shadow-raise transition-[border-color,box-shadow] duration-150 focus-within:border-action focus-within:shadow-[var(--shadow-focus)]",
            blocked && "opacity-70",
          )}
        >
          <textarea
            ref={area}
            id={id}
            value={shown}
            autoFocus={autoFocus}
            disabled={!!blocked}
            readOnly={!!speech.interim}
            onChange={(e) => {
              setText(e.target.value);
              if (problem) setProblem(null);
              if (languageNote) setLanguageNote(false);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void submit();
              }
              if (e.key === "Escape" && streaming) onStop?.();
            }}
            rows={1}
            dir="auto"
            placeholder={blocked ?? t("composer.placeholder")}
            aria-describedby={hintId}
            aria-invalid={problem ? true : undefined}
            className={cn(
              "max-h-[220px] min-h-10 flex-1 max-md:min-h-11 pointer-coarse:min-h-11 resize-none border-0 bg-transparent px-2.5 py-2 text-[14.5px] leading-[22px] text-ink outline-none placeholder:text-ink-4 disabled:cursor-not-allowed max-md:text-[16px]",
              compact && "text-[14px]",
              speech.interim && "text-ink-4",
            )}
          />
          {speech.supported && (
            <button
              type="button"
              onClick={() => {
                clearProblem();
                speech.toggle();
              }}
              disabled={micOff}
              aria-label={t("composer.voice.start")}
              aria-pressed={listening}
              className={cn(
                "press flex size-9 shrink-0 items-center justify-center rounded-[10px] border border-line bg-panel text-ink-2 hover:bg-subtle disabled:opacity-40 max-md:size-11 pointer-coarse:size-11",
                listening && "border-action bg-action-soft text-ink",
              )}
            >
              <IconMic />
            </button>
          )}
          <AnswerLanguagePicker id={`${id}-language`} disabled={!!blocked} />
          {streaming ? (
            <button
              type="button"
              onClick={onStop}
              aria-label={t("composer.stop")}
              className="press flex size-9 shrink-0 items-center justify-center rounded-[10px] border border-line bg-panel text-ink hover:bg-subtle max-md:size-11 pointer-coarse:size-11"
            >
              <span aria-hidden="true" className="size-3 rounded-[3px] bg-ink" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!shown.trim() || !!blocked}
              aria-label={t("composer.send")}
              className="press flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-ink text-on-ink transition-opacity hover:bg-ink-2 disabled:opacity-30 max-md:size-11 pointer-coarse:size-11"
            >
              <IconArrowUp size={16} />
            </button>
          )}
        </div>
        <span role="status" aria-live="polite" className="sr-only">
          {speech.status ? t(`composer.voice.${speech.status}`) : ""}
        </span>
        <div id={hintId} className="mt-1.5 flex min-h-4 items-center justify-between gap-3 px-1 text-[11.5px] text-ink-4">
          {problem ? (
            <span role="alert" className="text-block-ink">
              {t(`composer.${problem}`)}
            </span>
          ) : languageNote ? (
            <span role="alert" className="text-block-ink">
              {t("composer.language.unsupported")}
            </span>
          ) : speech.problem ? (
            <span role="alert" className="text-block-ink">
              {t(speech.problem === "blocked" ? "composer.voice.blocked" : "composer.voice.failed")}
            </span>
          ) : (
            <span className="max-md:hidden">{t("composer.hint")}</span>
          )}
          {near && <span className={cn("tabular-nums", text.length > MAX_QUESTION_LENGTH && "text-block-ink")}>{t("composer.counter", { count: formatNumber(text.length) })}</span>}
        </div>
      </form>
    );
  },
);
