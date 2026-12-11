"use client";

import { useMemo, useSyncExternalStore } from "react";
import { cn } from "@/lib/cn";
import { useLocale, useT } from "@/lib/i18n";
import { ANSWER_LANGUAGE_CODES, displayName, getAnswerLanguage, isAnswerLanguage, setAnswerLanguage, subscribeAnswerLanguage, type AnswerLanguage } from "@/lib/api/purser/languages";
import { IconGlobe } from "@/components/ui/icons";

/** The remembered answer language (null = Automatic), shared by the picker and the chat hook. */
export function useAnswerLanguage(): [AnswerLanguage | null, (code: AnswerLanguage | null) => void] {
  const value = useSyncExternalStore(subscribeAnswerLanguage, getAnswerLanguage, () => null);
  return [value, setAnswerLanguage];
}

/**
 * "Answer in: Automatic / Hindi / …". A native select laid over a 44 px icon face, so a phone opens its own sheet
 * and the row stays narrow; the picked language's code shows on the icon. Names come from `Intl.DisplayNames` in the UI language.
 */
export function AnswerLanguagePicker({ id, disabled, className }: { id: string; disabled?: boolean; className?: string }) {
  const t = useT("purser");
  const locale = useLocale();
  const [value, set] = useAnswerLanguage();
  const options = useMemo(
    () => ANSWER_LANGUAGE_CODES.map((code) => ({ code, name: displayName(code, locale) })).sort((a, b) => a.name.localeCompare(b.name, locale)),
    [locale],
  );
  const automatic = t("composer.language.automatic");
  const current = value ? displayName(value, locale) : automatic;
  return (
    <div
      className={cn(
        "relative flex size-9 shrink-0 items-center justify-center rounded-[10px] border border-line bg-panel text-ink-2 focus-within:shadow-[var(--shadow-focus)] max-md:size-11 pointer-coarse:size-11",
        value && "border-action text-ink",
        disabled && "opacity-50",
        className,
      )}
      title={`${t("composer.language.label")}: ${current}`}
    >
      <IconGlobe size={16} />
      {value && <span aria-hidden="true" className="absolute -bottom-1 -end-1 rounded-full bg-ink px-1 text-[9px] font-semibold uppercase leading-[14px] text-on-ink">{value}</span>}
      <select
        id={id}
        aria-label={`${t("composer.language.label")}: ${current}`}
        value={value ?? ""}
        disabled={disabled}
        onChange={(e) => set(isAnswerLanguage(e.target.value) ? e.target.value : null)}
        className="absolute inset-0 size-full cursor-pointer appearance-none opacity-0 disabled:cursor-not-allowed"
      >
        <option value="">{automatic}</option>
        {options.map((o) => (
          <option key={o.code} value={o.code}>
            {o.name}
          </option>
        ))}
      </select>
    </div>
  );
}

/* A refused language (422 answer_language_unsupported): the chat hook announces the question here so a mounted
 * composer can put it back in the box and say so, without a prop through both screens. */
const rejectionListeners = new Set<(question: string) => void>();

export function rejectAnswerLanguage(question: string): void {
  rejectionListeners.forEach((l) => l(question));
}

export function onAnswerLanguageRejected(fn: (question: string) => void): () => void {
  rejectionListeners.add(fn);
  return () => void rejectionListeners.delete(fn);
}
