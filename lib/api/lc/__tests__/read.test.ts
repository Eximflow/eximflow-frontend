import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { ApiError } from "@/lib/api/core/errors";
import { resetMockGates, setMockWorkspaceAi } from "@/lib/api/me";
import { setCurrentDemo } from "@/lib/auth/demo";
import { parseMt700, parseMt707 } from "../mt700";
import { readSwiftDocument, SWIFT_READ_MAX_BYTES, tagName, unsureLines, unsureNotes, type SwiftKind } from "../read";

const pdf = (name = "lc.pdf", bytes: BlobPart[] = ["%PDF-1.4"]) => new File(bytes, name, { type: "application/pdf" });

async function fails(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (err) {
    if (err instanceof ApiError) return err;
    throw err;
  }
  throw new Error("expected the call to fail");
}

beforeEach(() => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  resetMockGates();
  setCurrentDemo(null);
  setApiMode(null);
});

describe("readSwiftDocument (LC-02, LC-05; AC1)", () => {
  it("reads an LC into MT700 text the parser accepts, with the lines to check and where they were read", async () => {
    const r = await readSwiftDocument(pdf(), "mt700");
    expect(r.message_type).toBe("MT700");
    expect(r.parsed_ok).toBe(true);
    expect(parseMt700(r.text).lc_number).toBe("HHB/DC/26/11872");
    const [check] = unsureLines(r);
    expect(check.tag).toBe("39A");
    expect(check.line).toMatch(/^:39A:/);
    expect(check.evidence[0]).toMatchObject({ page: 1, quote: expect.any(String) });
  });

  it("reads an amendment into MT707 text", async () => {
    const r = await readSwiftDocument(pdf(), "mt707");
    expect(r.message_type).toBe("MT707");
    expect(parseMt707(r.text).number).toBe(1);
    expect(r.unsure).toEqual([]);
  });

  it("matches tags with or without colons", () => {
    expect(tagName(":39a:")).toBe("39A");
    expect(unsureLines({ text: ":20:X", unsure: ["99Z"], evidence: [] })[0]).toEqual({ tag: "99Z", line: null, evidence: [] });
  });
});

describe("what the backend refuses, the mock refuses (AC3)", () => {
  it("413 over 10 MB", async () => {
    const big = pdf("big.pdf", [new Uint8Array(SWIFT_READ_MAX_BYTES + 1)]);
    expect((await fails(readSwiftDocument(big, "mt700"))).status).toBe(413);
  });

  it("415 for other file types", async () => {
    expect((await fails(readSwiftDocument(new File(["x"], "lc.docx", { type: "application/msword" }), "mt700"))).status).toBe(415);
  });

  it("422 for an empty file", async () => {
    expect((await fails(readSwiftDocument(new File([], "lc.pdf", { type: "application/pdf" }), "mt700"))).status).toBe(422);
  });

  it("409 ai_feature_disabled while document reading is off", async () => {
    setMockWorkspaceAi(false);
    const err = await fails(readSwiftDocument(pdf(), "mt700"));
    expect(err.status).toBe(409);
    expect(err.problem.details?.code).toBe("ai_feature_disabled");
  });

  it("422 with problem type file-rejected for the virus scan", async () => {
    const err = await fails(readSwiftDocument(pdf("eicar.pdf"), "mt700"));
    expect(err.status).toBe(422);
    expect(err.problem.type).toMatch(/\/file-rejected$/);
  });

  it("422 for an unknown kind", async () => {
    expect((await fails(readSwiftDocument(pdf(), "mt999" as SwiftKind))).status).toBe(422);
  });
});

describe("unsure entries", () => {
  it("only tags become lines to check; sentences become notes", () => {
    const r = { text: ":39A:X", evidence: [], unsure: [":39A:", "46A", "message type (the document looks like MT707)"] };
    expect(unsureLines(r).map((l) => l.tag)).toEqual(["39A", "46A"]);
    expect(unsureNotes(r)).toEqual([{ found: "MT707" }]);
  });

  it("reads an MT700 that is really an amendment with the sentence in unsure", async () => {
    const r = await readSwiftDocument(pdf("mt707-scan.pdf"), "mt700");
    expect(unsureNotes(r)).toEqual([{ found: "MT707" }]);
  });
});
