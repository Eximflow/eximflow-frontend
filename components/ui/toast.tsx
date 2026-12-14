"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/cn";
import { useUiT } from "./i18n";
import { IconAlert, IconCheck, IconClose, IconInfo } from "./icons";
import m from "./motion.module.css";
import { useTopModal } from "./top-layer";

export type ToastTone = "ok" | "block" | "info" | "warn";

interface ToastItem {
  id: number;
  text: string;
  description?: string;
  tone: ToastTone;
  action?: { label: string; onClick: () => void };
  undo?: () => void;
  duration: number;
}

export interface ToastOptions {
  tone?: ToastTone;
  description?: string;
  /** A follow-up action ("View", "Open shipment"). */
  action?: { label: string; onClick: () => void };
  /** Offer "Undo" with a visible countdown; called if the person undoes in time. */
  undo?: () => void;
  /** ms before it disappears (default 4.5 s, 8 s with undo). */
  duration?: number;
}

type Push = (text: string, opts?: ToastOptions) => number;

const ToastContext = createContext<Push>(() => 0);

/** `const toast = useToast(); toast("Archived 3 parties", { undo: restore })` */
export function useToast(): Push {
  return useContext(ToastContext);
}

/** Lifts the phone toast stack above a screen's fixed bar (e.g. the Approvals action bar) while it is mounted. */
export function useToastOffset(bottom: string) {
  useEffect(() => {
    const style = document.documentElement.style;
    style.setProperty("--toast-bottom", bottom);
    return () => {
      style.removeProperty("--toast-bottom");
    };
  }, [bottom]);
}

const footers = new Set<HTMLElement>();

/** Distance the toast stack must rise so it clears every open footer that reaches the viewport's bottom edge. */
function syncToastLift() {
  let lift = 0;
  for (const el of footers) {
    const r = el.getBoundingClientRect();
    if (r.height > 0 && r.bottom >= window.innerHeight - 24) lift = Math.max(lift, window.innerHeight - r.top);
  }
  const style = document.documentElement.style;
  if (lift > 0) style.setProperty("--toast-lift", `${Math.ceil(lift)}px`);
  else style.removeProperty("--toast-lift");
}

let frame = 0;
function scheduleSync() {
  if (frame) return;
  frame = window.requestAnimationFrame(() => {
    frame = 0;
    syncToastLift();
  });
}

/** Listeners live only while a footer is registered: scroll (footers inside a scrolling body), window and visual-viewport (iOS keyboard) changes. */
function listen(on: boolean) {
  const vv = window.visualViewport;
  const m = on ? "addEventListener" : "removeEventListener";
  window[m]("scroll", scheduleSync, { capture: true, passive: true });
  window[m]("resize", scheduleSync);
  vv?.[m]("resize", scheduleSync);
  vv?.[m]("scroll", scheduleSync);
  if (!on && frame) {
    window.cancelAnimationFrame(frame);
    frame = 0;
  }
}

/** A dialog/drawer action bar registers here so toasts rise above it instead of covering its primary button. */
export function useToastClear(ref: { current: HTMLElement | null }) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (footers.size === 0) listen(true);
    footers.add(el);
    syncToastLift();
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(scheduleSync);
    ro?.observe(el);
    const settle = window.setTimeout(syncToastLift, 400); // after the open animation (a transform ResizeObserver cannot see)
    return () => {
      window.clearTimeout(settle);
      footers.delete(el);
      ro?.disconnect();
      if (footers.size === 0) listen(false);
      syncToastLift();
    };
  }, [ref]);
}

const ICON: Record<ToastTone, ReactNode> = {
  ok: <IconCheck size={14} className="text-ok" />,
  block: <IconAlert size={14} className="text-block" />,
  warn: <IconAlert size={14} className="text-warn" />,
  info: <IconInfo size={14} className="text-ai-cyan" />,
};

function ToastView({ t, onDismiss }: { t: ToastItem; onDismiss: (id: number) => void }) {
  const tr = useUiT();
  const [paused, setPaused] = useState(false);
  const left = useRef(t.duration);
  const started = useRef(0);
  useEffect(() => {
    if (paused) return;
    started.current = Date.now();
    const timer = setTimeout(() => onDismiss(t.id), left.current);
    return () => {
      clearTimeout(timer);
      left.current -= Date.now() - started.current;
    };
  }, [paused, t.id, onDismiss]);
  return (
    <div
      role={t.tone === "block" ? "alert" : "status"}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className={cn(m.toastIn, "pointer-events-auto relative flex w-[min(420px,calc(100vw-24px))] items-start gap-3 overflow-hidden rounded-[12px] bg-ink px-4 py-3 text-[13px] text-on-ink shadow-overlay")}
    >
      <span className="mt-0.5 shrink-0">{ICON[t.tone]}</span>
      <div className="min-w-0 flex-1">
        <div className="font-medium leading-5">{t.text}</div>
        {t.description && <div className="mt-0.5 text-[12.5px] leading-[18px] text-on-ink/70">{t.description}</div>}
      </div>
      {t.undo && (
        <button
          type="button"
          onClick={() => {
            t.undo?.();
            onDismiss(t.id);
          }}
          className="shrink-0 rounded-md px-2 py-0.5 text-[13px] font-semibold text-on-ink underline decoration-on-ink/40 underline-offset-2 hover:bg-on-ink/10 touch:min-h-11"
        >
          {tr("toast.undo")}
        </button>
      )}
      {t.action && (
        <button
          type="button"
          onClick={() => {
            t.action?.onClick();
            onDismiss(t.id);
          }}
          className="shrink-0 rounded-md px-2 py-0.5 text-[13px] font-semibold text-on-ink underline decoration-on-ink/40 underline-offset-2 hover:bg-on-ink/10 touch:min-h-11"
        >
          {t.action.label}
        </button>
      )}
      <button type="button" aria-label={tr("toast.dismiss")} onClick={() => onDismiss(t.id)} className="-me-1.5 -mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md text-on-ink/55 hover:bg-on-ink/10 hover:text-on-ink touch:size-11">
        <IconClose size={12} />
      </button>
      {t.undo && <span aria-hidden="true" className={cn(m.toastBar, "absolute inset-x-0 bottom-0 h-0.5 bg-on-ink/35")} style={{ animationDuration: `${t.duration}ms`, animationPlayState: paused ? "paused" : "running" }} />}
    </div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const dismiss = useCallback((id: number) => setToasts((list) => list.filter((x) => x.id !== id)), []);
  const push = useCallback<Push>((text, opts) => {
    const id = Date.now() + Math.random();
    const item: ToastItem = { id, text, description: opts?.description, tone: opts?.tone ?? "ok", action: opts?.action, undo: opts?.undo, duration: opts?.duration ?? (opts?.undo ? 8000 : 4500) };
    setToasts((list) => [...list.slice(-3), item]);
    return id;
  }, []);

  const top = useTopModal();
  const regionRef = useRef<HTMLDivElement>(null);
  // While a modal dialog is open the region lives inside it as a popover: top-layer popovers stack above the dialog's
  // backdrop, and a dialog's descendants are not inert.
  useLayoutEffect(() => {
    const el = regionRef.current;
    if (!top || !el) return;
    try {
      el.showPopover?.();
    } catch {
      /* no popover API (jsdom, old browsers): the region still renders inside the dialog */
    }
    return () => {
      try {
        if (el.isConnected) el.hidePopover?.();
      } catch {
        /* already hidden */
      }
    };
  }, [top]);

  const region = (
    <div
      ref={regionRef}
      aria-live="polite"
      popover={top ? "manual" : undefined}
      className={cn(
        "pointer-events-none fixed inset-x-0 bottom-[max(calc(var(--toast-bottom,5rem)+env(safe-area-inset-bottom)),calc(var(--toast-lift,0px)+0.75rem))] z-[150] flex flex-col items-center gap-2 px-3 md:bottom-[calc(var(--toast-lift,0px)+1.5rem)] md:items-end md:px-6 print:hidden",
        top && "m-0 h-auto w-auto overflow-visible border-0 bg-transparent p-0 top-auto",
      )}
    >
      {toasts.map((t) => (
        <ToastView key={t.id} t={t} onDismiss={dismiss} />
      ))}
    </div>
  );

  return (
    <ToastContext.Provider value={push}>
      {children}
      {top ? createPortal(region, top) : region}
    </ToastContext.Provider>
  );
}
