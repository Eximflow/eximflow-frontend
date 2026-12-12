import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { callOp } from "@/lib/api/core/ops";
import { etagFor } from "@/lib/api/core/etag";
import { setCurrentDemo } from "@/lib/auth/demo";
import { SHIPMENT_IDS, PARTIES } from "@/lib/api/shipment-ops/fixtures";
import { ATTACHMENT_KEYS } from "@/lib/api/documents/__tests__/attachment-keys";
import { cutoffsRead, opsOf, resetShipmentOps } from "@/lib/api/shipment-ops/state";
import { apiError } from "@/lib/api/shipment-ops/__tests__/helpers";
import { resetSiMock, shippingInstructionsApi } from "../index";

const S = SHIPMENT_IDS;

beforeEach(() => {
  resetShipmentOps();
  resetSiMock();
  setApiMode("mock");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
});

describe("shipping instructions mock", () => {
  it("reads the pre-filled draft with the drafted document", async () => {
    const si = await shippingInstructionsApi.get(S.s0418);
    expect(si).toMatchObject({ status: "drafted", version: 1, booking_number: "62184097", edited_fields: [] });
    expect(si.document_id).toBeTruthy();
    expect((await shippingInstructionsApi.get(S.s0415)).status).toBe("sent");
  });

  it("saves corrections with the SI's version; a stale one is a 412", async () => {
    const si = await shippingInstructionsApi.get(S.s0418);
    const r = await shippingInstructionsApi.save(S.s0418, { also_notify: "Demo Hamburg Customs Brokers GmbH" }, { ifMatch: etagFor(si.version) });
    expect(r.data).toMatchObject({ version: 2, status: "draft", edited_fields: ["also_notify"] });
    expect(r.etag).toBe(etagFor(2));
    expect((await apiError(shippingInstructionsApi.save(S.s0418, { also_notify: "x" }, { ifMatch: etagFor(1) }))).kind).toBe("precondition_failed");
    expect((await apiError(shippingInstructionsApi.save(S.s0418, { consignee: "" }))).fieldErrors.consignee).toBeTruthy();
  });

  it("send checks: drafted document, then first contact needs confirming; queued with an undo window", async () => {
    expect((await apiError(shippingInstructionsApi.send(S.s0421, {}))).code).toBe("si_not_drafted");
    const doc = await shippingInstructionsApi.draft(S.s0421);
    expect(doc).toMatchObject({ document_type_code: "SI", status: "proposed", approval_status: "pending" });
    const first = await apiError(shippingInstructionsApi.send(S.s0421, {}));
    expect(first.code).toBe("first_contact_unconfirmed");
    expect(first.problem.details?.contacts).toEqual([{ id: PARTIES.atlas.contacts[0].id, name: "Carlos Ortega" }]);
    const msg = await shippingInstructionsApi.send(S.s0421, { confirm_first_contact: true });
    expect(msg).toMatchObject({ status: "queued", channel: "email", party_name: "Demo Atlas Freight Forwarding LLC", subject: "Shipping instructions: EXP-0421" });
    expect(new Date(msg.undo_until!).getTime()).toBeGreaterThan(Date.now());
    expect(msg.attachments[0].document_id).toBe(doc.document_id);
    expect((await shippingInstructionsApi.get(S.s0421)).status).toBe("sent");
  });

  it("a contact with the channel's address is needed; WhatsApp works for a WhatsApp-only contact", async () => {
    expect((await apiError(shippingInstructionsApi.send(S.s0415, { channel: "email" }))).code).toBe("no_forwarder_contact");
    expect((await shippingInstructionsApi.send(S.s0415, { channel: "whatsapp" })).channel).toBe("whatsapp");
  });

  it("a scheduled send, the wrong document, and contacts of another party", async () => {
    const send_at = new Date(Date.now() + 3_600_000).toISOString();
    expect((await shippingInstructionsApi.send(S.s0418, { send_at })).status).toBe("scheduled");
    expect((await apiError(shippingInstructionsApi.send(S.s0418, { document_id: "other" }))).code).toBe("si_document_wrong");
    expect((await apiError(shippingInstructionsApi.send(S.s0418, { contact_ids: [PARTIES.atlas.contacts[0].id] }))).status).toBe(422);
  });

  it("sending marks the SI cut-off done", async () => {
    expect(cutoffsRead(S.s0418).find((c) => c.kind === "si")?.done).toBe(false);
    await shippingInstructionsApi.send(S.s0418, {});
    expect(cutoffsRead(S.s0418).find((c) => c.kind === "si")?.done).toBe(true);
  });

  it("needs approvals:decide to send (the send is the approval)", async () => {
    setCurrentDemo("demo_viewer");
    expect((await apiError(shippingInstructionsApi.send(S.s0418, {}))).kind).toBe("forbidden");
  });

  it("is behind the typed operations: send and SI/DGD drafts through generate_document", async () => {
    const doc = await callOp("generate_document", { body: { type: "SI", shipment_id: S.s0421, ai_assist: false } });
    expect(doc.document_type_code).toBe("SI");
    const msg = await callOp("send_shipping_instructions", { path: { shipment_id: S.s0418 }, body: { channel: "email", confirm_first_contact: false } });
    expect(msg.status).toBe("queued");
  });
});

describe("send-time out-of-date attachment (#551)", () => {
  it("flags the SI only when its generated document is issued, current and out of date", async () => {
    const rec = [...opsOf(S.s0418).documents].reverse().find((x) => x.type === "SI")!;
    expect((await shippingInstructionsApi.send(S.s0418, {})).attachments[0].out_of_date).toBe(false);
    Object.assign(rec, { out_of_date: true }); // still a draft: a reissue does not act on it
    expect((await shippingInstructionsApi.send(S.s0418, {})).attachments[0].out_of_date).toBe(false);
    Object.assign(rec, { status: "issued" });
    const msg = await shippingInstructionsApi.send(S.s0418, {});
    expect(msg.attachments[0].out_of_date).toBe(true);
    expect(Object.keys(msg.attachments[0]).sort()).toEqual(ATTACHMENT_KEYS);
  });
});
