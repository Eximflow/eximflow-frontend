import { afterEach, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { sid } from "@/lib/api/sales/fixtures/directory";

const loadDocuments = vi.hoisted(() => vi.fn(() => { throw new Error("Document chunk unavailable"); }));
vi.mock("@/lib/api/documents/mock/state", () => loadDocuments());
afterEach(() => setApiMode(null));

it("reads quotations without the documents store and leaves the quotation untouched if that store fails to load for send", async () => {
  setApiMode("mock");
  const { quotationsApi } = await import("../mock");
  expect((await quotationsApi.list({})).items.length).toBeGreaterThan(0);
  const id = sid("q", 5);
  const before = await quotationsApi.get(id);
  expect(loadDocuments).not.toHaveBeenCalled();
  await expect(quotationsApi.send(id, before.version, { channel: "email", contact_ids: [sid("cc", 5)], confirm_first_contact: true })).rejects.toThrow();
  expect(loadDocuments).toHaveBeenCalledOnce();
  expect(await quotationsApi.get(id)).toEqual(before);
});
