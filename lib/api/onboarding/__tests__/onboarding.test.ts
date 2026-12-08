import { beforeEach, describe, expect, it } from "vitest";
import { etagFor } from "@/lib/api/core";
import { resetSetupMocks, setMockActor } from "@/lib/api/setup/mock-kit";
import { fails } from "@/lib/api/setup/__tests__/helpers";
import { bankAccountsMock } from "@/lib/api/bank-accounts";
import { integrationsMock } from "@/lib/api/integrations";
import { requiredDocuments } from "@/lib/api/rule-packs";
import { workspaceMock } from "@/lib/api/workspace";
import { canFinish, checklistLeft, currentStep, laneFacts, packsForLanes, pageStatus, progressPct, showChecklist, type TradeLane, onboardingMock as m } from "@/lib/api/onboarding";
import { markMockFirst, resetMockOnboardingToNew } from "@/lib/api/onboarding/mock";

beforeEach(() => {
  resetSetupMocks();
  setMockActor(null);
});

const stateOf = (s: Awaited<ReturnType<typeof m.get>>, key: string) => s.steps.find((x) => x.key === key)!;

describe("onboarding", () => {
  it("AC4 marking needs settings:manage, dismissing doesn't", async () => {
    setMockActor({ role: "viewer" });
    expect((await fails(m.complete("company"))).status).toBe(403);
    expect((await fails(m.skip("bank"))).status).toBe(403);
    expect((await m.dismiss()).checklist.dismissed).toBe(true);
    expect((await m.restore()).checklist.dismissed).toBe(false);
    expect((await m.get()).steps.length).toBe(7);
  });

  it("AC8 mock computes steps from the data and refuses bad marks", async () => {
    let s = await m.get();
    expect(s.steps.map((x) => x.key)).toEqual(["company", "registrations", "bank", "team", "data_import", "channels", "trade_lanes"]);
    expect(s.steps.filter((x) => x.required).map((x) => x.key)).toEqual(["company"]);
    expect(s).toMatchObject({ total: 7, finished: true });
    expect(showChecklist(s)).toBe(true);
    expect(checklistLeft(s)).toBe(1);
    markMockFirst("first_shipment");
    expect(showChecklist(await m.get())).toBe(false);

    // a workspace that has only its company: everything else is pending, the data decides
    resetMockOnboardingToNew();
    for (const a of (await bankAccountsMock.list()).items) await bankAccountsMock.archive(a.id, etagFor(a.version));
    await integrationsMock.disconnect("gmail");
    await integrationsMock.disconnect("whatsapp");
    s = await m.get();
    expect(stateOf(s, "bank")).toMatchObject({ state: "pending", data_ready: false, mark: null });
    expect(stateOf(s, "bank").missing).toEqual([{ code: "bank", message: "add the bank account buyers pay into" }]);
    expect(currentStep(s)).toBe("bank");
    expect(pageStatus(s, "company")).toBe("done");
    expect(canFinish(s)).toBe(true);

    // refusals
    const required = await fails(m.skip("company"));
    expect(required).toMatchObject({ status: 409, code: "onboarding_step_required" });
    const incomplete = await fails(m.complete("bank"));
    expect(incomplete).toMatchObject({ status: 409, code: "onboarding_step_incomplete" });
    expect(incomplete.problem.details).toMatchObject({ step: "bank", missing: ["bank"] });

    // skip, then add the data: the data wins
    s = await m.skip("bank");
    expect(stateOf(s, "bank")).toMatchObject({ state: "skipped", mark: "skipped" });
    expect(s.skipped).toBe(1);
    await bankAccountsMock.create({ label: "Main", bank_name: "Banco Itaú", account_holder: "Meridian Exports Ltda", country: "BR", currency: "BRL", account_number: "1234567890" });
    s = await m.get();
    expect(stateOf(s, "bank")).toMatchObject({ state: "done", data_ready: true });
    s = await m.complete("bank");
    expect(stateOf(s, "bank")).toMatchObject({ state: "done", mark: "completed" });
    expect(progressPct(s)).toBe(Math.round(((s.done + s.skipped) / 7) * 100));

    // dismissal and the fresh reset
    expect((await m.dismiss()).checklist.dismissed).toBe(true);
    expect(showChecklist(await m.get())).toBe(false);
    resetMockOnboardingToNew();
    s = await m.get();
    expect(s.checklist.dismissed).toBe(false);
    expect(stateOf(s, "bank").mark).toBeNull();
  });

  it("turns lanes into rule facts and packs to enable", async () => {
    const home = (await workspaceMock.get()).country;
    const lanes: TradeLane[] = [
      { product_category: "chemicals", hs_prefix: "29", destination_country: "DE", incoterm: "CIF", transport_mode: "sea" },
      { product_category: "chemicals", hs_prefix: "29", destination_country: "US", incoterm: "FOB", transport_mode: "sea" },
      { product_category: "food", hs_prefix: "0909", destination_country: "AE", incoterm: "CFR", transport_mode: "sea" },
    ];
    expect(packsForLanes(lanes, home, ["EU", "US", "AE", "VN"])).toEqual(["AE", "EU", "US"]);
    const facts = laneFacts(lanes[0], home);
    expect(facts).toMatchObject({ origin_country: "IN", destination_country: "DE", hs_codes: ["290000"], product_categories: ["chemicals"] });
    expect(requiredDocuments(facts, []).length).toBe(0);
  });
});
