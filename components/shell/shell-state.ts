"use client";

/**
 * Shell UI state that persists per person on this device: sidebar collapse, recents, assist panel.
 * Not shared, not synced: this is convenience state only (CLAUDE.md: browser storage for conveniences).
 */
import { createStore, mergeObject } from "./store";

export interface Recent {
  href: string;
  /** Literal title, e.g. "EXP-0418 · Demo Chemie Handel GmbH" or a nav label key (`nav.shipments`). */
  label: string;
  /** i18n key when the label is a nav entry. */
  labelKey?: string;
  kind: "page" | "record";
  at: number;
}

export interface ShellState {
  /** null = automatic (icons from 900–1279 px, full from 1280 px). */
  sidebarCollapsed: boolean | null;
  /** Settings group expanded in the sidebar. */
  settingsOpen: boolean;
  assistOpen: boolean;
  assistTab: string;
  recents: Recent[];
}

export const shellStore = createStore<ShellState>(
  "ef.shell",
  { sidebarCollapsed: null, settingsOpen: false, assistOpen: false, assistTab: "purser", recents: [] },
  { merge: mergeObject },
);

export const useShellState = () => shellStore.use();

export function patchShell(patch: Partial<ShellState> | ((s: ShellState) => Partial<ShellState>)): void {
  shellStore.set((s) => ({ ...s, ...(typeof patch === "function" ? patch(s) : patch) }));
}

const MAX_RECENTS = 8;

export function pushRecent(r: Omit<Recent, "at">): void {
  shellStore.set((s) => ({
    ...s,
    recents: [{ ...r, at: Date.now() }, ...s.recents.filter((x) => x.href !== r.href)].slice(0, MAX_RECENTS),
  }));
}
