"use client";

import { useSyncExternalStore } from "react";

/**
 * Open modal `<dialog>`s in opening order. A modal dialog lives in the browser's top layer and makes the rest of the
 * page inert, so anything that must stay visible and clickable above it (the toast region) has to render *inside* the
 * top-most one.
 */
let stack: HTMLDialogElement[] = [];
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

/** Call right after `showModal()`. */
export function pushModal(el: HTMLDialogElement): void {
  if (stack.includes(el)) return;
  stack = [...stack, el];
  emit();
}

/** Call right after `close()` and when a dialog unmounts while open. Ignores an element not in the stack. */
export function popModal(el: HTMLDialogElement): void {
  if (!stack.includes(el)) return;
  stack = stack.filter((x) => x !== el);
  emit();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

const top = () => stack[stack.length - 1] ?? null;

/** The top-most open modal dialog, or `null`. */
export function useTopModal(): HTMLDialogElement | null {
  return useSyncExternalStore(subscribe, top, () => null);
}
