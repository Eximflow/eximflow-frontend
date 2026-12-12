/**
 * The share-links mock backend: links on Demo's shipments (active, expired, revoked, a document set, one with
 * prices shown), the public view built from the shared shipment records, and the backend's rules — trade:write to
 * create/revoke, expiry 1 hour to 90 days, final documents only, commercial documents only when allowed, 410 for
 * expired or revoked links, at most 20 active links per shipment, short-lived download URLs.
 */
import { DAY, fromNow } from "@/lib/api/core/mock";
import { DEMO_IDENTITIES } from "@/lib/auth/demo";
import { actingAs, createIdempotency, emit, fail, invalid, need, newId, notFound, nowIso, omit, pageOf, refuse } from "@/lib/api/risk/mock-kit";
import { documentById, PUBLIC_MILESTONES, shipmentDocuments, shipmentMilestones, resetRecords } from "@/lib/api/risk/mock/records";
import { PARTIES, shipmentById, SHIPMENTS, WORKSPACE } from "@/lib/api/risk/mock/world";
import { linkStatus, MAX_ACTIVE_LINKS, newToken, SHARE_ISSUE_TEXT, shareUrl, tokenHint, validateShareLink, visibleDocuments } from "../logic";
import type { DownloadLink, Page, PublicShare, ShareLink, ShareLinkCreate, ShareLinkCreated, ShareLinkFilters } from "../types";

/** Fixed tokens so the demo's public pages are reachable: `/s/<token>`. */
export const DEMO_SHARE_TOKENS = {
  shipment: "Rw7kQm2pX9vLc4Hn8sT3bZ6yJd5fGa2E",
  documentSet: "Cb4nP8xKq2wRt6Ym3Zv9Hs5Lj7Fd2Ga8",
  commercial: "Lk3sV7cN9pQx2Mb6Tw8Rz4Hy5Jf2Gd7A",
  expired: "Ex9pR2mK7vLq4Ns8Tb3Wc6Yz5Hd2Jf7G",
  revoked: "Rv2kT8nM4pXq7Lb3Sw9Zc6Hy5Jd2Gf7A",
} as const;

interface Row extends ShareLink {
  token: string;
}

const sales = DEMO_IDENTITIES.demo_sales;
const ops = DEMO_IDENTITIES.demo_ops;

function seed(): Row[] {
  const [s412, s418, s399, , s388, s405] = SHIPMENTS;
  const base = (over: Partial<Row> & Pick<Row, "id" | "token" | "shipment_id" | "shipment_ref" | "recipient_name" | "expires_at">): Row => ({
    subject_type: "shipment",
    document_ids: [],
    recipient_email: null,
    show_commercial: false,
    allow_download: true,
    note: null,
    status: "active",
    token_hint: tokenHint(over.token),
    created_by_name: ops.name,
    created_at: fromNow(-5 * DAY),
    revoked_at: null,
    revoked_by_name: null,
    last_viewed_at: null,
    view_count: 0,
    ...over,
  });
  const docs418 = shipmentDocuments(s418.id).filter((d) => d.type_code === "certificate_of_analysis" || d.type_code === "packing_list").map((d) => d.id);
  const rows: Row[] = [
    base({ id: newIdFixed(1), token: DEMO_SHARE_TOKENS.shipment, shipment_id: s412.id, shipment_ref: s412.ref, recipient_name: `${PARTIES.rhein.name} (logistics desk)`, recipient_email: "logistik@rheinwerk-chemie.example", expires_at: fromNow(25 * DAY), note: "Live status for your PO RW-PO-88213.", last_viewed_at: fromNow(-3 * 3_600_000), view_count: 7, created_by_name: sales.name }),
    base({ id: newIdFixed(2), token: DEMO_SHARE_TOKENS.documentSet, subject_type: "document_set", document_ids: docs418, shipment_id: s418.id, shipment_ref: s418.ref, recipient_name: `${PARTIES.dubaicb.name}`, recipient_email: "docs@creekside-clearing.example", expires_at: fromNow(6 * DAY), allow_download: true, note: "CoA and packing list for pre-arrival filing.", view_count: 2, last_viewed_at: fromNow(-1 * DAY) }),
    base({ id: newIdFixed(3), token: DEMO_SHARE_TOKENS.commercial, shipment_id: s405.id, shipment_ref: s405.ref, recipient_name: `${PARTIES.lakeshore.name} (accounts payable)`, recipient_email: "ap@lakeshore-coatings.example", show_commercial: true, expires_at: fromNow(12 * DAY), view_count: 1, last_viewed_at: fromNow(-2 * DAY), created_by_name: sales.name }),
    base({ id: newIdFixed(4), token: DEMO_SHARE_TOKENS.expired, shipment_id: s399.id, shipment_ref: s399.ref, recipient_name: PARTIES.verde.name, expires_at: fromNow(-3 * DAY), status: "expired", created_at: fromNow(-33 * DAY), view_count: 11, last_viewed_at: fromNow(-4 * DAY) }),
    base({ id: newIdFixed(5), token: DEMO_SHARE_TOKENS.revoked, shipment_id: s388.id, shipment_ref: s388.ref, recipient_name: "Former customs broker (Saigon)", expires_at: fromNow(20 * DAY), status: "revoked", revoked_at: fromNow(-8 * DAY), revoked_by_name: DEMO_IDENTITIES.demo_owner.name, created_at: fromNow(-40 * DAY), view_count: 3 }),
  ];
  return rows;
}

function newIdFixed(n: number): string {
  return `0190f0d4-8000-7000-9000-${String(n).padStart(12, "0")}`;
}

function build() {
  resetRecords();
  return { links: seed(), idem: createIdempotency() };
}

let db = build();

export function resetShareLinksMock(): void {
  db = build();
}

function publicRow(r: Row): ShareLink {
  return { ...omit(r, ["token"]), status: linkStatus(r) };
}

export function listShareLinks(filters: ShareLinkFilters = {}, opts: { cursor?: string | null; limit?: number } = {}): Page<ShareLink> {
  need("trade:read");
  const rows = db.links
    .map(publicRow)
    .filter((l) => !filters.shipment_id || l.shipment_id === filters.shipment_id)
    .filter((l) => !filters.status || l.status === filters.status)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  return pageOf(rows, opts.cursor, opts.limit);
}

export function createShareLink(body: ShareLinkCreate, key?: string): ShareLinkCreated {
  need("trade:write", "Your role can't share shipments.");
  return db.idem.run(key, () => {
    const shipment = body.shipment_id ? (shipmentById(body.shipment_id) ?? notFound("Shipment")) : null;
    const issues = validateShareLink(body, shipment ? shipmentDocuments(shipment.id) : []);
    if (issues.length) invalid(issues.map((i) => ({ field: i.field, code: i.code, msg: SHARE_ISSUE_TEXT[i.code] })));
    const s = shipment!;
    const active = db.links.filter((l) => l.shipment_id === s.id && linkStatus(l) === "active").length;
    if (active >= MAX_ACTIVE_LINKS) refuse("too_many_links", `A shipment can have up to ${MAX_ACTIVE_LINKS} active links. Revoke one first.`);
    const token = newToken();
    const row: Row = {
      id: newId(),
      token,
      subject_type: body.subject_type,
      shipment_id: s.id,
      shipment_ref: s.ref,
      document_ids: body.subject_type === "document_set" ? [...(body.document_ids ?? [])] : [],
      recipient_name: body.recipient_name.trim(),
      recipient_email: body.recipient_email?.trim() || null,
      show_commercial: !!body.show_commercial,
      allow_download: body.allow_download ?? true,
      note: body.note?.trim() || null,
      expires_at: body.expires_at,
      status: "active",
      token_hint: tokenHint(token),
      created_by_name: actingAs().name,
      created_at: nowIso(),
      revoked_at: null,
      revoked_by_name: null,
      last_viewed_at: null,
      view_count: 0,
    };
    db.links = [row, ...db.links];
    emit("share_link.created", "share_link", row.id, { shipment_id: s.id });
    return { ...publicRow(row), token, url: shareUrl(token) };
  });
}

export function revokeShareLink(id: string): void {
  need("trade:write", "Your role can't revoke links.");
  const r = db.links.find((l) => l.id === id) ?? notFound("Share link");
  if (r.revoked_at) refuse("already_revoked", "This link is already revoked.");
  db.links = db.links.map((l) => (l.id === id ? { ...l, revoked_at: nowIso(), revoked_by_name: actingAs().name, status: "revoked" } : l));
  emit("share_link.revoked", "share_link", id, { shipment_id: r.shipment_id });
}

function openLink(token: string): Row {
  const r = db.links.find((l) => l.token === token);
  if (!r) return notFound("Link");
  const status = linkStatus(r);
  if (status === "revoked") fail(410, "Link revoked", "This link was turned off by the sender.", { code: "share_revoked" });
  if (status === "expired") fail(410, "Link expired", "This link has expired. Ask the sender for a new one.", { code: "share_expired", expired_at: r.expires_at });
  return r;
}

/** The public page. No permission check: the token is the credential. Counts the view. */
export function publicShare(token: string): PublicShare {
  const r = openLink(token);
  const s = shipmentById(r.shipment_id) ?? notFound("Shipment");
  db.links = db.links.map((l) => (l.id === r.id ? { ...l, view_count: l.view_count + 1, last_viewed_at: nowIso() } : l));
  const docs = visibleDocuments(shipmentDocuments(s.id), r);
  const invoice = shipmentDocuments(s.id).find((d) => d.type_code === "commercial_invoice");
  return {
    workspace: { name: WORKSPACE.name, country: WORKSPACE.country, logo_url: WORKSPACE.logo_url },
    link: { subject_type: r.subject_type, recipient_name: r.recipient_name, expires_at: r.expires_at, allow_download: r.allow_download, note: r.note },
    shipment: {
      ref: s.ref,
      buyer_po_ref: s.buyer_po_ref,
      mode: s.mode,
      origin: s.origin,
      destination: s.destination,
      etd: s.etd,
      eta: s.eta,
      atd: s.atd,
      ata: s.ata,
      carrier: s.carrier,
      vessel: s.vessel,
      voyage: s.voyage,
      goods: s.goods,
      containers: s.containers,
      invoice_value: r.show_commercial && invoice ? { amount: INVOICE_VALUES[s.ref] ?? "0.00", currency: "USD" } : null,
      milestones: shipmentMilestones(s.id)
        .filter((m) => PUBLIC_MILESTONES.includes(m.code))
        .map(({ code, planned_at, actual_at, location }) => ({ code, planned_at, actual_at, location })),
    },
    documents: docs.map((d) => ({ id: d.id, type_label: d.type_label, number: d.number, category: d.category, issued_on: d.issued_on, pages: d.pages, size_bytes: d.size_bytes })),
  };
}

const INVOICE_VALUES: Record<string, string> = { "EXP-2026-0412": "168400.00", "EXP-2026-0418": "92750.00", "EXP-2026-0399": "64300.00", "EXP-2026-0421": "41980.00", "EXP-2026-0388": "77210.00", "EXP-2026-0405": "18600.00" };

export function publicDownload(token: string, documentId: string): DownloadLink {
  const r = openLink(token);
  if (!r.allow_download) fail(403, "Downloads are off", "The sender turned off downloads for this link.", { code: "download_disabled" });
  const doc = documentById(documentId);
  const visible = doc && visibleDocuments(shipmentDocuments(r.shipment_id), r).some((d) => d.id === documentId);
  if (!doc || !visible) return notFound("Document");
  return { url: `/api/v1/public/shares/${token}/files/${documentId}?sig=${newToken().slice(0, 16)}`, expires_at: fromNow(5 * 60_000) };
}
