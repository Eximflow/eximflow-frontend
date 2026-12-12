import { beforeEach, describe, expect, it } from "vitest";
import { rowsFixture } from "@/lib/api/operations/fixtures";
import { iso6346CheckDigit, shipmentBundles, transitDays } from "../fixtures";
import { addDays, filterShipments, groupShipments, sumMoney, visibleGroups, weekStart } from "../logic";
import { resetShipmentsMock, shipmentsApi } from "..";

describe("fixtures", () => {
  const bundles = shipmentBundles();
  const byRef = new Map(bundles.map((b) => [b.detail.ref, b.detail]));

  it("has the design's 38 active shipments with unique refs", () => {
    expect(bundles).toHaveLength(38);
    expect(byRef.size).toBe(38);
  });

  it("resolves every shipment Operations links to, with the same customer, route and cargo", () => {
    for (const row of rowsFixture()) {
      const d = byRef.get(row.ref);
      expect(d, row.ref).toBeDefined();
      expect(d!.customer).toBe(row.customer);
      expect(d!.cargo).toBe(row.cargo);
      expect([d!.pol, d!.pod]).toEqual([row.pol, row.pod]);
      expect(d!.stage_label).toBe(row.stage_label);
      expect(d!.next_deadline.label).toBe(row.next_deadline.label);
    }
  });

  it("keeps list counts consistent with each file's documents", () => {
    for (const b of bundles) {
      expect(b.detail.docs.total).toBe(b.requirements.groups.reduce((n, g) => n + g.docs.length, 0));
      expect(b.detail.docs.done).toBe(b.requirements.verified);
    }
  });

  it("links the EXP-0409 BL draft mismatch to its document", () => {
    const bl = bundles.find((b) => b.detail.ref === "EXP-0409")!.requirements.groups.flatMap((g) => g.docs).find((d) => d.key === "bl");
    expect(bl).toMatchObject({ status: "mismatch", document_id: "doc-bl-0409" });
  });

  it("puts the DG declaration cut-off for EXP-0418 at risk, about 14h out", () => {
    const b = bundles.find((x) => x.detail.ref === "EXP-0418")!;
    const dg = b.steps.find((s) => s.key === "dg")!;
    expect(dg.state).toBe("risk");
    const h = (Date.parse(dg.at) - Date.now()) / 3_600_000;
    expect(h).toBeGreaterThan(13.9);
    expect(h).toBeLessThan(14.3);
  });

  it("generates valid ISO 6346 container numbers", () => {
    expect(iso6346CheckDigit("CSQU305438")).toBe(3);
    for (const b of bundles) for (const c of b.detail.containers) expect(Number(c.number.at(-1))).toBe(iso6346CheckDigit(c.number.slice(0, 10)));
  });

  it("estimates a sensible transit", () => {
    expect(transitDays("INNSA", "DEHAM")).toBeGreaterThan(18);
    expect(transitDays("INMUN", "AEJEA")).toBeLessThan(8);
  });
});

describe("logic", () => {
  const rows = shipmentBundles().map((b) => b.detail);

  it("filters by saved view, cargo, port and search", () => {
    expect(filterShipments(rows, { view: "attention" }, "PK").every((r) => r.risk !== "on_track")).toBe(true);
    expect(filterShipments(rows, { view: "dg" }, "PK").map((r) => r.ref).sort()).toEqual(["EXP-0393", "EXP-0398", "EXP-0418"]);
    expect(filterShipments(rows, { view: "mine" }, "PK").every((r) => r.owner.initials === "PK")).toBe(true);
    expect(filterShipments(rows, { cargo: "Pharma" }, "PK").every((r) => r.cargo_class === "Pharma")).toBe(true);
    expect(filterShipments(rows, { port: "KRPUS" }, "PK").every((r) => r.pod === "KRPUS")).toBe(true);
    expect(filterShipments(rows, { q: "crankshaft" }, "PK").map((r) => r.ref)).toEqual(["EXP-0421"]);
  });

  it("groups by stage in lifecycle order, with counts, sums and empty groups", () => {
    const groups = groupShipments(rows.filter((r) => r.stage === "at_sea"), "stage");
    expect(groups.map((g) => g.key)).toEqual(["planning", "booking", "docs", "customs", "at_sea", "arrived", "payment"]);
    expect(groups.find((g) => g.key === "at_sea")!.count).toBe(14);
    expect(visibleGroups(groups, false).map((g) => g.key)).toEqual(["at_sea"]);
    expect(visibleGroups(groups, true)).toHaveLength(7);
  });

  it("groups by risk and customer", () => {
    const risk = groupShipments(rows, "risk");
    expect(risk.map((g) => [g.key, g.count])).toEqual([["blocking", 3], ["watch", 6], ["on_track", 29]]);
    const cust = groupShipments(rows, "customer");
    expect(cust.reduce((n, g) => n + g.count, 0)).toBe(38);
    expect(cust.find((g) => g.key === "Demo Chemie Handel GmbH")!.count).toBe(2);
  });

  it("sums money exactly", () => {
    expect(sumMoney([{ amount: "0.1000", currency: "USD" }, { amount: "0.2000", currency: "USD" }])).toEqual({ amount: "0.3000", currency: "USD" });
    expect(sumMoney([{ amount: "96400.0000", currency: "USD" }, { amount: "5.5", currency: "USD" }, { amount: "9", currency: "EUR" }]).amount).toBe("96405.5000");
  });

  it("finds the Monday of a week", () => {
    expect(weekStart("2026-12-01")).toBe("2026-11-30");
    expect(weekStart("2026-12-06")).toBe("2026-11-30");
    expect(weekStart("2026-11-30")).toBe("2026-11-30");
    expect(addDays("2026-11-30", 7)).toBe("2026-12-07");
  });
});

describe("mock adapter", () => {
  beforeEach(() => {
    resetShipmentsMock();
    window.localStorage.clear();
  });

  it("lists with saved-view counts and totals", async () => {
    const res = await shipmentsApi.list({ view: "all" }, "stage");
    expect(res.total).toBe(38);
    expect(res.totals).toEqual({ active: 38, attention: 9, at_sea: 14 });
    expect(res.views.find((v) => v.key === "at_sea")!.count).toBe(14);
  });

  it("persists the view preference", async () => {
    const pref = { layout: "board" as const, group_by: "risk" as const, show_empty: true, saved_views: [{ id: "x", label: "Pharma", filters: { cargo: "Pharma" } }] };
    await shipmentsApi.savePreference(pref);
    expect(await shipmentsApi.preference()).toEqual(pref);
    expect(JSON.parse(window.localStorage.getItem("eximflow:view-pref:shipments")!)).toEqual(pref);
    const list = await shipmentsApi.list({}, "stage");
    expect(list.views.at(-1)).toMatchObject({ key: "custom:x", label: "Pharma", custom: true });
  });

  it("creates a shipment that can be opened", async () => {
    const s = await shipmentsApi.create({ customer: "Demo Nordtex GmbH", cargo: "Cotton yarn", cargo_class: "Textiles", pol: "INNSA", pod: "DEHAM", incoterm: "FOB", payment_terms: "CAD", value: { amount: "50000", currency: "USD" } });
    expect(s.ref).toBe("EXP-0430");
    expect(s.stage).toBe("planning");
    const d = await shipmentsApi.get("EXP-0430");
    expect(d.customer).toBe("Demo Nordtex GmbH");
    expect((await shipmentsApi.list({}, "stage")).total).toBe(39);
  });

  it("404s on an unknown shipment", async () => {
    await expect(shipmentsApi.get("EXP-9999")).rejects.toMatchObject({ status: 404 });
  });

  it("drafts a buyer update as an approval instead of sending", async () => {
    const before = (await shipmentsApi.get("EXP-0402")).approvals.length;
    const r = await shipmentsApi.shareWithBuyer("EXP-0402");
    expect(r.approval_id).toBeTruthy();
    expect((await shipmentsApi.get("EXP-0402")).approvals).toHaveLength(before + 1);
  });

  it("cross-check reports the EXP-0409 mismatch with its document", async () => {
    const r = await shipmentsApi.runCrossCheck("EXP-0409");
    expect(r.mismatches).toBe(2);
    expect(r.document_id).toBe("doc-bl-0409");
    expect((await shipmentsApi.get("EXP-0409")).last_check).toMatchObject({ mismatches: 2 });
    expect((await shipmentsApi.runCrossCheck("EXP-0402")).mismatches).toBe(0);
  });

  it("doc pack turns our to-do documents into drafts awaiting approval", async () => {
    await shipmentsApi.generateDocPack("EXP-0425");
    const docs = (await shipmentsApi.requirements("EXP-0425")).groups.flatMap((g) => g.docs).filter((d) => d.owner === "Us");
    expect(docs.every((d) => d.status !== "todo")).toBe(true);
    expect((await shipmentsApi.get("EXP-0425")).approvals[0].title).toBe("Doc pack for EXP-0425");
  });

  it("completes a task", async () => {
    const [t] = (await shipmentsApi.tasks("EXP-0418")).filter((x) => !x.done);
    await shipmentsApi.setTaskDone("EXP-0418", t.id, true);
    expect((await shipmentsApi.tasks("EXP-0418")).find((x) => x.id === t.id)!.done).toBe(true);
  });

  it("lists calendar events inside a range, in time order", async () => {
    const from = new Date(Date.now() - 7 * 86_400_000).toISOString();
    const to = new Date(Date.now() + 7 * 86_400_000).toISOString();
    const { events } = await shipmentsApi.events({}, from, to);
    expect(events.length).toBeGreaterThan(0);
    expect(events.every((e) => e.at >= from && e.at <= to)).toBe(true);
    expect(events.map((e) => Date.parse(e.at))).toEqual([...events.map((e) => Date.parse(e.at))].sort((a, b) => a - b));
    expect(events.some((e) => e.ref === "EXP-0418" && e.label === "DG declaration cut-off")).toBe(true);
    const only = await shipmentsApi.events({ q: "EXP-0418" }, from, to);
    expect(only.events.every((e) => e.ref === "EXP-0418")).toBe(true);
  });
});
