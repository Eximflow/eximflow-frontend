/** Registers the autonomy mock behind the generic typed operations (`callOp`, `useOp`) for code outside this module. */
import { defineMockOp, type OpResult } from "@/lib/api/core/ops";
import { mockAutonomyApi as m } from "./adapter";

let registered = false;

export function registerAutonomyMockOps(): void {
  if (registered) return;
  registered = true;
  defineMockOp("put_policy", ({ path, body }) => m.setPolicy(path!.key, body!));
  defineMockOp("list_autonomy_suggestions", () => m.suggestions());
  defineMockOp("get_accuracy", () => m.accuracy());
  defineMockOp("list_accuracy_samples", async ({ path, query }) =>
    (await m.samples(path!.job, { verdict: query?.verdict ?? undefined, critical: query?.critical }, { cursor: query?.cursor, limit: query?.limit ?? undefined })) as OpResult<"list_accuracy_samples">,
  );
}
