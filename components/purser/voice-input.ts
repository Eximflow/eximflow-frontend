"use client";

/**
 * Speak a question: the browser's own Web Speech API (`SpeechRecognition`, or Safari's `webkitSpeechRecognition`)
 * turns speech into text. Nothing is sent to EximFlow; the text lands in the question box and the person presses Ask.
 * Where the API doesn't exist (Firefox, some in-app browsers) `supported` is false and no mic button is shown.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

interface RecognitionAlternative {
  transcript: string;
}
interface RecognitionResult {
  isFinal: boolean;
  length: number;
  [index: number]: RecognitionAlternative;
}
interface RecognitionEvent {
  resultIndex: number;
  results: { length: number; [index: number]: RecognitionResult };
}
interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export type SpeechProblem = "blocked" | "failed" | null;

export interface SpeechInput {
  supported: boolean;
  listening: boolean;
  /** The words heard so far in this go that aren't final yet (show greyed). */
  interim: string;
  problem: SpeechProblem;
  /** "Listening" / "Stopped" for a polite live region; empty until the first start. */
  status: "" | "listening" | "stopped";
  start: () => void;
  stop: () => void;
  /** Drop the recognition at once: nothing more is delivered (after Ask, or when the mic is switched off). */
  cancel: () => void;
  toggle: () => void;
  clearProblem: () => void;
}

/**
 * `lang` is read at start. `onFinal` gets each final phrase (the caller appends it to the box); `onInterim`
 * is not needed: `interim` is returned.
 */
export function useSpeechInput({ lang, onFinal }: { lang: string; onFinal: (text: string) => void }): SpeechInput {
  // Detected on the client only, so the server render and hydration agree (no mic until mounted).
  const supported = useSyncExternalStore(
    () => () => {},
    () => recognitionCtor() !== null,
    () => false,
  );
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [problem, setProblem] = useState<SpeechProblem>(null);
  const [status, setStatus] = useState<SpeechInput["status"]>("");
  const rec = useRef<Recognition | null>(null);
  const onFinalRef = useRef(onFinal);
  useEffect(() => {
    onFinalRef.current = onFinal;
  });

  useEffect(() => {
    return () => {
      const r = rec.current;
      if (r) {
        r.onresult = r.onerror = r.onend = null;
        r.abort();
        rec.current = null;
      }
    };
  }, []);

  const start = useCallback(() => {
    const Ctor = recognitionCtor();
    if (!Ctor || rec.current) return;
    const r = new Ctor();
    r.lang = lang;
    r.interimResults = true;
    r.continuous = false;
    r.onresult = (e) => {
      let interimText = "";
      let finalText = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const result = e.results[i];
        const text = result[0]?.transcript ?? "";
        if (result.isFinal) finalText += text;
        else interimText += text;
      }
      setInterim(interimText);
      if (finalText.trim()) onFinalRef.current(finalText.trim());
    };
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") setProblem("blocked");
      else if (e.error !== "aborted" && e.error !== "no-speech") setProblem("failed");
    };
    r.onend = () => {
      rec.current = null;
      setListening(false);
      setInterim("");
      setStatus("stopped");
    };
    rec.current = r;
    setProblem(null);
    setInterim("");
    try {
      r.start();
      setListening(true);
      setStatus("listening");
    } catch {
      rec.current = null;
      setProblem("failed");
    }
  }, [lang]);

  const stop = useCallback(() => {
    rec.current?.stop();
  }, []);

  const cancel = useCallback(() => {
    const r = rec.current;
    if (!r) return;
    r.onresult = r.onerror = r.onend = null;
    rec.current = null;
    r.abort();
    setListening(false);
    setInterim("");
    setStatus("stopped");
  }, []);

  const toggle = useCallback(() => (rec.current ? stop() : start()), [start, stop]);
  const clearProblem = useCallback(() => setProblem(null), []);

  return { supported, listening, interim, problem, status, start, stop, cancel, toggle, clearProblem };
}
