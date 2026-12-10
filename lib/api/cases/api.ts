import type {
  CaseCreate,
  CaseFromThread,
  CaseLinkCreate,
  CaseLinkOption,
  CaseListQuery,
  CasePage,
  CaseRead,
  CaseSettings,
  CaseSettingsUpdate,
  CaseTransition,
  CaseUpdate,
} from "./types";

export interface CaseWriteOpts {
  idempotencyKey?: string;
}

/** Cases (CAS-01, CAS-02). Screens use the hooks in ./hooks.ts. */
export interface CasesApi {
  /** `GET /cases` (list_cases): newest first. */
  list(q?: CaseListQuery, signal?: AbortSignal): Promise<CasePage>;
  /** `GET /cases/{id}` (get_case). */
  get(id: string, signal?: AbortSignal): Promise<CaseRead>;
  /** `POST /cases` (create_case). */
  create(body: CaseCreate, opts?: CaseWriteOpts): Promise<CaseRead>;
  /** `POST /inbox/threads/{id}/case` (create_case_from_thread). 409 `thread_already_has_case` when one exists. */
  createFromThread(threadId: string, body: CaseFromThread): Promise<CaseRead>;
  /** `PATCH /cases/{id}` (update_case), If-Match. */
  update(id: string, body: CaseUpdate, ifMatch: string): Promise<CaseRead>;
  /** `POST /cases/{id}/links` (add_case_link). */
  addLink(id: string, body: CaseLinkCreate): Promise<CaseRead>;
  /** `DELETE /cases/{id}/links/{link_id}` (remove_case_link). */
  removeLink(id: string, linkId: string): Promise<CaseRead>;
  /** `POST /cases/{id}/transitions` (transition_case), If-Match; resolving needs `resolution_note`. */
  transition(id: string, body: CaseTransition, ifMatch: string): Promise<CaseRead>;
  /** `GET /settings/cases` (get_case_settings). */
  getSettings(signal?: AbortSignal): Promise<CaseSettings>;
  /** `PUT /settings/cases` (update_case_settings), If-Match. */
  updateSettings(body: CaseSettingsUpdate, ifMatch: string): Promise<CaseSettings>;
  /** Parties for the list filter, searched by name. */
  partyOptions(q: string, signal?: AbortSignal): Promise<{ value: string; label: string; hint?: string }[]>;
  /** Orders, shipments, invoices and returns to link to: the list endpoints, searched by number. */
  linkTargets(q: string, signal?: AbortSignal): Promise<CaseLinkOption[]>;
}
