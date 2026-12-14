import { expect, it, vi } from "vitest";
import { useShipmentFacts } from "@/lib/api/shipment-ops/facts";
import { callOp } from "@/lib/api/core/ops";
import { getApiMode } from "@/lib/api/core/config";
import { useQuery } from "@tanstack/react-query";
vi.mock("@/lib/api/core/ops", async orig => ({...await orig<object>(), callOp: vi.fn()}));
vi.mock("@/lib/api/core/config", async orig => ({...await orig<object>(), getApiMode: vi.fn()}));
vi.mock("@tanstack/react-query", async orig => ({...await orig<object>(), useQuery: vi.fn()}));
it.each([null, "direct"])("HTTP-073 selects contacts with shipment forwarder %s", async direct => {
  vi.mocked(getApiMode).mockReturnValue("http");
  vi.mocked(callOp).mockImplementation((async (op: string, {path}: {path: {party_id:string}}) => {
    if(op==="get_shipment") return {forwarder_id:direct,current_booking:{forwarder_id:"booking"},tracks:{ops:{}},milestones:[]};
    if(op==="get_party") return {id:path.party_id};
    if(op==="list_contacts") return [{email:path.party_id+"@example.test"}];
    throw Error(op);
  }) as unknown as typeof callOp);
  useShipmentFacts("id");
  const {queryFn} = vi.mocked(useQuery).mock.calls.at(-1)![0];
  if (typeof queryFn !== "function") throw Error("missing query");
  const facts = await queryFn({} as never);
  expect(facts).toMatchObject({forwarder:{id:direct??"booking",contacts:[{email:(direct??"booking")+"@example.test"}]}});
});
