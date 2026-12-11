/**
 * Messages domain: composer (MSG-01), message templates (MSG-02), communication log, logged calls and meetings
 * (INB-05). One interface (`MessagesApi`), two adapters (`messagesHttp`, `messagesMock`), chosen per call by the
 * API mode. Screens use the hooks (`@/lib/api/messages/hooks`).
 */
import { defineMockOp, hasMockOp } from "@/lib/api/core";
import { byMode } from "@/lib/api/operations/mock-kit";
import type { MessagesApi } from "./api";
import { messagesHttp } from "./http";
import { messagesMock } from "./mock";

export type { MessagesApi, WriteOpts } from "./api";
export type * from "./types";
export * from "./logic";
export { messagesHttp, recipientFromContact, attachmentFromDocument } from "./http";
export { messagesMock, resetMessagesMock } from "./mock";

export const messagesApi: MessagesApi = byMode({ mock: messagesMock, http: messagesHttp });

/** Mock handlers for the typed `callOp`/`useOp` path (F0 generic components), for this domain's operations. */
function registerMockOps(): void {
  const m = messagesMock;
  const def: typeof defineMockOp = (id, handler) => (hasMockOp(id) ? () => undefined : defineMockOp(id, handler));
  def("list_message_templates", (i) => m.listTemplates(i.query));
  def("get_message_template", (i) => m.getTemplate(i.path!.message_template_id));
  def("create_message_template", (i) => m.createTemplate(i.body!, { idempotencyKey: i.idempotencyKey || undefined }));
  def("update_message_template", (i) => m.updateTemplate(i.path!.message_template_id, i.body!, i.ifMatch ?? ""));
  def("archive_message_template", async (i) => {
    await m.archiveTemplate(i.path!.message_template_id, i.ifMatch ?? "");
    return undefined;
  });
  def("list_merge_fields", () => m.mergeFields());
  def("render_message_template", (i) => m.renderTemplate(i.path!.message_template_id, i.body!));
  def("send_message", (i) => m.send(i.body!, { idempotencyKey: i.idempotencyKey || undefined }));
  def("undo", (i) => m.undo(i.path!.outbox_item_id));
  def("list_communication_log", (i) => m.communicationLog(i.query!));
  def("list_interactions", (i) => m.listInteractions(i.query!));
  def("log_interaction", (i) => m.logInteraction(i.body!, { idempotencyKey: i.idempotencyKey || undefined }));
  def("get_interaction", (i) => m.getInteraction(i.path!.interaction_id));
  def("update_interaction", (i) => m.updateInteraction(i.path!.interaction_id, i.body!, i.ifMatch ?? ""));
  def("archive_interaction", async (i) => {
    await m.archiveInteraction(i.path!.interaction_id, i.ifMatch ?? "");
    return undefined;
  });
}

registerMockOps();
