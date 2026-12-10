"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useIdempotencyKey } from "@/lib/api/core/mutations";
import { callOp } from "@/lib/api/core/ops";
import { getApiMode } from "@/lib/api/core/config";
import { DEMO_ISSUING_BODIES, type IssuingBody } from "./fixtures";
import { originCertificatesApi } from "./http";
import { originCertificateKeys } from "./keys";
import type { OriginCertificate, OriginCertificateCreate, OriginCertificateUpdate, OriginTransitionBody } from "./types";

export function useOriginCertificates(shipmentId: string) {
  return useQuery({ queryKey: originCertificateKeys.list(shipmentId), queryFn: ({ signal }) => originCertificatesApi.list(shipmentId, signal), enabled: !!shipmentId });
}

/** The pack's forms for this shipment's countries; `data` is `[]` when the pack lists none (show a free "Form name"). */
export function useOriginForms(shipmentId: string, enabled = true) {
  return useQuery({ queryKey: originCertificateKeys.forms(shipmentId), queryFn: ({ signal }) => originCertificatesApi.forms(shipmentId, {}, signal), enabled: enabled && !!shipmentId, staleTime: 5 * 60_000 });
}

export function useCreateOriginCertificate(shipmentId: string) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: OriginCertificateCreate) => originCertificatesApi.create(shipmentId, body, idem.key()),
    onSuccess: () => {
      idem.reset();
      return qc.invalidateQueries({ queryKey: originCertificateKeys.list(shipmentId) });
    },
  });
}

export function useUpdateOriginCertificate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ cert, body }: { cert: OriginCertificate; body: OriginCertificateUpdate }) => originCertificatesApi.update(cert, body),
    onSuccess: (c) => qc.invalidateQueries({ queryKey: originCertificateKeys.list(c.shipment_id) }),
  });
}

export function useTransitionOriginCertificate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ cert, body }: { cert: OriginCertificate; body: OriginTransitionBody }) => originCertificatesApi.transition(cert, body),
    onSuccess: (c) => qc.invalidateQueries({ queryKey: originCertificateKeys.list(c.shipment_id) }),
  });
}

/** Parties with the role certifying_body matching the search (the party list filtered by role; mock mode adds the demo bodies). */
export function useIssuingBodies(q: string, enabled = true) {
  return useQuery<IssuingBody[]>({
    queryKey: ["parties", "origin-issuing-bodies", getApiMode(), q],
    enabled,
    staleTime: 60_000,
    placeholderData: (prev) => prev,
    queryFn: async ({ signal }): Promise<IssuingBody[]> => {
      const page = await callOp("list_parties", { query: { role: "certifying_body", q: q || undefined, limit: 20 }, signal });
      const real = ("items" in page ? page.items : []).map((p) => ({ id: p.id, name: p.display_name ?? p.legal_name, country: p.country ?? null }));
      if (getApiMode() !== "mock") return real;
      const needle = q.trim().toLowerCase();
      return [...real, ...DEMO_ISSUING_BODIES.filter((b) => !needle || b.name.toLowerCase().includes(needle))];
    },
  });
}
