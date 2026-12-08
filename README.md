# eximflow-frontend

The EximFlow web app: every screen of the "EximFlow — MVP UI" design canvas, built on Next.js 16 · React 19 · TypeScript (strict) · Tailwind v4 · TanStack Query. It runs today against synthetic data (mock mode) and switches to the FastAPI backend with one env var. Conventions and rules: [CLAUDE.md](CLAUDE.md).

## Run it

```
pnpm install
cp .env.example .env.local     # mock data by default
pnpm dev                       # http://localhost:3000
```

Node 23+, pnpm 11. You land on Operations as the demo user (Priya Kapoor, owner at Meridian Exports, Asia/Kolkata).

| Env var | Default | |
|---|---|---|
| `NEXT_PUBLIC_API_MODE` | `mock` | `mock` serves in-browser synthetic data that follows the backend contract; `http` calls the backend |
| `NEXT_PUBLIC_API_URL` | `http://localhost:8000/api/v1` | backend base URL in `http` mode |
| `NEXT_PUBLIC_MOCK_LATENCY_MS` | `250` | simulated latency in mock mode (0 in unit tests) |

`NEXT_PUBLIC_*` values are baked in at build time, so rebuild after changing them.

## Check it

```
pnpm check      # typecheck + lint + unit/component tests + "never say agent" wording check
pnpm e2e        # fresh production build, then every spec at desktop 1440×900 and phone (Pixel 7)
E2E_BASE_URL=http://localhost:3000 pnpm exec playwright test   # against a server you already run
```

CI (`.github/workflows/ci.yml`) runs both jobs on every push and PR. At handover: 304 unit/component tests in 47 files, 176 e2e tests (174 pass; 2 are skipped by design on phone — Approvals filters are hidden there, and ⌘K is desktop-only). Every route is also checked for HTTP status, an `h1`, no console errors, no horizontal scroll at 390px and no "agent" in the page (`tests/e2e/routes.spec.ts`).

## Contract snapshot

`contracts/openapi.json` is a byte-for-byte copy of the backend `dev` contract; `lib/api/schema.d.ts` and `lib/api/operations.gen.ts` are generated from it.

- After a backend API change: `pnpm contract:sync [path]` (default source: the orchestrator's dev-contract copy, or `OPENAPI_URL`) refreshes the snapshot and the client together.
- `pnpm api:check` regenerates both files into a temp dir and fails if they differ from the committed ones. It runs in `pnpm check` and in the CI `check` job.
- Never edit `contracts/`, `lib/api/schema.d.ts` or `lib/api/operations.gen.ts` by hand.

## Screens

| Route | Screen | Canvas board |
|---|---|---|
| `/` | Operations: today's cut-offs, at-risk shipments, live AI line | 1 |
| `/shipments` | Shipments: List / Board / Timeline / Calendar / Map, saved views, new shipment | 8 |
| `/shipments/[id]` | Shipment file: plan and cut-offs, messages, containers, tasks, documents by rule pack | 2 |
| `/documents` | Documents index with review status | — (not on the canvas) |
| `/documents/[id]` | Document review (full screen): highlights, findings, J/K/A shortcuts, correction request → approval | 3 |
| `/approvals` | Approvals: queue + detail, edit in place, reject with reason, ⌘↵ / E / J / K | 4 |
| `/inbox` | Inbox: threads, AI summary and extracted facts, link to shipment/order, reply drafts, held phishing thread | 5 |
| `/purser` | Purser: conversations, streamed answers with steps, blocks and sources, Stop | 6 |
| `/orders` | Orders: grouped List/Board with exact sums, side panel with AI analysis and quotation lines | 9 |
| `/parties` | Parties: directory, detail, country-pack identifiers, document rules, learned facts to confirm | 10 |
| `/payments` | Payments: ageing, invoices, reminders, realisation tracker, incentive claims | 11 |
| `/rule-packs` | Rule packs: editor with a deterministic condition language, AI-suggested rules, test on a shipment | 12 |
| `/automations` | Automations: approval level per automation and per action, never-automatic list, pause all | 7 |
| `/integrations` | Integrations: Tally connector, app grid, connect / manage / sync / disconnect | 15 |
| `/settings` | Settings: company, team and roles, approval limits, numbering, billing, audit log, security | 16 |
| `/onboarding` | Onboarding (full screen): company, connect, import with column mapping, rule packs, team | Onboarding wizard |

## Views, drag and drop and search

Every page that lists records — Operations, Shipments, Orders, Parties, Documents, Approvals, Inbox, Payments — has the same view tabs: **List** (or Split), **Board**, **Timeline**, **Calendar**, plus **Map** on Shipments. The choice is remembered per page (`/me/view-preferences/<page>`). The shared pieces are in [components/views/](components/views/).

- **Board drag and drop** works with a mouse, a touch long-press, or the keyboard (focus a card, Space, ←/→, Space; Esc cancels). A move shows at once, goes through the API, and snaps back with the reason if the server refuses. Groupings that are computed (risk, ageing, deadline…) are locked and say how to move things instead. A drop never sends, files or pays anything.

  | Page | Drag between | Guards (same function in the board and the mock) |
  |---|---|---|
  | Shipments, Operations | stages (`POST /shipments/{id}/transitions`) | one stage forward; no skips or going back; blocked by blocking document findings; customs → at sea needs LEO + sailed |
  | Orders | stages | to Quotation sent / PI issued creates the draft for Approvals; no skips or going back; open questions block quoting |
  | Parties | type, preferred channel | forwarder ↔ CHA; customer ↔ supplier only without open work; banks/carriers fixed; only channels with a contact |
  | Documents | review status | Checked only when every finding is decided; correction requests only from the review |
  | Approvals | assignee | role and approval limit; never approves or rejects |
  | Inbox | status | a held fraud thread can't close; nothing to wait on until a reply is drafted |
  | Payments | collection status | Reminded only via an approved reminder; Promised to pay asks for the date |

- **⌘F / Ctrl+F** focuses the page's search field, which filters every view. Pages without one get an in-app find bar that highlights matches (Enter / Shift+Enter to step, Esc to close). Pressing it again while the field is focused opens the browser's own find.
- **Forms** use the shared `Combobox` / `Select` ([components/ui/combobox.tsx](components/ui/combobox.tsx)) instead of native pickers; New shipment is rebuilt with buyer and port search, cargo chips with DG details, and a live count of the documents the rule packs will require.

The design snapshot (one `.dc.html` per board) lives in [docs/design/](docs/design/). Phone variants are the same routes at 390px.

## How it is built

- `app/(app)/<route>/page.tsx` is a server component (metadata) that renders one client screen from `components/<domain>/`. `app/(focus)/` holds the two full-screen routes.
- `lib/api/<domain>/` = `types.ts` + synthetic `fixtures.ts` + `index.ts` with one interface, an `http` adapter, a `mock` adapter and the TanStack Query hooks. Screens only use the hooks, so switching `NEXT_PUBLIC_API_MODE` needs no UI change.
- Mock mutations change in-memory state, so flows work end to end in the browser: approve an item and it leaves the queue and the sidebar badge drops; send a correction request from Document review and it appears in Approvals. State resets on reload.
- Money is always a decimal string + ISO currency, summed in integer minor units (`lib/api/orders/decimal.ts`, `lib/api/payments/money.ts`); times arrive in UTC and render in the tenant's time zone (`lib/format.ts`).
- Anything that sends, files or pays creates or resolves an approval. Money, bank details, first contact and government filings always ask, in the UI and in the mock.

## Wiring the backend — what is left

1. **Auth.** `lib/auth/session.ts` returns a fixed demo user and no token. Replace it with Clerk (`getAccessToken`, `getTenantId`); `request()` already sends `Authorization: Bearer` and `X-Tenant-Id`. Marked `TODO(verify)`.
2. **Generated types.** When the backend publishes `openapi.json`, run `pnpm api:types` and replace the hand-written `types.ts` files with the generated schema, domain by domain.
3. **Endpoints the UI calls that are not in backend brief §5.** These are the backend's to confirm or rename; each is isolated in its domain's `http` adapter:
   - Shipments: `PATCH /shipments/{id}/tasks/{task_id}`, `POST /shipments/{id}/share`, `POST /shipments/{id}/check`, `?port=` on `GET /shipments`, `GET /shipments/{timeline,calendar,map}`
   - Documents: `GET /documents?status=`, `PATCH /documents/{id}/findings/{finding_id}` `{decision}`, `POST /documents/{id}/correction-request` → `{document, approval_id}`; page images need cookie auth or signed URLs (a plain `<img>` can't send the bearer token)
   - Approvals: `GET /approvals` also returns `auto_approved_today`
   - Inbox / Purser: `POST /inbox/threads/{id}/security {decision}`, `GET /purser/conversations`, `GET /purser/conversations/{id}`, SSE frames `purser_step|purser_token|purser_block|purser_done|purser_error` carrying `conversation_id`
   - Orders / Parties: `POST /orders/{id}/message-draft`, `GET/PUT /me/view-preferences/{page}` (also used by Shipments and Payments)
   - Payments / Rule packs: `GET /payments/reminders`, `POST /payments/reminders/{id}/snooze`, `POST /realisation/{id}/file`, `POST /invoices/{id}/payments`, `POST /payments/exports`, `POST /rule-packs`, `GET /rule-packs/library`, `GET /rule-packs/preview-samples`, `POST /rule-packs/{id}/preview`
   - Automations / Integrations: `DELETE /integrations/{provider}`, `POST /integrations/{provider}/sync`, `POST /integrations/{provider}/waitlist`; `PUT /automations/{key}/policy` also takes `action_type`, `level: null`, `paused`, `dismiss_suggestion`
   - Views and drag and drop: `GET/PUT /me/view-preferences/{operations,documents,approvals,inbox}`, `PATCH /orders/{id} {stage}`, `PATCH /parties/{id} {type}`, `GET /parties/schedule`, `PATCH /documents/{id} {review}`, `POST /approvals/{id}/assign {user_id}`, `PATCH /inbox/threads/{id} {status}`, `PATCH /invoices/{id} {collection_status, promised_on}`, `GET /shipments/calendar?from&to`, a `gates` field on shipment rows; search `?q=` on `/audit`, `/rule-packs`, `/purser/conversations`
   - Settings / Onboarding: `GET/PATCH /tenant`, `GET /users`, `POST /users/invite`, `PATCH /users/{id}`, `GET/PUT /approval-limits`, `GET/PUT /numbering-series`, `POST /exports`, `GET /country-packs`, `GET /billing`, `GET /audit?actor=`, multipart `POST /imports`; a `docs` ("Documentation") role next to §5's roles
4. **Live updates.** `lib/api/stream` opens `EventSource` on `/stream` in http mode; the mock rotates the Operations AI line every 4 s.

## Known gaps

- Not built because the design has no UI for them: undo after send, editing extracted document fields, re-running a document check, @-mentions in Purser.
- Some cross-links point at list pages because the target id doesn't exist in the mock (e.g. Purser's PI and COA links go to `/documents`).
- Small, deliberate departures from the design are listed in the PR description; most follow the product rules (no "I" outside Purser, colour = meaning only, nothing implies an automatic send).
