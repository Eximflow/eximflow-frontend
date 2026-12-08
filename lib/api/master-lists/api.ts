import type { Schema } from "@/lib/api/core/typed";

/** The workspace's own list entries on top of the standard reference lists (SET-10, P1). */
export type MasterListKind = Schema<"MasterListKind">;
/** The server's singular kind on an entry (`unit | package_type | place`); the URL kind is `MasterListKind`. */
export type EntryKind = Schema<"EntryKind">;

export type UnitKind = Schema<"UnitKind">;
export type PortFunction = Schema<"PortFunction">;

/** What a custom place is: places that are not in UN/LOCODE but goods move through. */
export type PlaceKind = Schema<"PlaceKind">;

/** One custom entry, as the server sends it. The fields of the other kinds stay null; decimals are strings. */
export type MasterEntry = Schema<"MasterEntryRead">;
export type MasterEntryInput = Schema<"MasterEntryCreate">;
export type MasterEntryPatch = Schema<"MasterEntryUpdate">;

export interface MasterListsApi {
  list(kind: MasterListKind, query?: { include_archived?: boolean }): Promise<{ items: MasterEntry[]; next_cursor: string | null }>;
  create(kind: MasterListKind, body: MasterEntryInput, opts?: { idempotencyKey?: string }): Promise<MasterEntry>;
  update(kind: MasterListKind, id: string, body: MasterEntryPatch, ifMatch: string): Promise<MasterEntry>;
  archive(kind: MasterListKind, id: string, ifMatch: string): Promise<void>;
  restore(kind: MasterListKind, id: string): Promise<MasterEntry>;
}
