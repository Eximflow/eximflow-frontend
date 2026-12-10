import type { Schema } from "@/lib/api/core/typed";

export type DGInfo = Schema<"DGInfoRead">;
export type GeneratedDocument = Schema<"GeneratedDocumentRead">;

/*
 * The dangerous goods declaration (SHP-20, IMDG Code 5.4.1): `get_dg_declaration` / `put_dg_declaration` (If-Match),
 * and the DGD document compose drafts through `generate_document {type: "DGD"}`. `missing` lists what a DGD still
 * needs: header field names (`emergency_contact_phone`) and `lines.<line_no>.technical_name` for n.o.s. lines.
 */
export type DgDeclaration = Schema<"DgDeclarationRead">;
export type DgDeclarationLine = Schema<"DgDeclarationLine">;
export type DgDeclarationStatus = Schema<"DgDeclarationStatus">;
/** A final declaration changes only with `revision_reason` (5+ characters); it goes back to draft. */
export type DgDeclarationWrite = Schema<"DgDeclarationWrite">;

/** Finalizing drafts the DGD document through compose; its approval sends it on. */
export interface DgDeclarationFinalized {
  declaration: DgDeclaration;
  generated: GeneratedDocument;
}
