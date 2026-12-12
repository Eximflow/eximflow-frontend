/**
 * LC-02 / LC-05 AI twin (`document_reading`): read an LC (MT700) or amendment (MT707) from a PDF or scan into the
 * SWIFT text the person reviews before saving. Nothing is saved here.
 */
import { apiErrorFrom } from "@/lib/api/core/errors";
import { mockError, mockResponse } from "@/lib/api/core/mock";
import { callOp, defineMockOp } from "@/lib/api/core/ops";
import type { Schema } from "@/lib/api/core/typed";
import { mockAiFeatures } from "@/lib/api/me/mock";
import { mt700Text, swiftDay } from "./fixtures";

export type SwiftReading = Schema<"SwiftReadingRead">;
export type SwiftKind = Schema<"SwiftKind">;
export type SwiftEvidence = Schema<"SwiftEvidence">;

/** Backend limit (`MAX_BYTES`): 10 MB. */
export const SWIFT_READ_MAX_BYTES = 10 * 2 ** 20;
const ACCEPTED = /\.(pdf|png|jpe?g|tiff?)$/i;

const SAMPLE: Parameters<typeof mt700Text>[0] = {
  number: "HHB/DC/26/11872",
  issueDays: -1,
  expiryDays: 75,
  expiryPlace: "HAMBURG",
  issuingBank: "DEMO HANSA HANDELSBANK AG\nHAMBURG",
  applicant: "NORDSEE GEWUERZ GMBH\nSPEICHERSTADT 4\n20457 HAMBURG",
  amount: "86400,00",
  currency: "EUR",
  tolerance: "05/05",
  availableWith: "ANY BANK BY NEGOTIATION",
  drafts: "AT SIGHT",
  partial: "NOT ALLOWED",
  tranship: "ALLOWED",
  pol: "ANY PORT IN INDIA",
  pod: "HAMBURG, GERMANY",
  latestDays: 55,
  goods: "STEAM STERILISED BLACK PEPPER, 18 MT, CIF HAMBURG",
  docs: [
    "SIGNED COMMERCIAL INVOICE IN TRIPLICATE",
    "FULL SET OF CLEAN ON BOARD OCEAN BILLS OF LADING MADE OUT TO ORDER OF DEMO HANSA HANDELSBANK AG MARKED FREIGHT PREPAID NOTIFY APPLICANT",
    "INSURANCE CERTIFICATE FOR 110 PCT OF CIF VALUE COVERING INSTITUTE CARGO CLAUSES (A)",
    "CERTIFICATE OF ORIGIN ISSUED BY CHAMBER OF COMMERCE",
    "PHYTOSANITARY CERTIFICATE",
  ],
  conditions: ["ALL DOCUMENTS MUST SHOW THIS CREDIT NUMBER", "A DISCREPANCY FEE OF EUR 75.00 WILL BE DEDUCTED FROM PROCEEDS FOR EACH DISCREPANT PRESENTATION"],
  charges: "ALL BANKING CHARGES OUTSIDE GERMANY ARE FOR BENEFICIARY'S ACCOUNT",
  confirmation: "WITHOUT",
};

const RUN_ID = "7d1f6c52-3a4e-4c1b-9d5e-0a8b2f4c6e10";

function mockRead(file: File, kind: SwiftKind): SwiftReading {
  // Same order as the backend: ai switch (409), empty (422), too large (413), type (415).
  const on = mockAiFeatures().features.find((f) => f.key === "document_reading")?.enabled ?? false;
  if (!on) throw mockError(409, "This AI feature is switched off for your workspace.", { code: "ai_feature_disabled", feature: "document_reading" }, "AI is off");
  if (file.size === 0) throw mockError(422, "The file is empty.", { code: "lc_read_unreadable" }, "Unprocessable");
  if (file.size > SWIFT_READ_MAX_BYTES) throw mockError(413, "The file is larger than 10 MB. Split it or compress it and try again.", { limit: SWIFT_READ_MAX_BYTES }, "Too large");
  if (!(ACCEPTED.test(file.name) || /^(application\/pdf|image\/(png|jpeg|tiff))$/.test(file.type))) {
    throw mockError(415, "Upload a PDF, PNG, JPEG or TIFF file.", undefined, "Unsupported media type");
  }
  if (/^eicar/i.test(file.name)) {
    // The virus scan: 422 with problem type `file-rejected` and no details.code (backend FileRejectedError).
    throw apiErrorFrom({ type: "https://eximflow.online/problems/file-rejected", title: "The file was rejected", status: 422, detail: "This file was blocked by the virus scan." });
  }
  if (kind !== "mt700" && kind !== "mt707") throw mockError(422, "Pick a message type: mt700 or mt707.", undefined, "Unprocessable");
  if (kind === "mt700" && /mt707/i.test(file.name)) {
    // The document is an amendment: the backend notes it among the unsure entries as a sentence, not a tag.
    return { ...mt700Reading(), unsure: [":39A:", "message type (the document looks like MT707)"] };
  }
  if (kind === "mt707") {
    return {
      ai_run_id: RUN_ID,
      confidence: 0.91,
      evidence: [
        { tag: "20", page: 1, quote: "HHB/DC/26/11872" },
        { tag: "31E", page: 1, quote: "NEW DATE OF EXPIRY" },
      ],
      message_type: "MT707",
      parsed_ok: true,
      text: `:20:HHB/DC/26/11872\n:26E:01\n:30:${swiftDay(0)}\n:31E:${swiftDay(90)}\n:44C:${swiftDay(70)}`,
      unsure: [],
    };
  }
  return mt700Reading();
}

function mt700Reading(): SwiftReading {
  return {
    ai_run_id: RUN_ID,
    confidence: 0.74,
    evidence: [
      { tag: "20", page: 1, quote: "HHB/DC/26/11872" },
      { tag: "32B", page: 1, quote: "EUR 86.400,00" },
      { tag: "39A", page: 1, quote: "TOLERANCE 5 PCT MORE OR LESS" },
    ],
    message_type: "MT700",
    parsed_ok: true,
    text: mt700Text(SAMPLE),
    unsure: [":39A:"],
  };
}

defineMockOp("read_swift_from_document", async (init) => {
  const file = init.form?.get("file");
  const kind = init.form?.get("kind");
  if (!(file instanceof File)) throw mockError(422, "Choose a file to read.", undefined, "Unprocessable");
  await mockResponse(null);
  return mockRead(file, kind as SwiftKind);
});

/** POST /ai/read-swift (`document_reading`): the SWIFT text to review. Nothing is saved. */
export function readSwiftDocument(file: File, kind: SwiftKind): Promise<SwiftReading> {
  const form = new FormData();
  form.append("file", file, file.name);
  form.append("kind", kind);
  return callOp("read_swift_from_document", { form });
}

/** `":39A:"` and `"39A"` are the same tag. */
export function tagName(tag: string): string {
  return tag.replace(/:/g, "").trim().toUpperCase();
}

/** Tags look like `:39A:`; other `unsure` entries are sentences (the document looks like another message type). */
const TAG = /^:?\d{2}[A-Z]?:?$/;

/** The `unsure` entries that are notes rather than tags, e.g. "message type (the document looks like MT707)". */
export function unsureNotes(reading: Pick<SwiftReading, "unsure">): { found: string | null }[] {
  return reading.unsure.filter((u) => !TAG.test(u.trim())).map((u) => ({ found: /\bMT\d{3}\b/i.exec(u)?.[0].toUpperCase() ?? null }));
}

/** The reading's lines to check: each unsure tag with the text lines it covers in `text` (for the "Check this" list). */
export function unsureLines(reading: Pick<SwiftReading, "text" | "unsure" | "evidence">): { tag: string; line: string | null; evidence: SwiftEvidence[] }[] {
  const lines = reading.text.split("\n");
  return reading.unsure.filter((u) => TAG.test(u.trim())).map((raw) => {
    const tag = tagName(raw);
    const line = lines.find((l) => l.toUpperCase().startsWith(`:${tag}:`)) ?? null;
    return { tag, line, evidence: reading.evidence.filter((e) => tagName(e.tag) === tag) };
  });
}
