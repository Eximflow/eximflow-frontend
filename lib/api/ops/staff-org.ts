/**
 * Entering and leaving the platform console with Clerk. The ops API needs the staff organisation active; the
 * customer API picks the workspace from the token's organisation (no tenant header), and Clerk syncs the active
 * organisation across tabs. So: remember the organisation the person was in before /ops switched it (this tab's
 * sessionStorage), and "Open the app" switches back to it, drops every cached query and reloads the app from `/`.
 * Without a remembered organisation the person picks a workspace (sign-in's continue step).
 */

export const PREVIOUS_ORG_KEY = "ef_ops_previous_org";
/** Where a person without a remembered workspace goes: sign-in's continue step activates one of theirs. */
export const WORKSPACE_PICKER_PATH = "/sign-in?continue=1&next=%2F";

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/** Before switching to the staff organisation: keep the one the person is in (null = none active). */
export function rememberPreviousOrg(orgId: string | null | undefined, staffOrgId: string): void {
  if (!orgId || orgId === staffOrgId) return;
  storage()?.setItem(PREVIOUS_ORG_KEY, orgId);
}

export function previousOrg(): string | null {
  return storage()?.getItem(PREVIOUS_ORG_KEY) || null;
}

export interface LeaveConsoleDeps {
  /** Clerk's `setActive({ organization })` (null clears the active organisation). */
  setActiveOrg: (organization: string | null) => Promise<unknown>;
  /** Drop every cached query (staff-org data must not show in a customer workspace). */
  clearCache: () => void;
  /** A full navigation, so the app starts again under the restored organisation. */
  navigate: (url: string) => void;
}

/** "Open the app": restore the previous organisation (or none → workspace picker), clear the cache, reload. */
export async function leaveConsole(deps: LeaveConsoleDeps): Promise<void> {
  const prev = previousOrg();
  storage()?.removeItem(PREVIOUS_ORG_KEY);
  try {
    await deps.setActiveOrg(prev);
  } catch {
    // the picker sorts it out
    deps.clearCache();
    deps.navigate(WORKSPACE_PICKER_PATH);
    return;
  }
  deps.clearCache();
  deps.navigate(prev ? "/" : WORKSPACE_PICKER_PATH);
}
