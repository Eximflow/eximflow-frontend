"use client";

import { useT } from "@/lib/i18n";
import type { DriveProvider } from "@/lib/api/drives/types";

/** Drive copy lives in the `settings` catalogue under `drives.*`. */
export const useDriveT = () => useT("settings");
export type DriveT = ReturnType<typeof useDriveT>;

/** Provider names are brand names: the same in every language. */
export const PROVIDER_NAMES: Record<DriveProvider, string> = { google_drive: "Google Drive", onedrive: "OneDrive", dropbox: "Dropbox" };
