"use client";

/**
 * Package types for pickers and packing checks: the standard UN/ECE Rec 21 list plus the workspace's own live
 * package types from Settings → Lists (custom package types, BE #894). The standard list is global and cached
 * for ever; the custom entries are per workspace and follow edits made in SET-10.
 */
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { callOp, opKey } from "@/lib/api/core";
import { usePermission } from "@/lib/permissions";
import type { MasterEntry } from "./api";
import { masterListKeys, useMasterList } from "./hooks";
import { masterListsApi } from "./index";
import { packageCodeTooLong } from "./logic";

export interface PackageTypeChoice {
  code: string;
  name: string;
  source: "standard" | "custom";
  /** A custom entry that was archived: still valid on a record that holds it, never offered for a new pick. */
  archived: boolean;
  /** A custom entry whose code is longer than a record can hold (older entries): listed, not usable. */
  tooLong: boolean;
}

/** Choices for a picker: the workspace's live package types first, then the standard ones; the standard entry wins a clash. */
export function packageTypeChoices(standard: readonly { code: string; name: string }[], custom: readonly MasterEntry[], keep?: string | null): PackageTypeChoice[] {
  const std = new Set(standard.map((p) => p.code));
  const own: PackageTypeChoice[] = [];
  for (const e of custom) {
    if (std.has(e.code) || own.some((o) => o.code === e.code)) continue;
    // An archived entry shows only on the record that still holds it.
    if (e.archived_at && e.code !== keep) continue;
    own.push({ code: e.code, name: e.name, source: "custom", archived: !!e.archived_at, tooLong: packageCodeTooLong(e.code) });
  }
  own.sort((a, b) => Number(a.archived) - Number(b.archived) || a.code.localeCompare(b.code));
  return [...own, ...standard.map((p): PackageTypeChoice => ({ code: p.code, name: p.name, source: "standard", archived: false, tooLong: false }))];
}

/**
 * Codes a packing may hold: the standard types, the workspace's live custom ones that fit a record, and any code the
 * packing already stores (an archived custom type stays valid on the record that uses it).
 */
export function packageReference(standard: readonly { code: string; name: string }[], custom: readonly MasterEntry[], stored: readonly string[]): { code: string; name: string }[] {
  const list: { code: string; name: string }[] = [...standard];
  const known = (code: string) => list.some((p) => p.code === code);
  for (const e of custom) if (!e.archived_at && !packageCodeTooLong(e.code) && !known(e.code)) list.push({ code: e.code, name: e.name });
  for (const c of stored) if (c && !known(c)) list.push({ code: c, name: custom.find((e) => e.code === c)?.name ?? c });
  return list;
}

/** What a custom package type brings to a new packing: its empty weight and outer size (the backend fills them in on save). */
export interface PackageTypeFacts {
  code: string;
  name: string;
  tare_kg: string | null;
  length_cm: string | null;
  width_cm: string | null;
  height_cm: string | null;
}

/** The facts of a live custom package type, or null for a standard, archived or unknown code. */
export function packageTypeFacts(entries: readonly MasterEntry[], code: string | null | undefined): PackageTypeFacts | null {
  if (!code) return null;
  const e = entries.find((x) => x.code === code && !x.archived_at);
  if (!e) return null;
  return { code: e.code, name: e.name, tare_kg: e.tare_kg ?? null, length_cm: e.length_cm ?? null, width_cm: e.width_cm ?? null, height_cm: e.height_cm ?? null };
}

/**
 * The picker's source. A person who can't read master lists (the call answers 403) gets the standard list only;
 * this never fails.
 */
export function usePackageTypeOptions(keep?: string | null) {
  // The standard list: the same query (key and options) as `usePackageTypes` in lib/api/reference, so the cache is shared.
  const standard = useQuery({
    queryKey: opKey("list_package_types"),
    queryFn: ({ signal }) => callOp("list_package_types", { signal }),
    staleTime: Infinity,
    gcTime: Infinity,
  });
  const live = useMasterList("package_types");
  const canSeeArchived = usePermission("records:archived");
  const archived = useQuery({
    queryKey: masterListKeys.list("package_types", { include_archived: true }),
    queryFn: () => masterListsApi().list("package_types", { include_archived: true }),
    select: (p) => p.items,
    enabled: canSeeArchived,
  });
  const custom = useMemo<MasterEntry[]>(() => {
    const byId = new Map<string, MasterEntry>();
    for (const e of [...(archived.data ?? []), ...(live.data ?? [])]) byId.set(e.id, e);
    return [...byId.values()];
  }, [live.data, archived.data]);
  const standardList = useMemo(() => standard.data ?? [], [standard.data]);
  const choices = useMemo(() => packageTypeChoices(standardList, custom, keep), [standardList, custom, keep]);
  return { choices, custom, standard: standardList, loading: standard.isLoading, facts: (code: string | null | undefined) => packageTypeFacts(custom, code) };
}
