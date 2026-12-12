/** Owed by the government (HOM-04): every shape comes from openapi.json. */
import type { Schema } from "@/lib/api/core/typed";

export type GovernmentOwed = Schema<"GovernmentOwed">;
export type GovernmentOwedLine = Schema<"GovernmentOwedLine">;
export type GovernmentOwedGroup = Schema<"GovernmentOwedGroup">;
export type GovernmentOwedBlock = Schema<"GovernmentOwedBlock">;
export type GovernmentOwedOldest = Schema<"GovernmentOwedOldest">;
export type GovernmentProgrammeKind = GovernmentOwedGroup["programme_kind"];
