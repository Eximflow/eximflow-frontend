/** Query keys for signing. Certificates sit under the company's signatories; signatures under their document. */
export const signingKeys = {
  all: ["signing"] as const,
  certificates: ["signing", "certificate"] as const,
  certificate: (signatoryId: string) => ["signing", "certificate", signatoryId] as const,
  signatures: (documentId: string) => ["signing", "signatures", documentId] as const,
};
