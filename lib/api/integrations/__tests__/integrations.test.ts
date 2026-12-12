import { beforeEach, describe, expect, it } from "vitest";
import { resetSetupMocks, setMockActor } from "@/lib/api/setup/mock-kit";
import { fails } from "@/lib/api/setup/__tests__/helpers";
import { CATALOGUE, hasEmail, integrationsMock as m, minutesSince, providerState, sendFromAddresses, stateTone } from "@/lib/api/integrations";

beforeEach(() => resetSetupMocks());

describe("integrations", () => {
  it("summarises provider states", async () => {
    const i = await m.list();
    const by = Object.fromEntries(i.providers.map((p) => [p.provider, providerState(p)]));
    expect(by).toEqual({ gmail: "needs_attention", outlook: "not_connected", whatsapp: "connected" });
    expect(stateTone("needs_attention")).toBe("block");
    expect(sendFromAddresses(i).map((a) => a.address)).toEqual(["exports@demo-exports.example", "docs@demo-exports.example", "+91 22 4000 1800"]);
    expect(hasEmail(i)).toBe(false);
    expect(minutesSince(new Date(Date.now() - 4 * 60_000).toISOString())).toBe(4);
    expect(CATALOGUE.find((c) => c.key === "tally")?.href).toBe("/integrations/tally");
  });
  it("connects through the provider, then sync activates", async () => {
    const start = await m.connect("outlook");
    expect(start.status).toBe("pending");
    expect(start.redirect_url).toContain("connected=outlook");
    expect(providerState((await m.list()).providers.find((p) => p.provider === "outlook")!)).toBe("connecting");
    const after = await m.sync("outlook");
    const outlook = after.providers.find((p) => p.provider === "outlook")!;
    expect(outlook).toMatchObject({ connected: true });
    expect(outlook.connections[0].account_address).toBe("accounts@demo-exports.example");
    expect(hasEmail(after)).toBe(true);
  });
  it("disconnects every live connection; needs integrations:manage", async () => {
    await m.disconnect("gmail");
    expect(providerState((await m.list()).providers.find((p) => p.provider === "gmail")!)).toBe("not_connected");
    expect((await fails(m.disconnect("gmail"))).code).toBe("not_connected");
    setMockActor({ role: "sales" });
    expect((await fails(m.connect("gmail"))).status).toBe(403);
  });
});
