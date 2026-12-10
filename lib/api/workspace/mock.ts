import { defineMockOp } from "@/lib/api/core/ops";
import { DAY } from "@/lib/api/core/mock";
import { act, audit, diffOf, invalidField, mockActor, mockTable, mockUuid, nowIso, onMockReset, problem, requirePermission, respond, setMockHome } from "@/lib/api/setup/mock-kit";
import type { WorkspaceApi } from "./api";
import { mockRetentionSummary } from "./residency"; // retention-summary mock rows
import { dataRequestFixtures, tenantFixture } from "./fixtures";
import { BRAND_LIMITS, DELETE_GRACE_DAYS, isTimeZone, signatoryErrors, type Brand, type DataRequest, type Tenant } from "./logic";

let tenant = tenantFixture();
/** Synthetic logo (inline SVG) so mock mode shows a real image. */
const DEMO_LOGO = `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="480" height="160" viewBox="0 0 480 160"><rect x="24" y="44" width="72" height="72" rx="16" fill="#0E3A5B"/><path d="M42 98V62l18 20 18-20v36" fill="none" stroke="#fff" stroke-width="7" stroke-linejoin="round"/><text x="116" y="92" font-family="Helvetica,Arial,sans-serif" font-size="40" font-weight="700" fill="#0E3A5B">Meridian</text><text x="118" y="118" font-family="Helvetica,Arial,sans-serif" font-size="17" letter-spacing="5" fill="#5B6B79">EXPORTS</text></svg>`)}`;
let brand: Brand = { logo: { kind: "logo", mime_type: "image/svg+xml", url: DEMO_LOGO, width: 480, height: 160 }, letterhead: null };
onMockReset(() => {
  tenant = tenantFixture();
  brand = { logo: { kind: "logo", mime_type: "image/svg+xml", url: DEMO_LOGO, width: 480, height: 160 }, letterhead: null };
});

export const dataRequestsTable = mockTable(dataRequestFixtures, "Request");

export function mockTenant(): Tenant {
  return tenant;
}

const RETENTION = "Statutory trade records (invoices, shipping bills, bank realisation) are kept for 8 years under the India pack's retention rule, then deleted.";

/** Exports progress with time like the worker would: queued → running → ready (download for 7 days). */
function progressed(r: DataRequest): DataRequest {
  if (r.kind !== "export" || !["queued", "running"].includes(r.status)) return r;
  const age = Date.now() - Date.parse(r.created_at);
  if (age < 1500) return r;
  if (age < 5000) return { ...r, status: "running", started_at: r.started_at ?? new Date(Date.parse(r.created_at) + 1500).toISOString() };
  const finished = new Date(Date.parse(r.created_at) + 5000).toISOString();
  return {
    ...r,
    status: "ready",
    started_at: r.started_at ?? finished,
    finished_at: finished,
    expires_at: new Date(Date.parse(finished) + 7 * DAY).toISOString(),
    download_url: `/mock-downloads/eximflow-export-${finished.slice(0, 10)}.zip`,
    size_bytes: 52_884_301,
    sha256: "1c3e5a7b9d0f2e4c6a8b0d1f3e5c7a9b2d4f6e8a0c1b3d5f7e9a2c4b6d8f0e1a",
    summary: { records: 19_102, files: 1_266 },
  };
}

function readRequest(r: DataRequest): DataRequest {
  const p = progressed(r);
  if (p !== r) dataRequestsTable.put(p);
  return p.kind === "delete" ? { ...p, retention_basis: RETENTION, retention_summary: p.retention_summary ?? mockRetentionSummary() } : p;
}

function activeOf(kind: "export" | "delete"): DataRequest | undefined {
  return dataRequestsTable.all().map(readRequest).find((r) => r.kind === kind && ["queued", "scheduled", "running", "retaining"].includes(r.status));
}

export const workspaceMock: WorkspaceApi = {
  get: () => respond(tenant),
  update: (body) =>
    act(() => {
      requirePermission("settings:manage");
      const changes = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined && v !== null)) as typeof body;
      if (changes.timezone && !isTimeZone(changes.timezone)) throw invalidField("timezone", `${changes.timezone} is not a time zone we know (use an IANA name like Asia/Kolkata).`, "timezone_invalid");
      if (changes.signatories) {
        const err = signatoryErrors(changes.signatories);
        if (err) throw invalidField("signatories", err, "signatory_default_one");
      }
      if (changes.trade_roles && !changes.trade_roles.length) throw invalidField("trade_roles", "Choose at least one trade role.");
      const next: Tenant = {
        ...tenant,
        ...(changes as Partial<Tenant>),
        country: (changes.country ?? tenant.country).toUpperCase(),
        base_currency: (changes.base_currency ?? tenant.base_currency).toUpperCase(),
        registered_address: changes.registered_address ? { ...changes.registered_address, country: changes.registered_address.country.toUpperCase() } : tenant.registered_address,
        signatories: changes.signatories
          ? changes.signatories.map((s) => {
              const prev = tenant.signatories?.find((p) => p.id === s.id);
              return { id: s.id ?? mockUuid(), name: s.name, designation: s.designation, is_default: !!s.is_default, membership_id: s.membership_id ?? null, has_signature: prev?.has_signature ?? false };
            })
          : tenant.signatories,
      };
      const diffs = diffOf(
        Object.fromEntries(Object.keys(changes).map((k) => [k, (tenant as Record<string, unknown>)[k]])),
        Object.fromEntries(Object.keys(changes).map((k) => [k, (next as Record<string, unknown>)[k]])),
      );
      tenant = next;
      setMockHome({ country: next.country, base_currency: next.base_currency, fiscal_year_start_month: next.fiscal_year_start_month, timezone: next.timezone, name: next.name });
      if (diffs.length) audit({ subject_type: "tenant", subject_id: tenant.id, action: "update", summary: "Company details updated", diffs });
      return tenant;
    }),
  brand: () => respond(brand),
  putBrandImage: (kind, file) =>
    act(() => {
      requirePermission("settings:manage");
      if (!["image/png", "image/jpeg"].includes(file.type)) throw problem(415, "Upload a PNG or JPEG image.", { code: "image_not_image" });
      if (file.size > BRAND_LIMITS[kind].maxBytes) throw problem(413, `The image is larger than ${BRAND_LIMITS[kind].maxBytes / 1024} KB.`, { code: "image_too_large" });
      const image = { kind, mime_type: file.type, url: typeof URL !== "undefined" && typeof URL.createObjectURL === "function" ? URL.createObjectURL(file) : `/mock-brand/${kind}-${Date.now()}.${file.type === "image/png" ? "png" : "jpg"}`, width: kind === "logo" ? 480 : 2480, height: kind === "logo" ? 160 : 400 };
      brand = { ...brand, [kind]: image };
      tenant = { ...tenant, [kind === "logo" ? "has_logo" : "has_letterhead"]: true };
      audit({ subject_type: "tenant", subject_id: tenant.id, action: "update", summary: kind === "logo" ? "Logo updated" : "Letterhead updated" });
      return image;
    }),
  async dataRequests() {
    requirePermission("workspace:data");
    return respond(dataRequestsTable.all().map(readRequest));
  },
  async dataRequest(id) {
    requirePermission("workspace:data");
    const r = readRequest(dataRequestsTable.find(id));
    if (r.kind === "export" && r.status === "expired") throw problem(409, "This export has expired. Start a new one.", { code: "export_expired" });
    return respond(r);
  },
  requestExport: () =>
    act(() => {
      requirePermission("workspace:data");
      if (activeOf("export")) throw problem(409, "An export is already being prepared.", { code: "export_running" });
      const row: DataRequest = { id: mockUuid(), kind: "export", status: "queued", requested_by: mockActor().user_id, created_at: nowIso(), started_at: null, finished_at: null, expires_at: null, scheduled_for: null, download_url: null, error: null, sha256: null, size_bytes: null, summary: {}, retention_basis: null };
      dataRequestsTable.insert(row);
      audit({ subject_type: "tenant_data_request", subject_id: row.id, action: "workspace.export_requested", summary: "Workspace export requested" });
      return row;
    }),
  async deletionRequest() {
    requirePermission("workspace:data");
    return respond(activeOf("delete") ?? null);
  },
  requestDeletion: (confirmName) =>
    act(() => {
      requirePermission("workspace:data");
      if (confirmName !== tenant.name) throw invalidField("confirm_name", "Type the workspace name exactly as shown to confirm.", "confirmation_mismatch");
      if (activeOf("delete")) throw problem(409, "Deletion of this workspace is already scheduled.", { code: "delete_already_scheduled" });
      const due = new Date(Date.now() + DELETE_GRACE_DAYS * DAY).toISOString();
      const row: DataRequest = { id: mockUuid(), kind: "delete", status: "scheduled", requested_by: mockActor().user_id, created_at: nowIso(), started_at: null, finished_at: null, expires_at: null, scheduled_for: due, download_url: null, error: null, sha256: null, size_bytes: null, summary: {}, retention_basis: RETENTION, retention_summary: mockRetentionSummary() };
      dataRequestsTable.insert(row);
      audit({ subject_type: "tenant_data_request", subject_id: row.id, action: "workspace.delete_scheduled", summary: `Workspace deletion scheduled for ${due.slice(0, 10)}` });
      return row;
    }),
  cancelDeletion: () =>
    act(() => {
      requirePermission("workspace:data");
      const row = activeOf("delete");
      if (!row) throw problem(404, "No deletion of this workspace is scheduled.", { code: "delete_not_scheduled" });
      if (row.status !== "scheduled") throw problem(409, "Deletion has already started and can't be cancelled.", { code: "nothing_to_cancel" });
      const next = { ...row, status: "cancelled" as const, finished_at: nowIso() };
      dataRequestsTable.put(next);
      audit({ subject_type: "tenant_data_request", subject_id: row.id, action: "workspace.delete_cancelled", summary: "Workspace deletion cancelled" });
      return next;
    }),
};

export function registerWorkspaceMockOps(): void {
  defineMockOp("get_workspace", () => workspaceMock.get());
  defineMockOp("update_workspace", ({ body }) => workspaceMock.update(body!));
  defineMockOp("get_brand", () => workspaceMock.brand());
  defineMockOp("put_logo", ({ form }) => workspaceMock.putBrandImage("logo", form!.get("file") as Blob));
  defineMockOp("put_letterhead", ({ form }) => workspaceMock.putBrandImage("letterhead", form!.get("file") as Blob));
  defineMockOp("list_data_requests", () => workspaceMock.dataRequests());
  defineMockOp("get_data_request", ({ path }) => workspaceMock.dataRequest(path!.data_request_id));
  defineMockOp("create_workspace_export", () => workspaceMock.requestExport());
  defineMockOp("get_workspace_deletion_request", async () => {
    const r = await workspaceMock.deletionRequest();
    if (!r) throw problem(404, "No deletion of this workspace is scheduled.", { code: "delete_not_scheduled" });
    return r;
  });
  defineMockOp("request_workspace_deletion", ({ body }) => workspaceMock.requestDeletion(body!.confirm_name));
  defineMockOp("cancel_workspace_deletion", () => workspaceMock.cancelDeletion());
}
registerWorkspaceMockOps();
