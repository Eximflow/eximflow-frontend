import "@/components/ui/__tests__/helpers";
import { render, screen, fireEvent } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { usePermissions } from "@/lib/permissions";
import { ApiError } from "@/lib/api/core";
import { setApiMode } from "@/lib/api/core";
import { setCurrentDemo } from "@/lib/auth/demo";
import { resetMockGates } from "@/lib/api/me/mock";
import { documentsApi, resetDocumentsMock, useTemplateVariants, type BuiltinTemplate, type DocumentTemplate, type TemplateVariant } from "@/lib/api/documents";
import { VariantDialog } from "../variant-dialog";

beforeEach(() => {
  setApiMode("mock");
  resetDocumentsMock();
  resetMockGates();
  setCurrentDemo(null);
  vi.restoreAllMocks();
});

/** The screen opens the dialog with the list already cached; the gate does the same here. */
function Gate({ children }: { children: ReactNode }) {
  const variants = useTemplateVariants("CI");
  const { ready } = usePermissions();
  return variants.data ? (
    <>
      {ready && <span data-testid="permissions-ready" />}
      {children}
    </>
  ) : null;
}

async function open() {
  const variant: TemplateVariant = (await documentsApi.variants("CI")).find((v) => v.party_name.includes("Paulista")) ?? (await documentsApi.variants("CI"))[0];
  const templates: DocumentTemplate[] = (await documentsApi.templates("CI")).items;
  const builtins: BuiltinTemplate[] = await documentsApi.builtinTemplates();
  render(
    <Providers>
      <Gate>
        <VariantDialog type="CI" variantId={variant.id} templates={templates} builtins={builtins} onClose={() => {}} />
      </Gate>
    </Providers>,
  );
  await screen.findByText(/Documents generated for this buyer follow these choices/);
  return variant;
}

const fail = (status: number, details: Record<string, unknown>) => new ApiError({ title: "Request failed", status, details, detail: "server words" });

describe("buyer variant dialog", () => {
  it("ac2_errors: each code renders its message; language_unavailable lists the available languages", async () => {
    setCurrentDemo("demo_owner");
    await open();
    const cases: [number, Record<string, unknown>, RegExp][] = [
      [422, { code: "variant_party_invalid" }, /Choose a customer or consignee/],
      [409, { code: "variant_exists" }, /already has a variant for this document/],
      [422, { code: "variant_wording_invalid" }, /Remove {{ or {% from the wording/],
      [422, { code: "variant_template_mismatch" }, /Choose a template for the same document type/],
      [422, { code: "language_unavailable", available: ["en", "es", "fr", "ar"] }, /Available: English, Spanish, French, Arabic\./],
    ];
    for (const [status, details, text] of cases) {
      vi.spyOn(documentsApi, "updateVariant").mockRejectedValueOnce(fail(status, details));
      fireEvent.click(await screen.findByRole("button", { name: "Save settings" }));
      expect((await screen.findByRole("alert")).textContent).toMatch(text);
    }
  });

  it("ac3_read_only_without_permission: a viewer sees no save, archive or editable controls", async () => {
    setCurrentDemo("demo_viewer");
    await open();
    await screen.findByTestId("permissions-ready");
    expect(screen.queryByRole("button", { name: "Save settings" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Remove settings" })).toBeNull();
    expect(screen.getAllByRole("button", { name: "Close" }).length).toBeGreaterThan(0);
    expect((screen.getByLabelText("Notes for your team") as HTMLTextAreaElement).disabled).toBe(true);
  });
});
