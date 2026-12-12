import type { Schema } from "@/lib/api/core/typed";

/** The keys of the contract's `AttachmentRef`, sorted: the shape every send mock must answer (#551). */
export const ATTACHMENT_KEYS: (keyof Schema<"AttachmentRef">)[] = ["document_id", "document_type_code", "filename", "out_of_date"];
