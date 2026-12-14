"use client";

// SH-01 top bar (56 px, glass): breadcrumbs, record lookup, ⌘K, approvals counter, notifications, Ask Purser, help, user menu.
import Link from "next/link";
import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { useAiEnabled } from "./ai-state";
import { Breadcrumbs } from "./breadcrumbs";
import { LogoMark } from "./logo";
import { HelpMenu } from "./help-menu";
import { ShellIcon } from "./nav-icons";
import { RecordLookup } from "./record-lookup";
import { useShell } from "./shell-context";
import { Keys } from "./shortcuts";
import { useShellSession as useSession } from "./session";
import { useCounts } from "./use-counts";
import { UserMenu } from "./user-menu";
import { useT } from "./i18n";

function useScrolled(): boolean {
  const [s, setS] = useState(false);
  useEffect(() => {
    const on = () => setS(window.scrollY > 2);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return s;
}

const iconBtn = "hit flex size-8 shrink-0 items-center justify-center rounded-control text-ink-3 transition-colors hover:bg-hover hover:text-ink max-shell:size-11 pointer-coarse:size-11";

export function ApprovalsCounter() {
  const t = useT("shell");
  const n = useCounts().approvals ?? 0;
  return (
    <Link
      href="/approvals"
      aria-label={`${n} ${t("topbar.waitingLabel")} — ${t("nav.approvals")}`}
      className={cn(
        "hit group flex h-8 shrink-0 items-center gap-2 rounded-full ps-1 pe-2.5 text-[12.5px] font-medium transition-colors max-shell:h-11 max-shell:pe-1.5 pointer-coarse:h-11",
        n > 0 ? "text-ink hover:bg-hover" : "text-ink-3 hover:bg-hover hover:text-ink",
      )}
    >
      <span className={cn("flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-[11.5px] font-semibold tabular-nums", n > 0 ? "bg-ai text-white" : "bg-subtle text-ink-4 ring-1 ring-inset ring-line")}>
        {n > 0 ? n : <ShellIcon name="check" size={12} />}
      </span>
      <span className="max-wide:hidden"> {t("topbar.waitingLabel")}</span>
    </Link>
  );
}

function Bell() {
  const t = useT("shell");
  const shell = useShell();
  const n = useCounts().notifications ?? 0;
  return (
    <button type="button" onClick={shell.openNotifications} aria-label={n ? t("topbar.notificationsUnread", { count: n }) : t("topbar.notifications")} className={iconBtn} aria-haspopup="dialog">
      <ShellIcon name="bell" size={17} />
      {n > 0 && (
        <span aria-hidden="true" className="absolute end-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-action px-1 text-[9.5px] font-semibold tabular-nums text-on-action ring-2 ring-canvas max-shell:end-2 max-shell:top-2">
          {n > 9 ? "9+" : n}
        </span>
      )}
    </button>
  );
}

function AskPurser() {
  const t = useT("shell");
  const shell = useShell();
  return (
    <button
      type="button"
      onClick={() => shell.toggleAssist("purser")}
      aria-keyshortcuts="Meta+J"
      className="hit press group flex h-8 shrink-0 items-center gap-2 rounded-control border border-line bg-panel/70 ps-2 pe-2.5 pointer-coarse:h-11 text-[12.5px] font-medium text-ink-2 transition-colors hover:border-ink-6 hover:text-ink"
    >
      <span aria-hidden="true" className="size-3.5 rounded-[4px] bg-gradient-to-br from-ai-cyan via-ai-blue to-ai-coral" />
      <span>{t("topbar.askPurser")}</span>
      <Keys keys="mod+j" className="max-wide:hidden" />
    </button>
  );
}

export function TopBar() {
  const t = useT("shell");
  const shell = useShell();
  const ai = useAiEnabled();
  const session = useSession();
  const scrolled = useScrolled();
  return (
    <header
      data-scrolled={scrolled || undefined}
      className={cn(
        "sticky top-0 z-40 flex h-14 shrink-0 items-center gap-2 bg-canvas/75 px-3 backdrop-blur-xl backdrop-saturate-150 transition-[box-shadow] duration-200 max-shell:pt-[env(safe-area-inset-top)] max-shell:h-[calc(56px+env(safe-area-inset-top))] shell:gap-3 shell:pe-3 shell:ps-1",
        scrolled && "shadow-[0_1px_0_var(--color-line)]",
      )}
    >
      {/* Phone: brand + workspace */}
      <button type="button" onClick={() => shell.open("workspaces")} className="flex min-h-11 min-w-0 items-center gap-2 rounded-control pe-1.5 shell:hidden" aria-label={t("workspace.label", { name: session.workspace.name })}>
        <LogoMark id="tb" width={30} height={20} />
        <span className="min-w-0 truncate text-[14px] font-semibold text-ink">{session.workspace.name}</span>
        <ShellIcon name="chevronDown" size={14} className="shrink-0 text-ink-4" />
      </button>
      <Breadcrumbs className="flex-1 max-shell:hidden" />
      <div className="flex-1 shell:hidden" />
      <div className="flex shrink-0 items-center gap-2 shell:gap-1.5">
        <RecordLookup />
        <button type="button" onClick={() => shell.openPalette()} aria-label={t("topbar.search")} className={cn(iconBtn, "shell:hidden")}>
          <ShellIcon name="search" size={18} />
        </button>
        <ApprovalsCounter />
        <Bell />
        {ai && (
          <span className="max-shell:hidden">
            <AskPurser />
          </span>
        )}
        <HelpMenu />
        <span className="max-shell:hidden">
          <WorkspaceMarkSpacer />
        </span>
        <UserMenu />
      </div>
    </header>
  );
}

/** A hairline between the tools and the avatar on desktop. */
function WorkspaceMarkSpacer() {
  return <span aria-hidden="true" className="mx-0.5 block h-5 w-px bg-line" />;
}

