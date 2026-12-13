"use client";

// IMX-02 Import from Excel: F0 patterns' wizard (template → upload → match columns → fix rows → confirm) on the imports domain.
// `?import=<id>` reopens an existing import where it stopped.
import { useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { registerSetupDomains } from "@/lib/api/setup";
import type { ImportKind } from "@/lib/api/data-imports";
import { useImport } from "@/lib/api/imports";
import { ErrorPanel, FormSkeleton, ImportWizard } from "@/components/patterns";

registerSetupDomains();

const KINDS: ImportKind[] = ["parties", "products", "contacts", "open_shipments"];
const LIST: Record<ImportKind, string> = { parties: "/parties", products: "/products", contacts: "/parties", open_shipments: "/shipments" };

/** Only same-site paths may be a return target. */
function safeReturn(v: string | null): string | null {
  return v && v.startsWith("/") && !v.startsWith("//") ? v : null;
}

export function ImportScreen() {
  const params = useSearchParams();
  const client = useQueryClient();
  const kind = params.get("kind") as ImportKind | null;
  const back = safeReturn(params.get("return")) ?? "/settings/data";
  const importId = params.get("import");
  const existing = useImport(importId);
  if (importId && (existing.isPending || existing.error)) {
    return (
      <div data-screen="IMX-02" className="mx-auto w-full max-w-[1080px] px-4 py-6 md:px-6" aria-busy={existing.isPending || undefined}>
        {existing.error ? <ErrorPanel error={existing.error} onRetry={() => existing.refetch()} /> : <FormSkeleton fields={4} />}
      </div>
    );
  }
  return (
    <div data-screen="IMX-02">
      <ImportWizard
        key={existing.data?.id ?? "new"}
        resume={existing.data ?? null}
        kind={kind && KINDS.includes(kind) ? kind : undefined}
        kinds={KINDS}
        closeHref={back}
        resultHref={(k) => LIST[k]}
        onDone={() => {
          void client.invalidateQueries({ queryKey: ["imports"] });
          void client.invalidateQueries({ queryKey: ["onboarding"] });
        }}
      />
    </div>
  );
}
