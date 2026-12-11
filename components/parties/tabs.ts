/** The record's tabs as URL segments (`/parties/{id}/bank` → `?tab=bank`). Server-safe (no client code). */
export const PARTY_TAB_SEGMENTS = ["overview", "contacts", "addresses", "bank", "terms", "commission", "documents", "activity", "money", "files", "messages", "screenings", "history"] as const;
