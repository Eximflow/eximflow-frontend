"use client";

/**
 * Hooks for signing. The certificate upload deliberately isn't a TanStack mutation: mutation variables stay in the
 * mutation cache, and the password must not outlive its one request.
 */
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { useIdempotencyKey } from "@/lib/api/core/mutations";
import { documentsKeys } from "@/lib/api/documents/keys";
import { useMe } from "@/lib/api/me";
import { useMembers } from "@/lib/api/members/hooks";
import { useWorkspace } from "@/lib/api/workspace/hooks";
import { signingApi } from "./adapter";
import { signingKeys } from "./keys";
import { isUsableCertificate, maySignAs, preferredSignatory } from "./logic";
import type { DocumentSignature, SignRequest, Signatory, SigningCertificate } from "./types";

/** A signatory's certificate (`null`: none on file). */
export function useSigningCertificate(signatoryId: string | null | undefined, options: { enabled?: boolean } = {}) {
  return useQuery<SigningCertificate | null>({
    queryKey: signingKeys.certificate(signatoryId ?? ""),
    queryFn: ({ signal }) => signingApi.certificate(signatoryId!, { signal }),
    enabled: !!signatoryId && options.enabled !== false,
  });
}

/**
 * Upload a PKCS#12 with its password. The password is passed straight to the request and never kept here: no
 * state, no cache entry, no log. The caller clears its field after `upload` settles.
 */
export function useUploadSigningCertificate(signatoryId: string) {
  const qc = useQueryClient();
  const [isPending, setPending] = useState(false);
  const upload = useCallback(
    async (file: Blob, password: string): Promise<SigningCertificate> => {
      setPending(true);
      try {
        const cert = await signingApi.uploadCertificate(signatoryId, file, password);
        qc.setQueryData(signingKeys.certificate(signatoryId), cert);
        await qc.invalidateQueries({ queryKey: signingKeys.certificates });
        return cert;
      } finally {
        setPending(false);
      }
    },
    [qc, signatoryId],
  );
  return { upload, isPending };
}

/** Remove (the server archives it). */
export function useRemoveSigningCertificate(signatoryId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => signingApi.removeCertificate(signatoryId),
    onSuccess: () => {
      qc.setQueryData(signingKeys.certificate(signatoryId), null);
      return qc.invalidateQueries({ queryKey: signingKeys.certificates });
    },
  });
}

/** The signatures in a document's current file. */
export function useDocumentSignatures(documentId: string, options: { enabled?: boolean } = {}) {
  return useQuery<DocumentSignature[]>({
    queryKey: signingKeys.signatures(documentId),
    queryFn: ({ signal }) => signingApi.signatures(documentId, { signal }),
    enabled: options.enabled !== false,
  });
}

export interface SignableSignatory {
  signatory: Signatory;
  certificate: SigningCertificate;
}

/**
 * The signatories the current member may sign as on finalise: those they are linked to (all of them for an owner)
 * that hold a usable certificate. Empty while anything loads or fails, so the option only appears when it can work.
 */
export function useSignableSignatories(options: { enabled?: boolean } = {}) {
  const enabled = options.enabled !== false;
  const me = useMe({ enabled });
  const ws = useWorkspace();
  const owner = me.data?.role === "owner";
  const members = useMembers();
  const candidates = useMemo(() => {
    if (!enabled || !me.data) return [];
    return (ws.data?.signatories ?? []).filter((s) => maySignAs(s, me.data, owner ? null : members.data));
  }, [enabled, me.data, ws.data, owner, members.data]);
  const certs = useQueries({
    queries: candidates.map((s) => ({
      queryKey: signingKeys.certificate(s.id),
      queryFn: ({ signal }: { signal: AbortSignal }) => signingApi.certificate(s.id, { signal }),
    })),
  });
  const list: SignableSignatory[] = candidates.flatMap((s, i) => {
    const c = certs[i]?.data;
    return isUsableCertificate(c) ? [{ signatory: s, certificate: c }] : [];
  });
  const preferred = preferredSignatory(list.map((x) => x.signatory));
  return { list, preferred };
}

/** DOC-06 finalise and sign: lock the document and sign the finalised PDF as the signatory; answers the new (signed) version. */
export function useFinalizeAndSign(documentId: string) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (sign: SignRequest) => signingApi.finalizeSigned(documentId, sign, { idempotencyKey: idem.key() }),
    onSuccess: (res) => {
      idem.reset();
      // The signed file is the next version (a new document id): the finalised one stays as it was on the server,
      // so neither cache entry is overwritten with the other's data; both refetch.
      const keys: (readonly unknown[])[] = [
        documentsKeys.detail(documentId),
        documentsKeys.detail(res.document.id),
        documentsKeys.lists(),
        documentsKeys.generated.all,
        documentsKeys.approvals,
        documentsKeys.sets.all,
        signingKeys.signatures(documentId),
        signingKeys.signatures(res.document.id),
        ...(res.document.shipment_id ? [documentsKeys.requirements(res.document.shipment_id)] : []),
      ];
      return Promise.all(keys.map((queryKey) => qc.invalidateQueries({ queryKey })));
    },
  });
}
