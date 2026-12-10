# HTTP smoke: the web app against the real backend

*2 Dec 2026, branch `build/fe-all`. The whole app was run in `http` mode against a local `eximflow-backend` (`main`, 356 paths / 487 operations, the same contract as `lib/api/schema.d.ts`). Every route was visited as `demo_owner` and as `demo_viewer`, and every API call was recorded.*

## Result

| | Visits (each as owner and as viewer) |
|---|---|
| Real data, no failing call (except the shell's `GET /me/nav-counts`) | 90 |
| Real data; 409 is the backend's answer and the screen shows it (quotation not priced, uploaded doc has no data to edit) | 2 |
| Screen renders; one or more sections wait on an endpoint the backend doesn't have yet (`// MOCK:`) | 68 |
| Main endpoint missing: the screen shows its error state (`/calendar`, `/integrations/tally`, `/settings/playbooks`) | 3 |
| Endpoint exists but the demo seed has no rows: list renders empty; the detail sample is a handled 404 | 12 |
| Contract gap: template designer preview (below) | 1 |
| **Total** | **176** (every route outside `(dev)` and the catch-all; dynamic routes with 1 to 4 ids) |

No route crashes, none answers an unexpected 404, and no request is blocked by CORS after the fixes below. As the viewer, every 403 lands in the screen's "You don't have access to this" state. Shipments, parties, products, sales (enquiries, quotations, orders), invoices, payments, documents, approvals, inbox, Purser, operations home, activity, notifications, search, settings (users, company, bank accounts, numbering, FX rates, lists, message templates, registrations, audit, approval limits, country packs, profile) and the shipment record tabs (plan, parties, cargo, compliance, customs, documents, freight, tracking, tasks, messages, history) render the seeded demo data. Booking, containers and money render too, except their shipping-instructions and costs sections.

## Fixed in this pass

| Problem | Where | Fix |
|---|---|---|
| Once `/me` loaded, **every** request failed its CORS preflight: the app sent `X-Tenant-Id`, which the API neither reads nor allows (`CORS_HEADERS`) | `lib/api/core/http.ts`, `lib/api/stream/provider.tsx`, `lib/api/documents/http.ts`, `lib/api/sales/documents.ts`, `lib/api/setup/text.ts` | One helper, `tenantHeaders()` in `lib/auth/token.ts`, behind `SEND_TENANT_HEADER = false`; the API takes the workspace from the token. Flip the flag when the backend allows the header. |
| `GET /saved-views?page=<x>` 422 on 27 list pages: the API's `ViewPage` enum is closed (`shipments, orders, payments, parties, inbox, approvals`) | `lib/api/saved-views/index.ts`, `components/patterns/list/saved-views.tsx` | `savedViewsSupported(page)`: in http mode, pages outside the enum don't fetch and don't offer "Save current view". The mock still serves every page. |
| `/shipments/<uuid>/si`, `/packing-list`, `/dg-declaration`, `/consistency` answered 404: the focus layout accepted only references, while the record layout and the API's own links use ids | `app/(focus)/shipments/[id]/layout.tsx` | Uses `isShipmentKey` (reference or id), the same rule as the record layout. |
| Freight tab showed "You don't have access" and "No quotes yet" together after a 403 | `components/shipments/tabs/freight-tab.tsx` | Empty state only when the load succeeded. |

Expected non-2xx calls that the adapters already handle: `GET /products/{id}/dangerous-goods` 404 means no DG data (`null`), and `GET /workspace/deletion-request` 404 means nothing is scheduled (`null`).

## Contract gaps (endpoint exists; the request or the model differs)

- **Template designer (TPL-04, `/settings/templates/[type]/design`).** `POST /document-templates/preview` 422: *"'letterhead_lines' is undefined"*. The designer's block sources (`lib/api/documents/logic/layout.ts`) are written against the mock's template view (`title`, `doc_number`, `letterhead_lines`, `route.vessel`, `currency`, `goods_description`, `packing.packages`, …). The backend renders against its own view (`doc.number`, `letterhead.lines`, `refs`, `transport`, `goods`, `totals`, `packages`, …; `app/services/compose/context.py::build_view`). The backend's built-in sources preview fine (checked with curl). Fix: rewrite the designer's blocks and the mock's `templateView` to the backend's view. This is documents-module work, not an adapter fix, so it isn't done here.
- **Saved views on other pages.** The frontend has list pages the API's `ViewPage` enum doesn't cover yet: bank-submissions, certificates, claims, customs-declarations, documents, forwards, goods-receipts, incentives, invoices, letters-of-credit, licences, price-lists, products, purchase-orders, realisation-requests, realisations, receipts, reminders, remittances, rfqs, sales-enquiries, sales-orders, sales-pipeline, sales-quotations, scrips, stock and vendor-bills. Widening the enum turns them on with no frontend change.
- **`X-Tenant-Id`.** If the backend wants the token/workspace mismatch check (`lib/auth/token.ts`), it has to read the header and add `x-tenant-id` to `CORS_HEADERS`.

## Endpoints missing in the backend (stay `// MOCK:`)

Each of these is called by the http adapter at the path the screen expects and carries a `// MOCK: … not in openapi.json` comment. The screen ids come from the route's screen component.

| Endpoint | Screens | Routes |
|---|---|---|
| `GET /ai/accuracy` | AI-12, desk page | `/ai/accuracy`, `/ai/desks/[desk]` |
| `GET /ai/runs` | AI runs list (`/ai/activity`) | `/ai/activity` |
| `GET /ai/runs/{id}` | AI run detail | `/ai/activity/[runId]` |
| `GET /ai/settings` | Autonomy matrix (`/ai/autonomy`) | `/ai/autonomy` |
| `GET /ai/usage` | AIA-06 | `/settings/ai`, `/settings/ai/usage` |
| `GET /automations/{key}/readiness` | AI-13 (readiness, `/ai/autonomy`) | `/ai/autonomy` |
| `GET /bank-facilities` | BNK-05 | `/settings/bank-facilities` |
| `GET /billing` | SET-16 | `/settings/billing` |
| `GET /billing/invoices` | SET-16 | `/settings/billing` |
| `GET /calendar` | CAL-01 | `/calendar` |
| `GET /claims` | CLM-01 | `/claims` |
| `GET /claims/{id}` | CLM-02 | `/claims/[id]` |
| `GET /compliance/calendar` | CMP-01 | `/compliance` |
| `GET /dashboards` | RPT-01, RPT-15 | `/dashboards`, `/reports`, `/reports/dashboards`, `/reports/schedules` |
| `GET /dashboards/{id}` | RPT-15 | `/reports/dashboards/[id]` |
| `GET /desk-cases` | desk page | `/ai/desks/[desk]` |
| `GET /desk-cases/{id}` | AI-03, AI-11 | `/ai/desks/cases/[caseId]` |
| `GET /desk-cases/{id}/turns` | AI-03, AI-11 | `/ai/desks/cases/[caseId]` |
| `GET /desks` | Desks overview + desk page | `/ai/desks`, `/ai/desks/[desk]` |
| `GET /desks/{desk}/turns` | desk page | `/ai/desks/[desk]` |
| `GET /document-sets/{id}` | DOC-10 | `/document-sets/[id]` |
| `GET /exceptions` | AIA-07 | `/ai/recovery` |
| `GET /external-systems/mcp-grants` | AIA-04 | `/settings/external-systems` |
| `GET /fx-contracts` | FX-02 | `/payments/forwards` |
| `GET /goods-receipts` | GRN-01 | `/purchasing/receipts` |
| `GET /inspections` | QC-01, QC-02, STK-02, STK-03 | `/stock/lots/[id]` |
| `GET /insurance-declarations` | INS-01 | `/settings/insurance` |
| `GET /insurance-policies` | INS-01 | `/settings/insurance` |
| `GET /integrations/tally` (405: only `POST …/connect`, `POST …/sync`, `DELETE` exist) | TLY-01 | `/integrations`, `/integrations/tally` |
| `GET /integrations/tally/mappings` | TLY-01 | `/integrations/tally` |
| `GET /integrations/tally/sync-log` | TLY-01 | `/integrations/tally` |
| `GET /licences` | LIC-01 | `/licences` |
| `GET /licences/{id}` | LIC-02 | `/licences/[id]` |
| `GET /locations` | SET-05 | `/settings/locations` |
| `GET /lots` | GRN-01, STK-01, STK-03 | `/stock` |
| `GET /lots/{id}` | QC-01, QC-02, STK-02, STK-03 | `/stock/lots/[id]`, `/stock/lots/[id]/coa` |
| `GET /me/nav-counts` | shell (every page: sidebar counts) | all |
| `GET /me/sessions` | SET-15, SET-17 | `/settings/security` |
| `GET /parties/{id}/screenings` | PTY-03, PTY-03a, PTY-12 | `/parties/[id]`, `/parties/[id]/[tab]` |
| `GET /playbooks` | TSK-03 | `/settings/playbooks` |
| `GET /portal-uploads` | SET-06b | `/settings/outside-people` |
| `GET /portal/me` | POR-02, POR-03, POR-04, POR-05, POR-06 | `/portal`, `/portal/purchase-orders/[id]`, `/portal/shipments/[id]` |
| `GET /portal/purchase-orders/{id}` | POR-06 | `/portal/purchase-orders/[id]` |
| `GET /portal/shipments/{id}` | POR-02, POR-03, POR-04 | `/portal/shipments/[id]` |
| `GET /products/{id}/specs` | PRD-03, PRD-03a, PRD-04, PRD-06 | `/products/[id]/specs` |
| `GET /products/{id}/suppliers` | PRD-03, PRD-03a, PRD-04, PRD-06 | `/products/[id]/suppliers` |
| `GET /public/shares/{id}` | POR-01 | `/s/[token]` |
| `GET /purchasing/rfqs` | RFQ-01 | `/purchasing/rfqs` |
| `GET /realisation-requests` | RLS-05 | `/payments/realisation/requests` |
| `GET /regulatory-watch/proposals` | AIA-03 | `/ai/regulatory-watch` |
| `GET /report-schedules` | RPT-01, RPT-15 | `/reports`, `/reports/schedules` |
| `GET /reports` | RPT-01, RPT-02, RPT-03, RPT-04, RPT-05, RPT-06, RPT-07, RPT-08, RPT-09, RPT-10, RPT-11, RPT-12, RPT-13, RPT-14, RPT-15 | `/reports`, `/reports/[key]`, `/reports/schedules` |
| `GET /roles/custom` | SET-07 | `/settings/roles` |
| `GET /screening-lists` | SCR-01 | `/compliance/screening` |
| `GET /screenings` | SCR-01 | `/compliance/screening` |
| `GET /scrips` | INC-03 | `/payments/incentives/scrips` |
| `GET /share-links` | SHP-21 | `/share-links` |
| `GET /shipments/{id}/consistency` | DOC-09 | `/shipments/[id]/consistency` |
| `GET /shipments/{id}/costs` | SHP-03i | `/shipments/[id]/money` |
| `GET /shipments/{id}/dg-declaration` | SHP-20 | `/shipments/[id]/dg-declaration` |
| `GET /shipments/{id}/margin` | MRG-01 | `/payments/margin` |
| `GET /shipments/{id}/shipping-instructions` | SHP-03d, SHP-03e, SHP-13, SHP-20 | `/shipments/[id]/booking`, `/shipments/[id]/containers`, `/shipments/[id]/dg-declaration`, `/shipments/[id]/si` |
| `GET /shipments/{id}/trips` | SHP-03a, SHP-18 | `/shipments/[id]` |
| `GET /templates/{type}/variants` | TPL-01, TPL-02, TPL-03, TPL-04 | `/settings/templates`, `/settings/templates/[type]` |
| `GET /vendor-bills` | CST-01 | `/payments/costs` |
| `GET /voice-notes` | AIA-02 | `/ai/voice-notes` |
| `GET /warehouses` | GRN-01, STK-01, STK-03 | `/purchasing/receipts`, `/stock` |
| `GET /workspace/external-users` | SET-06b | `/settings/outside-people` |
| `GET /workspace/onboarding` | ONB-01 | `/onboarding` |
| `GET /workspace/security` | SET-15, SET-17 | `/settings/security` |
## Not exercised: the demo seed has no rows

The endpoint exists and the list screen renders empty; the detail was visited with a mock id, and the 404 lands in the screen's not-found state. Seeding rows for these in `app.seed demo` would let the next smoke cover the detail screens:

letters of credit (`/letters-of-credit/[id]` and its 5 tabs) · bank submissions · customs declarations (`/customs/[id]`) · purchase orders (`/purchasing/orders/[id]`, preview) · price lists · AI skills (`/settings/ai/skills/[id]`) · registrations · tasks.

## How it was run

```
# backend (eximflow-backend)
make up && make migrate
uv run python -m app.seed reference && uv run python -m app.seed demo          # both idempotent
CORS_ORIGINS='["http://localhost:3000","http://localhost:3098"]' LLM_PROVIDER_MODE=fake EMBEDDING_PROVIDER=fake \
  DYLD_FALLBACK_LIBRARY_PATH=/opt/homebrew/lib uv run uvicorn app.main:app --port 8000

# web app (this repo)
NEXT_PUBLIC_API_MODE=http NEXT_PUBLIC_API_URL=http://localhost:8000/api/v1 pnpm dev --port 3098
node scripts/http-smoke.mjs demo_owner smoke-owner.json      # then demo_viewer
```

The fake auth token is `Bearer fake:org_demo_meridian:<subject>`; the demo sign-in sets it from the `ef_demo_subject` cookie. LLM and embeddings run as fakes, so AI features answer with fake output and cost nothing. `scripts/http-smoke.mjs` takes dynamic-route ids from the API and writes one JSON record per visit (status, h1, error text, failing calls with bodies, console errors).

Write flows are covered by `--writes` (see CI below); this pass itself covered reads and rendering. The 68 "partial" routes are complete only when their `// MOCK:` endpoints ship.

## CI: the `smoke` job

The `smoke` job in `.github/workflows/ci.yml` runs on every push to `dev` and every PR into `dev`. It checks out `Eximflow/eximflow-backend@dev` next to this repo, starts it with fake providers and the demo seed, runs this app in `http` mode, runs the smoke three times (owner, viewer, owner `--writes`) and compares each result with `docs/build/smoke-baseline.json`. It needs no secrets and times out at 40 minutes. The three result files, `backend.log` and `web.log` are uploaded as the `http-smoke` artifact.

**What fails the job** (`scripts/smoke-compare.mjs`): a route with a failing API call that its baseline entry doesn't list, or a route that shows its error state (error text, navigation error, 4xx/5xx page) without `@error` in its entry. Failing calls are compared as `METHOD path status` with ids replaced by `{id}` and the query dropped. A route the run **skipped** (no sample, or a write whose input write failed) and a route listed in the baseline that the run no longer has also fail, unless the baseline entry says `@skipped`: a skip must not hide a break. A route that got better passes and prints `baseline can shrink: …`.

**Key writes** (`--writes`, API only, no browser; records are `write:<step>` routes): create a party, a product, an enquiry and a quotation (priced below cost so its margin needs approval), request and decide that margin approval (`If-Match` from the quotation's version), upload a PDF to the demo shipment, add a comment and a task. Creates send an `Idempotency-Key`. Each write checks its status and then that the record is in its list (`verify` in the JSON; the approvals check the status the response reports). A write whose input came from a failed earlier write is `skipped`.

### Run the job's steps locally

```
# 1. backend (in eximflow-backend, branch dev)
docker compose up -d --wait postgres redis qdrant rustfs
uv sync --frozen && make migrate
uv run python -m app.seed reference && uv run python -m app.seed demo
APP_ENV=development AUTH_PROVIDER=fake LLM_PROVIDER_MODE=fake EMBEDDING_PROVIDER=fake \
  CORS_ORIGINS='["http://localhost:3098"]' uv run uvicorn app.main:app --port 8000

# 2. web app (this repo)
NEXT_PUBLIC_API_MODE=http NEXT_PUBLIC_API_URL=http://localhost:8000/api/v1 pnpm build
pnpm start --port 3098   # the job builds and starts the production build; `pnpm dev --port 3098` also works locally

# 3. smoke, then compare (one browser run at a time)
mkdir -p smoke-out
node scripts/http-smoke.mjs demo_owner smoke-out/smoke-owner.json
node scripts/http-smoke.mjs demo_viewer smoke-out/smoke-viewer.json
node scripts/http-smoke.mjs demo_owner smoke-out/smoke-writes.json --writes
node scripts/smoke-compare.mjs smoke-out/smoke-owner.json docs/build/smoke-baseline.json demo_owner
node scripts/smoke-compare.mjs smoke-out/smoke-viewer.json docs/build/smoke-baseline.json demo_viewer
node scripts/smoke-compare.mjs smoke-out/smoke-writes.json docs/build/smoke-baseline.json demo_owner
```

If the backend fails its migration for the screening role, create it before `make migrate`: `CREATE ROLE eximflow_screening_lists NOLOGIN NOBYPASSRLS;` (the compose init script does this on a fresh volume; the job also creates it when missing).

### Regenerate the baseline

Run steps 1 to 3 (the smokes, not the compares), then write each run's failures into its section. `--init` replaces the routes a run visited and keeps the rest, so owner reads and owner writes share the `demo_owner` section:

```
node scripts/smoke-compare.mjs --init smoke-out/smoke-owner.json  docs/build/smoke-baseline.json demo_owner
node scripts/smoke-compare.mjs --init smoke-out/smoke-writes.json  docs/build/smoke-baseline.json demo_owner
node scripts/smoke-compare.mjs --init smoke-out/smoke-viewer.json  docs/build/smoke-baseline.json demo_viewer
```

Review the diff before committing: every line is a call or screen that is allowed to fail today (`// MOCK:` endpoints, handled 404s and 403s for the viewer, `@error` for screens that show their error state, `@skipped` for routes with no sample in the demo data). When a ticket makes one work, delete its line when the job prints `baseline can shrink`. The baseline starts with empty sections: until the first real run is written into it, the job fails on every known gap.

## Per-route results

`ok` = real data and no failing call except the shell's `GET /me/nav-counts` (missing). `partial` = renders; listed endpoints are missing (`// MOCK:`). Viewer `ok` on settings pages often means the page shows "You don't have access" without calling anything.

| Route | Owner | Viewer | Failing calls (besides `/me/nav-counts`) |
|---|---|---|---|
| `/` | ok | ok |  |
| `/activity` | ok | ok |  |
| `/ai/accuracy` | partial | partial | GET /ai/accuracy 404 |
| `/ai/activity` | partial | partial | GET /ai/runs 404 |
| `/ai/activity/e3000000-0000-4000-8000-000000000009` | partial | partial | GET /ai/runs/{id} 404 |
| `/ai/autonomy` | partial | partial | GET /ai/settings 404; GET /automations/{key}/readiness 404 |
| `/ai/desks` | partial | partial | GET /desks 404 |
| `/ai/desks/cases/dc000000-0000-4000-8000-0000000001a2` | partial | partial | GET /desk-cases/{id} 404; GET /desk-cases/{id}/turns 404 |
| `/ai/desks/logistics` | partial | partial | GET /ai/accuracy 404; GET /desk-cases 404; GET /desks 404; GET /desks/{desk}/turns 404 |
| `/ai/memory` | ok | ok |  |
| `/ai/recovery` | partial | partial | GET /exceptions 404 |
| `/ai/regulatory-watch` | partial | partial | GET /regulatory-watch/proposals 404 |
| `/ai/voice-notes` | partial | partial | GET /voice-notes 404 |
| `/approvals` | ok | ok, 403 shown | viewer 403: GET /settings/approval-limits |
| `/automations` | ok | ok |  |
| `/bank-submissions` | ok | ok |  |
| `/bank-submissions/9bb1b2d6-2e69-4687-a973-6ee44876d0a5` | no demo row | no demo row | GET /bank-submissions/{id} 404 |
| `/calendar` | missing endpoint | missing endpoint | GET /calendar 404 |
| `/claims` | partial | partial | GET /claims 404 |
| `/claims/0190f0d4-6000-7000-9000-000000000005` | partial | partial | GET /claims/{id} 404 |
| `/compliance` | partial | partial | GET /compliance/calendar 404 |
| `/compliance/screening` | partial | partial | GET /screening-lists 404; GET /screenings 404 |
| `/customs` | ok | ok |  |
| `/customs/ead62469-e4b6-40ba-8e06-573f7da55dd0` | no demo row | no demo row | GET /customs-declarations/{id} 404 |
| `/customs/jobs/01a2315c-d594-77c2-8a25-b9f3724b3494` | ok | ok |  |
| `/dashboards` | partial | partial | GET /dashboards 404 |
| `/document-sets/5eb46ce9-7f71-4e14-8077-f7d370a06326` | partial | partial | GET /document-sets/{id} 404 |
| `/documents` | ok | ok |  |
| `/documents/01a2315d-ad43-7331-ac90-fa9ade2693b8` | ok | ok |  |
| `/documents/01a2315d-ad43-7331-ac90-fa9ade2693b8/edit` | ok (409 handled) | ok (409 handled) | GET /documents/{id}/data 409 |
| `/documents/01a2315d-ad43-7331-ac90-fa9ade2693b8/review` | ok | ok |  |
| `/inbox` | ok | ok |  |
| `/integrations` | partial | partial | GET /integrations/tally 405 |
| `/integrations/tally` | missing endpoint | missing endpoint | GET /integrations/tally 405; GET /integrations/tally/mappings 404; GET /integrations/tally/sync-log 404 |
| `/invite/inv-demo-token` | ok | ok |  |
| `/letters-of-credit` | ok | ok |  |
| `/letters-of-credit/35a94d04-8afe-4053-8bd0-ed5af77f89d1` | no demo row | no demo row | GET /letters-of-credit/{id} 404 |
| `/letters-of-credit/35a94d04-8afe-4053-8bd0-ed5af77f89d1/a…` | no demo row | no demo row | GET /letters-of-credit/{id} 404 |
| `/letters-of-credit/35a94d04-8afe-4053-8bd0-ed5af77f89d1/d…` | no demo row | no demo row | GET /letters-of-credit/{id} 404 |
| `/letters-of-credit/35a94d04-8afe-4053-8bd0-ed5af77f89d1/p…` | no demo row | no demo row | GET /letters-of-credit/{id} 404 |
| `/letters-of-credit/35a94d04-8afe-4053-8bd0-ed5af77f89d1/s…` | no demo row | no demo row | GET /letters-of-credit/{id} 404 |
| `/letters-of-credit/35a94d04-8afe-4053-8bd0-ed5af77f89d1/u…` | no demo row | no demo row | GET /letters-of-credit/{id} 404 |
| `/licences` | partial | ok | GET /licences 404 |
| `/licences/00000000-0000-4000-8022-000000000001` | partial | ok | GET /licences/{id} 404 |
| `/notifications` | ok | ok |  |
| `/onboarding` | partial | partial | GET /workspace/onboarding 404 |
| `/orders` | ok | ok |  |
| `/parties` | ok | ok |  |
| `/parties/01a2315c-b5ce-7104-a2fb-a1275f52ee92` | partial | partial | GET /parties/{id}/screenings 404 |
| `/parties/01a2315c-b5ce-7104-a2fb-a1275f52ee92/bank` | partial | partial | GET /parties/{id}/screenings 404 |
| `/parties/01a2315c-b5ce-7104-a2fb-a1275f52ee92/contacts` | partial | partial | GET /parties/{id}/screenings 404 |
| `/payments` | ok | ok |  |
| `/payments/ageing` | ok | ok |  |
| `/payments/costs` | partial | ok | GET /vendor-bills 404 |
| `/payments/forwards` | partial | ok | GET /fx-contracts 404 |
| `/payments/incentives` | ok | ok |  |
| `/payments/incentives/scrips` | partial | ok | GET /scrips 404 |
| `/payments/invoices` | ok | ok |  |
| `/payments/invoices/01a2315c-d843-76c4-8479-4e7b3be7ead6` | ok | ok |  |
| `/payments/margin` | partial | ok | GET /shipments/{id}/margin 404 |
| `/payments/realisation` | ok | ok |  |
| `/payments/realisation/certificates` | ok | ok |  |
| `/payments/realisation/irm` | ok | ok |  |
| `/payments/realisation/requests` | partial | ok | GET /realisation-requests 404 |
| `/payments/receipts` | ok | ok |  |
| `/payments/reminders` | ok | ok |  |
| `/portal` | partial | partial | GET /portal/me 404 |
| `/portal/purchase-orders/0190f0d4-9200-7000-9000-000000000…` | partial | partial | GET /portal/me 404; GET /portal/purchase-orders/{id} 404 |
| `/portal/shipments/0190f0d4-2000-7000-9000-000000000002` | partial | partial | GET /portal/me 404; GET /portal/shipments/{id} 404 |
| `/price-lists` | ok | ok |  |
| `/price-lists/00000021-0000-7000-8000-000000000001` | no demo row | no demo row | GET /price-lists/{id} 404 |
| `/print/gallery` | ok | ok |  |
| `/print/invoice/01a2315c-d843-76c4-8479-4e7b3be7ead6` | ok | ok |  |
| `/products` | ok | ok |  |
| `/products/01a2315c-b7c9-73fd-865f-d281800368bc` | ok | ok |  |
| `/products/01a2315c-b7c9-73fd-865f-d281800368bc/certificates` | ok | ok |  |
| `/products/01a2315c-b7c9-73fd-865f-d281800368bc/classifica…` | ok | ok |  |
| `/products/01a2315c-b7c9-73fd-865f-d281800368bc/dg` | ok | ok |  |
| `/products/01a2315c-b7c9-73fd-865f-d281800368bc/packing` | ok | ok |  |
| `/products/01a2315c-b7c9-73fd-865f-d281800368bc/prices` | ok | ok |  |
| `/products/01a2315c-b7c9-73fd-865f-d281800368bc/specs` | partial | partial | GET /products/{id}/specs 404 |
| `/products/01a2315c-b7c9-73fd-865f-d281800368bc/suppliers` | partial | partial | GET /products/{id}/suppliers 404 |
| `/purchasing/orders` | ok | ok |  |
| `/purchasing/orders/00000041-0000-7000-8000-000000000001` | no demo row | no demo row | GET /orders/purchase-orders/{id} 404 |
| `/purchasing/orders/00000041-0000-7000-8000-000000000001/p…` | no demo row | no demo row | GET /orders/purchase-orders/{id} 404 |
| `/purchasing/orders/new` | ok | ok |  |
| `/purchasing/receipts` | partial | partial | GET /goods-receipts 404; GET /warehouses 404 |
| `/purchasing/rfqs` | partial | partial | GET /purchasing/rfqs 404 |
| `/purser` | ok | ok |  |
| `/reports` | partial | partial | GET /dashboards 404; GET /report-schedules 404; GET /reports 404 |
| `/reports/ageing` | partial | partial | GET /reports 404 |
| `/reports/dashboards` | partial | partial | GET /dashboards 404 |
| `/reports/dashboards/72646200-0000-4000-8000-000000000001` | partial | partial | GET /dashboards/{id} 404 |
| `/reports/order-book` | partial | partial | GET /reports 404 |
| `/reports/realisation` | partial | partial | GET /reports 404 |
| `/reports/schedules` | partial | partial | GET /dashboards 404; GET /report-schedules 404; GET /reports 404 |
| `/reports/shipments` | partial | partial | GET /reports 404 |
| `/reset` | ok | ok |  |
| `/rule-packs` | ok | ok |  |
| `/s/Rw7kQm2pX9vLc4Hn8sT3bZ6yJd5fGa2E` | partial | partial | GET /public/shares/{id} 404 |
| `/sales` | ok | ok |  |
| `/sales/enquiries` | ok | ok |  |
| `/sales/enquiries/01a2315d-ad85-74de-a03a-5fd471ab0e66` | ok | ok |  |
| `/sales/orders` | ok | ok |  |
| `/sales/orders/01a2315c-ba69-72c0-97d4-e397a391fd10` | ok | ok |  |
| `/sales/orders/01a2315c-ba69-72c0-97d4-e397a391fd10/docume…` | ok | ok |  |
| `/sales/orders/01a2315c-ba69-72c0-97d4-e397a391fd10/history` | ok | ok |  |
| `/sales/orders/01a2315c-ba69-72c0-97d4-e397a391fd10/lines` | ok | ok |  |
| `/sales/orders/01a2315c-ba69-72c0-97d4-e397a391fd10/payments` | ok | ok |  |
| `/sales/orders/01a2315c-ba69-72c0-97d4-e397a391fd10/proforma` | ok | ok |  |
| `/sales/orders/01a2315c-ba69-72c0-97d4-e397a391fd10/profor…` | ok | ok |  |
| `/sales/orders/01a2315c-ba69-72c0-97d4-e397a391fd10/purcha…` | ok | ok |  |
| `/sales/orders/01a2315c-ba69-72c0-97d4-e397a391fd10/shipme…` | ok | ok |  |
| `/sales/quotations` | ok | ok |  |
| `/sales/quotations/01a2315d-adba-7228-8c1e-9c5d60f6b992` | ok | ok |  |
| `/sales/quotations/01a2315d-adba-7228-8c1e-9c5d60f6b992/co…` | ok | ok |  |
| `/sales/quotations/01a2315d-adba-7228-8c1e-9c5d60f6b992/pr…` | ok (409 handled) | ok (409 handled) | POST /documents/generate/preview 409 |
| `/search` | ok | ok |  |
| `/settings` | ok | ok |  |
| `/settings/ai` | partial | partial | GET /ai/usage 404 |
| `/settings/ai/skills` | ok | ok |  |
| `/settings/ai/skills/5c000000-0000-4000-8000-000000000002` | no demo row | no demo row | GET /skills/{id} 404 |
| `/settings/ai/usage` | partial | partial | GET /ai/usage 404 |
| `/settings/approval-limits` | ok | ok |  |
| `/settings/audit` | ok | ok |  |
| `/settings/bank-accounts` | ok | ok |  |
| `/settings/bank-facilities` | partial | ok | GET /bank-facilities 404 |
| `/settings/billing` | partial | ok | GET /billing 404; GET /billing/invoices 404 |
| `/settings/company` | ok | ok |  |
| `/settings/country-packs` | ok | ok |  |
| `/settings/data` | ok | ok |  |
| `/settings/data/import` | ok | ok, 403 shown | viewer 403: GET /imports/templates/parties |
| `/settings/external-systems` | partial | ok | GET /external-systems/mcp-grants 404 |
| `/settings/fx-rates` | ok | ok |  |
| `/settings/insurance` | partial | ok | GET /insurance-declarations 404; GET /insurance-policies 404 |
| `/settings/lists` | ok | ok |  |
| `/settings/locations` | partial | ok | GET /locations 404 |
| `/settings/message-templates` | ok | ok |  |
| `/settings/numbering` | ok | ok |  |
| `/settings/outside-people` | partial | ok | GET /portal-uploads 404; GET /workspace/external-users 404 |
| `/settings/playbooks` | missing endpoint | ok | GET /playbooks 404 |
| `/settings/profile` | ok | ok |  |
| `/settings/registrations` | ok | ok |  |
| `/settings/roles` | partial | ok | GET /roles/custom 404 |
| `/settings/security` | partial | ok | GET /me/sessions 404; GET /workspace/security 404 |
| `/settings/templates` | partial | ok | GET /templates/{type}/variants 404 |
| `/settings/templates/CI` | partial | ok | GET /templates/{type}/variants 404 |
| `/settings/templates/CI/design` | contract gap | ok, 403 shown | POST /document-templates/preview 422 · viewer 403: GET /document-templates, GET /document-templates/builtin |
| `/settings/users` | ok | ok |  |
| `/share-links` | partial | partial | GET /share-links 404 |
| `/shipments` | ok | ok |  |
| `/shipments/01a2315c-d594-77c2-8a25-b9f3724b3494` | partial | partial | GET /shipments/{id}/trips 404 · viewer 403: GET /shipments/{id}/exceptions |
| `/shipments/01a2315c-d594-77c2-8a25-b9f3724b3494/booking` | partial | partial | GET /shipments/{id}/shipping-instructions 404 |
| `/shipments/01a2315c-d594-77c2-8a25-b9f3724b3494/cargo` | ok | ok |  |
| `/shipments/01a2315c-d594-77c2-8a25-b9f3724b3494/compliance` | ok | ok |  |
| `/shipments/01a2315c-d594-77c2-8a25-b9f3724b3494/consistency` | partial | partial | GET /shipments/{id}/consistency 404 |
| `/shipments/01a2315c-d594-77c2-8a25-b9f3724b3494/containers` | partial | partial | GET /shipments/{id}/shipping-instructions 404 |
| `/shipments/01a2315c-d594-77c2-8a25-b9f3724b3494/customs` | ok | ok |  |
| `/shipments/01a2315c-d594-77c2-8a25-b9f3724b3494/dg-declar…` | partial | partial | GET /shipments/{id}/dg-declaration 404; GET /shipments/{id}/shipping-instructions 404 |
| `/shipments/01a2315c-d594-77c2-8a25-b9f3724b3494/documents` | ok | ok |  |
| `/shipments/01a2315c-d594-77c2-8a25-b9f3724b3494/freight` | ok | ok, 403 shown | viewer 403: GET /freight-quotes |
| `/shipments/01a2315c-d594-77c2-8a25-b9f3724b3494/history` | ok | ok |  |
| `/shipments/01a2315c-d594-77c2-8a25-b9f3724b3494/messages` | ok | ok |  |
| `/shipments/01a2315c-d594-77c2-8a25-b9f3724b3494/money` | partial | ok | GET /shipments/{id}/costs 404 |
| `/shipments/01a2315c-d594-77c2-8a25-b9f3724b3494/packing-l…` | ok | ok |  |
| `/shipments/01a2315c-d594-77c2-8a25-b9f3724b3494/parties` | ok | ok |  |
| `/shipments/01a2315c-d594-77c2-8a25-b9f3724b3494/si` | partial | partial | GET /shipments/{id}/shipping-instructions 404 |
| `/shipments/01a2315c-d594-77c2-8a25-b9f3724b3494/tasks` | ok | ok |  |
| `/shipments/01a2315c-d594-77c2-8a25-b9f3724b3494/tracking` | ok | ok, 403 shown | viewer 403: GET /shipments/{id}/exceptions |
| `/shipments/EXP-0418` | partial | partial | GET /shipments/{id}/trips 404 · viewer 403: GET /shipments/{id}/exceptions |
| `/sign-in` | ok | ok |  |
| `/sign-up` | ok | ok |  |
| `/stock` | partial | partial | GET /lots 404; GET /warehouses 404 |
| `/stock/lots/00000064-0000-7000-8000-000000000001` | partial | partial | GET /inspections 404; GET /lots/{id} 404 |
| `/stock/lots/00000064-0000-7000-8000-000000000001/coa` | partial | partial | GET /lots/{id} 404 |
| `/tasks` | ok | ok |  |
