"use client";

/**
 * Focus layout: full-screen work surfaces without the sidebar (document review and editor, packing-list
 * builder, import wizard, onboarding). The frame keeps ⌘K, shortcuts, the offline banner and session expiry;
 * a screen adds the slim bar itself:
 *
 *   <FocusBar title="Packing list · EXP-0418" save={{ status: "saved", at: savedAt }} doneHref="/shipments/EXP-0418" />
 */
import "./shell.css";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { formatRelative } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { CommandPalette } from "./command-palette";
import { LogoMark } from "./logo";
import { ShellIcon } from "./nav-icons";
import { PwaRegistrar } from "./pwa";
import { ShellActions } from "./shell-actions";
import { ShellContextProvider, useShell } from "./shell-context";
import { ShortcutsDialog } from "./shortcuts-dialog";
import { Keys, useShortcut, useShortcutListener } from "./shortcuts";
import { ConnectionBanner, UnsavedWorkKeeper } from "./system-banners";
import { HoldGate } from "./hold-gate";
import { useT } from "./i18n";

export type SaveState =
  | { status: "idle" }
  | { status: "dirty" }
  | { status: "saving" }
  | { status: "saved"; at: string | number | Date }
  | { status: "error"; retry?: () => void };

function SaveIndicator({ save }: { save: SaveState }) {
  const t = useT("shell");
  const now = useNow(1000);
  const text =
    save.status === "saving"
      ? t("focus.saving")
      : save.status === "dirty"
        ? t("focus.unsaved")
        : save.status === "saved"
          ? Math.max(0, now - new Date(save.at).getTime()) < 5000
            ? t("focus.savedJustNow", { seconds: Math.max(1, Math.round((now - new Date(save.at).getTime()) / 1000)) })
            : t("focus.saved", { when: formatRelative(save.at, now) })
          : save.status === "error"
            ? t("focus.error")
            : "";
  if (!text) return null;
  return (
    <span role="status" aria-live="polite" className={cn("inline-flex items-center gap-1.5 text-[12.5px]", save.status === "error" ? "text-block-ink" : "text-ink-4")}>
      {save.status === "saving" ? (
        <span aria-hidden="true" className="size-3 animate-spin rounded-full border-[1.5px] border-ink-5 border-t-transparent" />
      ) : save.status === "saved" ? (
        <ShellIcon name="check" size={13} className="text-ok" />
      ) : save.status === "dirty" ? (
        <span aria-hidden="true" className="size-1.5 rounded-full bg-warn" />
      ) : null}
      {text}
      {save.status === "error" && save.retry && (
        <button type="button" onClick={save.retry} className="font-medium text-action hover:underline">
          {t("common.retry")}
        </button>
      )}
    </span>
  );
}

/** The slim focus bar: title, save state ("Saved 2 s ago") and Done (Esc twice or ⌘↵ in the screen). */
export function FocusBar({
  title,
  subtitle,
  save,
  doneHref,
  onDone,
  doneLabel,
  actions,
  className,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  save?: SaveState;
  doneHref?: string;
  onDone?: () => void;
  doneLabel?: string;
  actions?: ReactNode;
  className?: string;
}) {
  const t = useT("shell");
  const router = useRouter();
  const done = () => (onDone ? onDone() : doneHref ? router.push(doneHref) : router.back());
  useShortcut({ id: "focus-done", keys: "mod+shift+enter", group: "records", label: t("focus.doneShortcut"), allowInInput: true, run: done });
  return (
    <header
      className={cn(
        "sticky top-0 z-40 flex h-12 shrink-0 items-center gap-3 border-b border-line bg-panel/85 px-3 backdrop-blur-xl backdrop-saturate-150 max-md:h-14 max-md:pt-[env(safe-area-inset-top)] md:px-4",
        className,
      )}
    >
      {doneHref ? (
        <Link href={doneHref} aria-label={t("focus.back")} className="flex size-8 shrink-0 items-center justify-center rounded-control text-ink-3 hover:bg-hover hover:text-ink touch:size-11">
          <ShellIcon name="arrowLeft" size={16} />
        </Link>
      ) : (
        <Link href="/" aria-label={t("brand.home")} className="shrink-0">
          <LogoMark id="fb" width={26} height={17} />
        </Link>
      )}
      <div className="flex min-w-0 flex-1 items-baseline gap-2.5">
        <h1 className="m-0 truncate text-[14.5px] font-semibold text-ink">{title}</h1>
        {subtitle && <span className="truncate text-[12.5px] text-ink-4 max-md:hidden">{subtitle}</span>}
      </div>
      {save && <SaveIndicator save={save} />}
      {actions}
      <button type="button" onClick={done} className="press hit-y inline-flex h-8 shrink-0 items-center gap-2 rounded-control bg-ink px-3.5 text-[13px] font-medium text-on-ink hover:bg-navy max-md:h-9 max-md:px-4">
        {doneLabel ?? t("focus.done")}
        <Keys keys="mod+shift+enter" className="opacity-70 max-md:hidden [&_kbd]:border-white/25 [&_kbd]:bg-white/10 [&_kbd]:text-white [&_kbd]:shadow-none" />
      </button>
    </header>
  );
}

function Chrome({ children }: { children: ReactNode }) {
  const shell = useShell();
  useShortcutListener();
  return (
    <>
      <ShellActions focus />
      <ConnectionBanner top="edge" />
      {children}
      {shell.surface === "palette" && <CommandPalette />}
      <ShortcutsDialog />
      <UnsavedWorkKeeper />
      <PwaRegistrar />
    </>
  );
}

export function FocusShell({ children }: { children: ReactNode }) {
  return (
    <ShellContextProvider focus>
      <HoldGate>
        <Chrome>{children}</Chrome>
      </HoldGate>
    </ShellContextProvider>
  );
}
