import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApiError, etagFor, setApiMode } from "@/lib/api/core";
import { setRiskMockActor } from "@/lib/api/risk";
import { resetShareLinksMock, shareLinksApi, DEMO_SHARE_TOKENS } from "@/lib/api/share-links";
import { PARTIES, SHIPMENTS } from "@/lib/api/risk/mock/world";
import { EXTERNAL_USER_IDS, portalsApi, resetPortalsMock, setPortalMockViewer } from "../index";
import { PORTAL_MOCK_SCENARIOS, PORTAL_MOCK_WORKSPACES } from "../mock/state";
import { setPortalWorkspace, workspacesFrom } from "../portal-workspace";

async function fails(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof ApiError) return e;
    throw e;
  }
  throw new Error("expected the call to fail");
}

const access = { mode: "all_for_party" as const, shipment_ids: [], purchase_order_ids: [] };

beforeEach(() => {
  resetShareLinksMock();
  resetPortalsMock();
  setRiskMockActor(null);
  setApiMode("mock");
});
afterEach(() => {
  setApiMode(null);
  setRiskMockActor(null);
  setPortalMockViewer(null);
});

describe("outside accounts (workspace)", () => {
  it("owners list and invite; others can't; duplicates and wrong roles refused", async () => {
    const list = await portalsApi.listExternalUsers({});
    expect(list.items.some((u) => u.archived_at)).toBe(false);
    expect(list.items.find((u) => u.id === EXTERNAL_USER_IDS.cha)?.pending_uploads).toBe(1);
    const invited = await portalsApi.createExternalUser({ email: "Ops@Blueharbour-Logistics.example", name: "Arun Pillai", kind: "forwarder", party_id: PARTIES.blueharbour.id, access }, { idempotencyKey: "i1" });
    expect(invited).toMatchObject({ status: "invited", email: "ops@blueharbour-logistics.example" });
    expect((await fails(portalsApi.createExternalUser({ email: "ops@blueharbour-logistics.example", name: "x", kind: "forwarder", party_id: PARTIES.blueharbour.id, access }))).code).toBe("duplicate_email");
    expect((await fails(portalsApi.createExternalUser({ email: "z@z.example", name: "x", kind: "buyer", party_id: PARTIES.blueharbour.id, access }))).fieldErrors.party_id).toBeDefined();
    setRiskMockActor("demo_ops");
    expect((await fails(portalsApi.listExternalUsers({}))).kind).toBe("forbidden");
  });

  it("suspend, reactivate, resend; archive is blocked while uploads wait for review", async () => {
    const cha = await portalsApi.getExternalUser(EXTERNAL_USER_IDS.cha);
    const dep = await fails(portalsApi.archiveExternalUser(cha.id, { ifMatch: etagFor(cha.version) }));
    expect(dep.kind).toBe("has_dependents");
    const suspended = await portalsApi.updateExternalUser(cha.id, { status: "suspended" }, { ifMatch: etagFor(cha.version) });
    expect(suspended.status).toBe("suspended");
    expect((await fails(portalsApi.updateExternalUser(cha.id, { name: "x" }, { ifMatch: etagFor(cha.version) }))).kind).toBe("precondition_failed");
    const invited = await portalsApi.getExternalUser(EXTERNAL_USER_IDS.chaAe);
    expect((await fails(portalsApi.updateExternalUser(invited.id, { status: "active" }, { ifMatch: etagFor(invited.version) }))).kind).toBe("validation");
    const resent = await portalsApi.resendInvite(invited.id);
    expect(resent.version).toBe(invited.version + 1);
    expect((await fails(portalsApi.resendInvite(EXTERNAL_USER_IDS.buyer))).code).toBe("not_invited");
  });

  it("reviewing an upload: reason to reject, once only; accepting adds it to the shipment", async () => {
    const pending = (await portalsApi.listUploads({ status: "received_pending_review" })).items;
    expect(pending).toHaveLength(1);
    expect((await fails(portalsApi.reviewUpload(pending[0].id, { decision: "reject", note: "bad" }))).kind).toBe("validation");
    setRiskMockActor("demo_viewer");
    expect((await fails(portalsApi.reviewUpload(pending[0].id, { decision: "accept" }))).kind).toBe("forbidden");
    setRiskMockActor(null);
    const ok = await portalsApi.reviewUpload(pending[0].id, { decision: "accept" });
    expect(ok.status).toBe("accepted");
    expect((await fails(portalsApi.reviewUpload(pending[0].id, { decision: "accept" }))).code).toBe("already_reviewed");
    const cha = await portalsApi.getExternalUser(EXTERNAL_USER_IDS.cha);
    await portalsApi.archiveExternalUser(cha.id, { ifMatch: etagFor(cha.version) });
  });
});

describe("the portal (outside person)", () => {
  it("a forwarder sees only its company's shipments; others are 404", async () => {
    setPortalMockViewer("forwarder");
    const me = await portalsApi.me();
    expect(me).toMatchObject({ user: { kind: "forwarder" }, party: { name: PARTIES.blueharbour.name }, capabilities: { orders: false } });
    const list = await portalsApi.listShipments({});
    expect(list.items.map((s) => s.ref).sort()).toEqual(["EXP-2026-0388", "EXP-2026-0399", "EXP-2026-0418", "EXP-2026-0421"]);
    expect(list.items.every((s) => s.buyer_po_ref === null)).toBe(true);
    expect((await fails(portalsApi.getShipment(SHIPMENTS[0].id))).kind).toBe("not_found");
    expect((await fails(portalsApi.listOrders())).kind).toBe("forbidden");
    const d = await portalsApi.getShipment(SHIPMENTS[1].id);
    expect(d.documents.every((doc) => doc.type_label !== "Commercial invoice")).toBe(true);
    expect(d.requests.find((r) => r.kind === "booking_confirmation")?.state).toBe("done");
  });

  it("selected access limits a forwarder to the picked shipments", async () => {
    setPortalMockViewer(EXTERNAL_USER_IDS.forwarderDe);
    expect((await portalsApi.listShipments({})).items.map((s) => s.ref)).toEqual(["EXP-2026-0412"]);
  });

  it("suspended and revoked accounts are refused", async () => {
    // The API's codes (backend app/core/portal.py): paused and removed accounts both read "access paused".
    setPortalMockViewer(EXTERNAL_USER_IDS.supplierPe);
    expect((await fails(portalsApi.me())).code).toBe("portal_access_suspended");
    setPortalMockViewer(EXTERNAL_USER_IDS.archived);
    const removed = await fails(portalsApi.me());
    expect(removed.code).toBe("portal_access_suspended");
    expect(removed.status).toBe(403);
  });

  it("demo scenarios: no portal access, and a choice between two companies (#95)", async () => {
    window.history.pushState({}, "", "/portal");
    setPortalMockViewer(PORTAL_MOCK_SCENARIOS.notInvited);
    expect((await fails(portalsApi.me())).code).toBe("portal_not_invited");

    setPortalMockViewer(PORTAL_MOCK_SCENARIOS.severalWorkspaces);
    const choose = await fails(portalsApi.me());
    expect(choose.status).toBe(409);
    expect(choose.code).toBe("portal_workspace_required");
    expect(workspacesFrom(choose.problem.details)).toEqual(PORTAL_MOCK_WORKSPACES.map((w) => ({ id: w.id, name: w.name })));
    try {
      setPortalWorkspace(PORTAL_MOCK_WORKSPACES[1].id);
      const me = await portalsApi.me();
      expect(me.workspace.name).toBe("Nordhafen Handel (demo)");
      expect(me.user.id).toBe(EXTERNAL_USER_IDS.forwarderDe);
      expect((await portalsApi.listShipments({})).items.map((x) => x.ref)).toEqual(["EXP-2026-0412"]);
      setPortalWorkspace(PORTAL_MOCK_WORKSPACES[0].id);
      expect((await portalsApi.me()).workspace.name).toBe("Meridian Exports (demo)");
      setPortalWorkspace("0190f0d4-9300-7000-9000-0000000000ff");
      expect((await fails(portalsApi.me())).code).toBe("portal_not_invited");
    } finally {
      setPortalWorkspace(null);
    }
  });

  it("an invited person becomes active on first visit", async () => {
    setPortalMockViewer(EXTERNAL_USER_IDS.chaAe);
    await portalsApi.me();
    setPortalMockViewer(null);
    expect((await portalsApi.getExternalUser(EXTERNAL_USER_IDS.chaAe)).status).toBe("active");
  });

  it("a CHA uploads (pending review, idempotent) and a wrong kind is refused", async () => {
    setPortalMockViewer("cha");
    const s = SHIPMENTS[1];
    const up = await portalsApi.uploadShipmentDocument(s.id, { kind: "shipping_bill", file: { name: "SB 7741023.pdf", size: 120_000, type: "application/pdf" } }, { idempotencyKey: "u1" });
    expect(up.status).toBe("received_pending_review");
    const again = await portalsApi.uploadShipmentDocument(s.id, { kind: "shipping_bill", file: { name: "SB 7741023.pdf", size: 120_000, type: "application/pdf" } }, { idempotencyKey: "u1" });
    expect(again.id).toBe(up.id);
    expect((await fails(portalsApi.uploadShipmentDocument(s.id, { kind: "bl_draft", file: { name: "x.pdf", size: 1, type: "application/pdf" } }))).fieldErrors.kind).toBeDefined();
    expect((await fails(portalsApi.uploadShipmentDocument(SHIPMENTS[4].id, { kind: "checklist", file: { name: "x.pdf", size: 1, type: "application/pdf" } }))).code).toBe("shipment_closed");
    const d = await portalsApi.getShipment(s.id);
    expect(d.requests.find((r) => r.kind === "shipping_bill")?.state).toBe("pending_review");
  });

  it("a forwarder's milestone reaches the buyer's share link", async () => {
    setPortalMockViewer("forwarder");
    const s = SHIPMENTS[1];
    const at = new Date(Date.now() - 3_600_000).toISOString();
    const before = await portalsApi.getShipment(s.id);
    const gateIn = before.milestones.find((m) => m.code === "GATE_IN");
    const body = gateIn?.actual_at ? { code: "GATE_IN" as const, actual_at: at, note: "Corrected to terminal time" } : { code: "GATE_IN" as const, actual_at: at };
    const ms = await portalsApi.recordMilestone(s.id, body);
    expect(ms.find((m) => m.code === "GATE_IN")).toMatchObject({ recorded_by: PARTIES.blueharbour.name });
    expect((await fails(portalsApi.recordMilestone(s.id, { code: "CUSTOMS_CLEARED", actual_at: at }))).fieldErrors.code).toBeDefined();
    expect((await fails(portalsApi.recordMilestone(s.id, { code: "SAILED", actual_at: new Date(Date.now() + 86_400_000).toISOString() }))).fieldErrors.actual_at).toBeDefined();

    const created = await shareLinksApi.create({ subject_type: "shipment", shipment_id: s.id, recipient_name: "Al Noor", expires_at: new Date(Date.now() + 86_400_000).toISOString() });
    const view = await shareLinksApi.publicView(created.token);
    expect(view.shipment.milestones.find((m) => m.code === "GATE_IN")?.actual_at).toBe(at);
    expect(DEMO_SHARE_TOKENS.shipment).toHaveLength(32);
  });

  it("a buyer sees orders and invoices with balances; its own shipments with PO refs", async () => {
    setPortalMockViewer("buyer");
    const orders = await portalsApi.listOrders();
    expect(orders.items[0].ref).toBe("SO-2026-0342");
    const invoices = await portalsApi.listInvoices();
    expect(invoices.items.find((i) => i.number === "INV-2026-0331")).toMatchObject({ status: "overdue", balance: { amount: "54300.00", currency: "USD" } });
    const ships = await portalsApi.listShipments({});
    expect(ships.items.map((s) => s.buyer_po_ref)).toEqual(["RW-PO-88213"]);
    expect((await fails(portalsApi.recordMilestone(ships.items[0].id, { code: "DELIVERED", actual_at: new Date().toISOString() }))).kind).toBe("validation");
  });

  it("a supplier accepts a PO, uploads the CoA, then reports cargo ready", async () => {
    setPortalMockViewer("supplier");
    const pos = await portalsApi.listPurchaseOrders();
    expect(pos.items[0].status).toBe("sent");
    const po = pos.items[0];
    expect(po.total).toEqual({ amount: "275200.00", currency: "CNY" });
    expect((await fails(portalsApi.reportCargoReady(po.id, { ready_on: "2026-12-20" }, { ifMatch: etagFor(po.version) }))).code).toBe("not_acknowledged");
    expect((await fails(portalsApi.acknowledgePurchaseOrder(po.id, { decision: "accept", promised_date: "2020-01-01" }, { ifMatch: etagFor(po.version) }))).kind).toBe("validation");
    const late = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10);
    const acked = await portalsApi.acknowledgePurchaseOrder(po.id, { decision: "accept", promised_date: late }, { ifMatch: etagFor(po.version) });
    expect(acked).toMatchObject({ status: "acknowledged", promised_late: true });
    expect((await fails(portalsApi.acknowledgePurchaseOrder(po.id, { decision: "accept", promised_date: late }, { ifMatch: etagFor(acked.version) }))).code).toBe("not_open");
    const ready = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
    expect((await fails(portalsApi.reportCargoReady(po.id, { ready_on: ready }, { ifMatch: etagFor(acked.version) }))).code).toBe("coa_required");
    const coa = await portalsApi.uploadPurchaseOrderDocument(po.id, { kind: "coa", file: { name: "COA.pdf", size: 1000, type: "application/pdf" } });
    expect(coa.status).toBe("received_pending_review");
    const done = await portalsApi.reportCargoReady(po.id, { ready_on: ready, packages: 400 }, { ifMatch: etagFor(acked.version) });
    expect(done).toMatchObject({ status: "cargo_ready", packages: 400 });
    expect(done.uploads).toHaveLength(1);
  });

  it("a supplier can decline with a reason; other companies' POs are 404", async () => {
    setPortalMockViewer("supplier");
    const po = (await portalsApi.listPurchaseOrders()).items[0];
    const declined = await portalsApi.acknowledgePurchaseOrder(po.id, { decision: "decline", reason: "Plant shutdown for maintenance until January." }, { ifMatch: etagFor(po.version) });
    expect(declined.status).toBe("declined");
    expect((await fails(portalsApi.getPurchaseOrder("0190f0d4-9200-7000-9000-000000000005"))).kind).toBe("not_found");
  });
});
