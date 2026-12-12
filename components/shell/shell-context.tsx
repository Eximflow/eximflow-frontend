"use client";

/**
 * The shell's surfaces and their controls, for any screen:
 *
 *   const shell = useShell();
 *   shell.openPalette();          // ⌘K
 *   shell.openNotifications();
 *   shell.openAssist("comments"); // ⌘J opens on Purser
 *   useBreadcrumb("EXP-0418 · Demo Chemie");   // names the last crumb in the top bar
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { patchShell, shellStore } from "./shell-state";

export type Surface = "palette" | "notifications" | "shortcuts" | "workspaces" | "support" | null;

interface ShellCtx {
  surface: Surface;
  paletteQuery: string;
  open: (s: Exclude<Surface, null>) => void;
  close: () => void;
  openPalette: (query?: string) => void;
  openNotifications: () => void;
  openShortcuts: () => void;
  openAssist: (tab?: string) => void;
  toggleAssist: (tab?: string) => void;
  closeAssist: () => void;
  crumb: string | null;
  setCrumb: (label: string | null) => void;
  /** True inside the (focus) layout: no sidebar or top bar. */
  focus: boolean;
}

const noop = () => {};
const Ctx = createContext<ShellCtx>({
  surface: null,
  paletteQuery: "",
  open: noop,
  close: noop,
  openPalette: noop,
  openNotifications: noop,
  openShortcuts: noop,
  openAssist: noop,
  toggleAssist: noop,
  closeAssist: noop,
  crumb: null,
  setCrumb: noop,
  focus: false,
});

export function useShell(): ShellCtx {
  return useContext(Ctx);
}

export function ShellContextProvider({ children, focus = false }: { children: ReactNode; focus?: boolean }) {
  const [surface, setSurface] = useState<Surface>(null);
  const [paletteQuery, setPaletteQuery] = useState("");
  const [crumb, setCrumb] = useState<string | null>(null);

  const open = useCallback((s: Exclude<Surface, null>) => setSurface(s), []);
  const close = useCallback(() => setSurface(null), []);
  const openPalette = useCallback((query = "") => {
    setPaletteQuery(query);
    setSurface("palette");
  }, []);
  const openNotifications = useCallback(() => setSurface("notifications"), []);
  const openShortcuts = useCallback(() => setSurface("shortcuts"), []);
  const openAssist = useCallback((tab?: string) => patchShell((s) => ({ assistOpen: true, assistTab: tab ?? s.assistTab })), []);
  const closeAssist = useCallback(() => patchShell({ assistOpen: false }), []);
  const toggleAssist = useCallback((tab?: string) => {
    const s = shellStore.get();
    if (s.assistOpen && (!tab || tab === s.assistTab)) patchShell({ assistOpen: false });
    else patchShell({ assistOpen: true, assistTab: tab ?? s.assistTab });
  }, []);

  const value = useMemo<ShellCtx>(
    () => ({ surface, paletteQuery, open, close, openPalette, openNotifications, openShortcuts, openAssist, toggleAssist, closeAssist, crumb, setCrumb, focus }),
    [surface, paletteQuery, open, close, openPalette, openNotifications, openShortcuts, openAssist, toggleAssist, closeAssist, crumb, focus],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Name the current record in the top bar's breadcrumbs ("EXP-0418 · Demo Chemie"). Cleared on unmount. */
export function useBreadcrumb(label: string | null | undefined): void {
  const { setCrumb } = useShell();
  useEffect(() => {
    if (!label) return;
    setCrumb(label);
    return () => setCrumb(null);
  }, [label, setCrumb]);
}
