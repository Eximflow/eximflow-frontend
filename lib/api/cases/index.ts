/**
 * Cases domain (CASE-01, CASE-02): buyer and supplier issues with an owner, priority, due time and linked records;
 * opened from an inbox conversation in one click. One interface (`CasesApi`), two adapters (`casesHttp`,
 * `casesMock`) chosen per call by the API mode. Screens use `@/lib/api/cases/hooks`.
 */
import { defineMockOp, hasMockOp } from "@/lib/api/core";
import { byMode } from "@/lib/api/operations/mock-kit";
import type { CasesApi } from "./api";
import { casesHttp } from "./http";
import { casesMock } from "./mock";

export type { CasesApi, CaseWriteOpts } from "./api";
export type * from "./types";
export * from "./logic";
export { casesHttp } from "./http";
export { casesMock, resetCasesMock } from "./mock";

export const casesApi: CasesApi = byMode({ mock: casesMock, http: casesHttp });

function registerMockOps(): void {
  const m = casesMock;
  const def: typeof defineMockOp = (id, handler) => (hasMockOp(id) ? () => undefined : defineMockOp(id, handler));
  def("list_cases", (i) => m.list(i.query));
  def("get_case", (i) => m.get(i.path!.case_id));
  def("create_case", (i) => m.create(i.body!, { idempotencyKey: i.idempotencyKey || undefined }));
  def("create_case_from_thread", (i) => m.createFromThread(i.path!.thread_id, i.body!));
  def("update_case", (i) => m.update(i.path!.case_id, i.body!, i.ifMatch ?? ""));
  def("add_case_link", (i) => m.addLink(i.path!.case_id, i.body!));
  def("remove_case_link", (i) => m.removeLink(i.path!.case_id, i.path!.link_id));
  def("transition_case", (i) => m.transition(i.path!.case_id, i.body!, i.ifMatch ?? ""));
  def("get_case_settings", () => m.getSettings());
  def("update_case_settings", (i) => m.updateSettings(i.body!, i.ifMatch ?? ""));
}

registerMockOps();
