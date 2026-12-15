"use client";

import dynamic from "next/dynamic";

/**
 * ST-04 for EximFlow's holds on every layout (#268): the app shell, focus surfaces (onboarding, where a new sign-up
 * lands) and print. While `/me.workspace_hold` is set, nothing else mounts: no page, no sidebar, top bar, nav counts
 * or AI reads (a held workspace answers them 403). The screen brings its own frame and workspace drawer, so it works
 * in a layout without the shell.
 */
import type { ReactNode } from "react";
import { isAppHold } from "@/lib/api/me/workspace-access";
import { useShellSession } from "./session";
import { ShellContextProvider } from "./shell-context";
import { WorkspaceHeld } from "./states";

const WorkspacesDrawer = dynamic(() => import("./mobile-nav").then((m) => m.WorkspacesDrawer));

export function HoldGate({ children }: { children: ReactNode }) {
  const hold = useShellSession().workspace.hold;
  if (!isAppHold(hold)) return <>{children}</>;
  return (
    <ShellContextProvider>
      <main id="main" tabIndex={-1} className="flex min-h-dvh items-center justify-center bg-canvas outline-none">
        <WorkspaceHeld hold={hold} />
      </main>
      <WorkspacesDrawer />
    </ShellContextProvider>
  );
}
