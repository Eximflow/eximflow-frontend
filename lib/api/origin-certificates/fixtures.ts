/** Demo certifying bodies for mock mode: the shared parties demo has none, and the issuing-body picker searches this role. */
export interface IssuingBody {
  id: string;
  name: string;
  country: string | null;
}

export const DEMO_ISSUING_BODIES: IssuingBody[] = [
  { id: "00000000-0000-4000-8000-0000000c0001", name: "Gujarat Chamber of Commerce and Industry", country: "IN" },
  { id: "00000000-0000-4000-8000-0000000c0002", name: "Export Inspection Council of India", country: "IN" },
];

export const demoIssuingBodyName = (id: string | null | undefined) => DEMO_ISSUING_BODIES.find((b) => b.id === id)?.name ?? null;
