# EximFlow frontend plan

*2 Dec 2026. The plan for the whole web app, `eximflow-frontend`: how it is built, how it looks and feels, every screen, and how frontend waves run side by side with the backend. Product direction: **global from day 1** (any country; India is one country pack among many) and **the full agentic AI layer from day 1**, with a manual way to do everything.*

Read with:
- the backend repo's `docs/product/BUILD_PLAN.md` (all 215 Build Map capabilities and their backend waves), `SCREEN_INVENTORY.md` (322 screens, ids like `SHP-03e`), `API_PLAN.md` (each screen's endpoints), `SCOPE_OF_WORK.md` §6 (navigation);
- this repo's `CLAUDE.md` (rules), `docs/design/` (design canvas "EximFlow — MVP UI", 17 boards) and `docs/frontend-patterns.md` (written by wave F0: how to build a screen);
- the module specs in [`docs/frontend/modules/`](frontend/modules/), one file per screen group A–W: every screen, its layout, data, states and acceptance.

---

## 1. What we are building

EximFlow is the back office of a trading company: one record per trade from enquiry to cash, documents generated from that record, every deadline watched, and AI that reads, checks, drafts and chases, with a person approving anything that leaves the company. The users are owners, sales, operations, purchasing and finance people at 5–200-person exporters, importers and merchant traders anywhere in the world. They live in email, WhatsApp and Excel today. The web app has to feel **faster and calmer than Excel**, **more trustworthy than email**, and **more capable than a person with three spreadsheets open**.

### The quality bar ("premium modern")

| Quality | What it means in this product | How we check it |
|---|---|---|
| Fast | Every click answers in < 100 ms (optimistic updates, prefetch on hover, cached lists); a warm page loads in < 1 s; nothing blocks while saving | INP < 200 ms, LCP < 2.0 s on mid-range laptop + 4G profile, in CI (Lighthouse on key routes) |
| Calm | One warm neutral canvas, white panels, one action blue; colour only for meaning; generous whitespace around dense data; no decoration | Design review per wave against the canvas; "colour = meaning" lint on tone classes |
| Dense but readable | Tables of 50 rows fit a laptop screen without feeling cramped; money aligns on the decimal; codes in mono | Compact (36 px) and comfortable (44 px) row densities; tabular numbers everywhere |
| Keyboard-first | ⌘K for everything, J/K to move, E to edit, A to approve, ⌘Enter to save, ? for shortcuts; no task needs the mouse | Playwright keyboard-only runs of each phase's acceptance flow |
| Trustworthy | Exact money, explicit currency and time zone, every change in History, every AI suggestion with evidence and confidence, "Hidden for your role" instead of silent gaps | Unit tests on formatting; e2e on History and permissions |
| Alive | Changes from colleagues, automations and carriers appear live (SSE); countdowns tick; nothing needs a reload | SSE e2e: change in one browser shows in another within 2 s |
| Global | Any language (incl. right-to-left), any currency, any time zone, labels and forms that follow each country's rules | Pseudo-locale and RTL screenshot tests; pack-driven form tests |
| AI that earns trust | AI work is visible, explainable, reversible and switchable; it fills the same forms people use | Every AI surface has an AI-off test and an evidence test |

Reference qualities (not designs to copy): the speed and keyboard flow of Linear, the clarity of money of Stripe, the flexible records and views of Attio, the calm of Notion.

---

## 2. Architecture

| Layer | Choice | Notes |
|---|---|---|
| Framework | Next.js 16 App Router, React 19, TypeScript strict | Read `node_modules/next/dist/docs/` before using an API (AGENTS.md) |
| Route groups | `(app)` with the shell · `(focus)` full-screen work surfaces · `(auth)` sign-in/up · `(public)` share links and portals (P1/P2) · `(dev)` component catalogue, internal only | |
| Rendering | Server components for route shells, metadata and first-paint prefetch; client components for interactive screens | Keep client bundles per route small; dynamic-import heavy panels (PDF viewer, map, charts, rich text) |
| Server state | TanStack Query 5; query keys derived from the OpenAPI operationId + params; SSE events invalidate keys | One `useXxx` hook per operation, generated or hand-written on the generated client |
| API client | Types generated from the backend's `openapi.json` (`pnpm api:types`); one request layer (auth, problem+json errors, ETag/If-Match, Idempotency-Key, cursor pagination) | Mocks only for endpoints that don't exist yet, marked `// MOCK: <endpoint>`; removed when the endpoint ships |
| URL state | Filters, sort, grouping, view, selected record and open drawer live in the URL (shareable, back button works) | `useSearchParams`-backed hooks |
| Forms | Schema-driven (zod from the OpenAPI schemas where possible); server validation errors map to fields; dirty-state guard on navigation | Large editors (quotation, SO, packing list) use a grid editor (see §5.6) |
| Tables | Headless table + row virtualisation for > 200 rows | One `DataTable` component for every list |
| Auth | Clerk (organisations = workspaces) in production; development "demo sign-in" with the backend's fake tokens | Session exposes token, `/me`, permissions, workspace, AI features |
| Live updates | `GET /stream` (SSE with replay) → query invalidation + toasts for things that need attention | Reconnect with backoff; "Reconnecting…" indicator |
| i18n | ICU message catalogues; every string through `t()`; locale-aware formatting in `lib/format.ts`; RTL via logical CSS properties | From F0 onward; no hard-coded UI strings (CI check) |
| Feature gates | Permissions from `/me`; AI features from `GET /ai/features`; country packs from `GET /country-packs` | Hide what a role can't do; show "Hidden for your role" where data is withheld |
| Errors and telemetry | Problem+json → typed errors with user-facing copy; error boundary per route; web vitals + errors to the observability tool (owner decision) | No customer data in logs or analytics |
| Testing | Vitest + Testing Library (units, components), Playwright (e2e per phase acceptance flow, keyboard runs, RTL and phone runs, visual snapshots, axe accessibility) | `pnpm check` is the gate |

New dependencies are allowed with a note (repo rule 8). Expected: an i18n library, a headless table, a virtualiser, a form library, a chart library, a PDF viewer, a map library, a rich-text editor for comments. Each is chosen in its wave after checking current docs, size and licence (no AGPL).

### Folder layout (additions to today's)

```
app/(app)/<module>/…             pages per SCOPE_OF_WORK §6 navigation
app/(focus)/…                    document review, document editor, packing-list builder, onboarding, import wizard
app/(auth)/…                     sign-in, sign-up, invitations
app/(public)/…                   share links (P1), portals (P2)
app/(dev)/ui/…                   component catalogue (not routed in production)
components/ui/                   primitives (§3.6)
components/patterns/             shared patterns W (§5): list page, record page, history, files, comments, tasks, export…
components/ai/                   AI surfaces (§6): marks, suggestions, evidence, desks, runs, approvals
components/<module>/             module screens
lib/api/                         generated schema, request layer, per-domain hooks
lib/i18n/  messages/<locale>.json
lib/format.ts  lib/tone.ts  lib/permissions.ts  lib/packs.ts
```

---

## 3. Design system

The visual language is the design canvas's (tokens v3, eximflow brand). This section extends it to everything the product needs.

### 3.1 Brand and character

- **Logo:** the eximflow loop. Cyan → blue ribbon = import, coral ribbon = export. Wordmark Poppins SemiBold, "exim" navy + "flow" cyan → blue. Used in the sidebar head, sign-in, documents' footer (optional) and favicon.
- **Character:** a well-run ship's office. Calm, precise, quietly confident. Warm off-white canvas, crisp white panels, navy ink. One action blue. Status colours only when something needs a decision. The AI gradient only where AI did the work.

### 3.2 Colour

| Token | Light | Dark (new) | Use |
|---|---|---|---|
| canvas | `#F4F4F1` | `#0F1520` | page background |
| panel | `#FFFFFF` | `#161E2B` | cards, tables, drawers |
| subtle / sunken | `#FAFAF8` / `#FCFCFA` | `#1B2433` / `#131A26` | headers, inputs, zebra |
| hairline / line | `#EDEDE8` / `#E8E8E3` | `#253042` / `#2C384C` | dividers, borders |
| ink 1–6 | `#1F2A3A` … `#D4D4D0` | `#E6EAF0` … `#3A465A` | text hierarchy |
| navy | `#253042` | `#253042` | sidebar in dark, brand |
| action | `#1673C8` (hover `#115EA6`, tint `#E8F3FB`) | `#4C9BE8` (tint `#14304D`) | primary buttons, links, focus, selection |
| block / warn / ok | `#DC2626` / `#D97706` / `#16A34A` (+ ink, tint, line) | lighter variants at 4.5:1 | blocking, needs attention, done |
| AI gradient | cyan `#12C8E6` → blue `#1586D2` → coral `#F97D5B` | same | AI mark and AI-authored content only |

Rules: colour carries meaning only (block = can't proceed, warn = needs attention soon, ok = done/healthy, action = you can act). Never colour a whole row; use a 6 px dot or a label. Colours that must be told apart also differ in lightness. Every text pair passes 4.5:1 in both themes.

**Dark mode** ships in F0 behind the profile setting (system / light / dark). Many trade offices work late across time zones; dark mode is expected in premium software.

### 3.3 Typography

| Style | Size / line height | Weight | Use |
|---|---|---|---|
| Display | 28 / 34 | 600 | page titles on dashboards |
| Title | 20 / 28 | 600 | page and record titles |
| Heading | 16 / 24 | 600 | panel headings |
| Body | 14 / 20 | 400 | default UI text |
| Body strong | 14 / 20 | 500 | labels, table emphasis |
| Small | 13 / 18 | 400 | secondary text, table cells in compact |
| Caption | 12 / 16 | 500 | eyebrows, metadata, chips (uppercase only for eyebrows, +0.06em tracking) |
| Mono | 13 / 18 | 400–500 | references (EXP/26-27/0042), container and BL numbers, HS codes, money in tables |

Geist for the UI, Geist Mono for codes and money, Poppins 600 only in the wordmark. Tabular numbers (`font-variant-numeric: tabular-nums`) for every number that lines up. Non-Latin scripts fall back to Noto Sans Arabic / Hebrew / Devanagari / SC / JP / KR, loaded only for those locales.

### 3.4 Space, layout, shape, depth, motion

- **Spacing:** 4 px grid; component padding 8/12/16; panel padding 20–24; section gaps 24–32.
- **Layout:** sidebar 248 px (collapsed 64 px); top bar 56 px; content max width 1440 px with fluid tables; record pages use a 12-column grid (main 8–9, right rail 3–4); drawers 480 / 720 / 960 px.
- **Radius:** panel 14, card 12, control 8, chip 6, avatar full.
- **Depth:** three levels — flat (hairline border), raise (`0 1px 2px` 6%) for cards, lift (`0 8px 24px -8px` 12%) for popovers, drawers and dialogs. No heavy shadows.
- **Motion:** 120–320 ms, `cubic-bezier(.16,1,.3,1)`. Lists stagger in 20 ms per row (max 8). Drawers slide 240 ms. Live items pulse once (`live`). Respect `prefers-reduced-motion` (fade only).
- **Breakpoints:** phone < 640, tablet 640–899, shell ≥ 900 (sidebar appears), wide ≥ 1280, ultra ≥ 1680 (right rail always open).

### 3.5 Data display rules

- **Money:** decimal string + ISO code. Amount in tabular figures, currency code muted after it (`12,450.00 USD`); base-currency equivalent on a second line or in a tooltip with the rate and its date ("₹10,37,420 at 83.33 on 28 Nov"). Negative in parentheses in finance tables, minus sign elsewhere. Never rounded silently: minor units per ISO 4217.
- **Quantities:** always with unit (`18.400 MT`, `80 drums`); conversions on hover.
- **Dates and times:** relative where it helps ("in 6 h", "3 d ago") with the absolute date on hover; deadlines show local time of the place that matters (cut-off at Mundra in IST and in the viewer's zone). Countdowns change tone: > 48 h ink, ≤ 48 h warn, ≤ 6 h or missed block.
- **References:** mono chip with copy-on-click and open-on-click (`EXP-0418`, `MSCU 123456-7`, `SB 7338701`).
- **Parties and people:** party chip with country flag (SVG set) and role; people as initials avatars; external parties marked with a small "outside" icon.
- **Status tracks (shipments):** four small labelled lanes (Ops · Documents · Money · Regulatory) with step pips; the phase pill (Planning, Pre-shipment, In transit, Post-shipment, Closed, On hold) leads.
- **Empty values:** "Not stated" for missing data; "Hidden for your role" with a lock icon for cost-hidden fields; never blank.
- **AI values:** AI mark + "Suggested by AI" + "97% confident"; clicking shows evidence (§6.2).

### 3.6 Component catalogue (`components/ui`, shown in `(dev)/ui`)

| Group | Components |
|---|---|
| Actions | Button (primary, secondary, ghost, danger, AI), IconButton, SplitButton, ButtonLink, Kbd, ShortcutHint |
| Inputs | TextInput, Textarea, NumberInput, MoneyInput (amount + currency, exact decimals), QuantityInput (value + unit with conversions), PercentInput, DateInput, DateTimeInput (with time zone), DateRange, PhoneInput (E.164 with country), EmailInput, Select, Combobox (async, create-new), MultiSelect, Checkbox, Radio, Switch, Segmented, Slider (rare), FileDrop |
| Domain pickers | PartyPicker (by name, tax id, role; create inline), ContactPicker, ProductPicker (SKU, HS), PortPicker (UN/LOCODE with country), CountryPicker, CurrencyPicker, IncotermPicker (with responsibility hint), HSCodePicker (WCO + national tariff per pack), UnitPicker, PackagePicker, ContainerTypePicker, PaymentTermPicker, UserPicker, RecordPicker (any subject type) |
| Display | Badge, Pill, Tag, StatusLabel, PhasePill, TrackLanes, DocPips, Ring (progress), Countdown, MoneyText, QuantityText, RefChip, PartyChip, Avatar/AvatarGroup, KeyValueList, Timeline, DiffView (field old → new), Stat (number + delta + sparkline), EmptyState, Skeleton, Callout (info/warn/block), Banner (page-level) |
| Overlays | Dialog, ConfirmDialog (typed confirmation for destructive), Drawer (sheet), Popover, Tooltip, DropdownMenu, ContextMenu, CommandPalette, Toast (with undo) |
| Data | DataTable (sort, resize, pin, reorder, select, inline edit, group, sums, virtualised), Board (columns with sums, drag with guards), Calendar (month/week, deadlines), Timeline (Gantt-lite for shipments), Map (ports, vessels), Chart (bar, line, area, donut, sparkline per the dataviz rules) |
| Documents | PdfViewer (pages, zoom, evidence boxes), DocumentPaper (generated preview), FieldList with confidence, Uploader (multi, progress, type detection) |
| AI | AiMark, AiLabel, Confidence, EvidenceLink, SuggestionField (ghost value + accept/edit/reject), DraftWithAiButton, ExplainPopover, AiActivityItem, ApprovalCard, AutonomyBadge |

Every component: keyboard operable, visible focus (2 px action ring, 2 px offset), labels, RTL-safe, both themes, both densities, documented with states in the catalogue, unit-tested.

### 3.7 Iconography and imagery

One stroke icon set (1.5 px, 20 px grid; today `components/ui/icons.tsx`), extended consistently; direction icons mirror in RTL. Country flags as an SVG set (no emoji). No stock photos or illustrations in the app; empty states use a small line drawing in ink-5 and one sentence plus the next action.

### 3.8 Voice (canvas wording rules, extended)

1. Name features by the job: Smart inbox · Document reading · Document check · Follow-ups · Freight quotes · Live tracking · Collections. The group is "Automations". AI role groupings are "desks" (Documentation desk…), never "agents".
2. "AI" is a small label next to the gradient mark, never a person. "Read by AI", "AI analysis", "Suggested by AI". Purser is the only named assistant; no "I" elsewhere.
3. Waiting for a person: "Suggested …", "… ready to send". After approval: "Sent for you".
4. Confidence: "97% confident". Missing: "Not stated".
5. Verb-first buttons naming the outcome: "Create quotation QT-26-118", "Approve & send", "Finalize invoice". Never "Submit"/"OK".
6. Errors say what happened and what to do: "Someone else changed this invoice. Review their changes" — not codes.
7. Country terms come from the pack ("Shipping bill" in India, "Electronic export information" in the US), with a neutral term in global views ("Export declaration").

---

## 4. App shell and navigation (screen groups A, SH)

**Desktop (≥ 900 px).** Left sidebar on the canvas colour: wordmark and workspace switcher at the top; groups in work order (SCOPE §6): Home (Operations, My tasks, Inbox, Notifications) · Sell (Pipeline, Enquiries, Quotations, Sales orders) · Buy (Purchase orders, Goods receipts, Stock) · Ship (Shipments, Documents, Customs, Letters of credit, Bank submissions) · Money (Payments, Invoices, Receipts, Proceeds, Incentives) · Masters (Parties, Products, Price lists) · Insights (Reports, Dashboards) · AI (Desks, Approvals, Purser, Automations, AI activity — the group shows when AI is on) · Settings. Each item shows a count badge where work waits (approvals, overdue tasks, unread inbox). Collapsible to icons (⌘\\).

**Top bar (56 px).** Breadcrumbs (Ship › Shipments › EXP-0418) · record lookup field ("Type a number: EXP-0418, QT-26-114, MSCU…", `GET /lookup`) · ⌘K command palette (actions, navigation, records via `GET /search`, recent items) · "Waiting for you" approvals counter · notifications bell (`GET /notifications`, mark read) · "Ask Purser" (⌘J, opens the assist panel) · help · profile menu (language, theme, density, time zone, sign out).

**Assist panel (right, 400 px, collapsible).** One slot for Purser chat, the current record's AI activity, AI suggestions waiting on this page, and comments. Opens beside content (pushes on wide screens, overlays on narrow).

**Focus layout.** No sidebar; a slim top bar with title, save state ("Saved 2 s ago"), and Done. Used for document review, document editor, packing-list builder, import wizard, onboarding.

**Phone (< 900 px).** Bottom tabs: Home, Tasks, Shipments, Inbox, More. Top bar with search and the approvals counter. Lists become cards; record pages stack sections with sticky actions at the bottom; drawers become full-screen sheets. Phone-first screens (SCOPE §9): home, tasks, shipments, approvals, inbox. Installable as a PWA with web push for approvals and deadlines.

**Access screens (A).** Sign in / sign up (Clerk components themed to our tokens), invitation acceptance, workspace switcher, "workspace not set up" and "no access" states, session expired, 404 and error pages with a way back.

---

## 5. Shared patterns (screen group W)

Every module is assembled from these. They are built once in F0 and documented in `docs/frontend-patterns.md`.

### 5.1 List page
- **Header:** title, count, view tabs (Table · Board · Timeline · Calendar · Map, only those the resource supports), primary action ("New shipment"), more menu (Import, Export, Archived).
- **Filter bar:** quick filters as chips (Mine, Due this week, Blocked), a filter builder (field + operator + value; typed per field; pack-aware fields), search, grouping and sort, density toggle. All in the URL.
- **Saved views:** personal and team views (`/saved-views`, `/me/view-preferences/{page}`, team default); a view remembers columns, filters, grouping and layout.
- **Table:** sticky header, resizable and reorderable columns, pinned first column (reference), row hover actions, multi-select with a bulk bar (assign, set field, archive, export), inline edit for simple fields, group headers with sums, infinite scroll (cursor), footer totals in base currency.
- **Board:** columns by status or phase with counts and sums; drag only where the backend allows the transition (illegal drops shake and explain).
- **Empty state:** one line on what this list is for, the primary action, and "Import from Excel".

### 5.2 Record page
- **Header:** reference chip, title, party chip, phase/status (tracks for shipments), key facts row (value, dates, owner), primary action (the next step, e.g. "Issue proforma"), secondary actions, more menu (Duplicate, Archive, Copy link, Print).
- **Tabs:** Overview · Lines · Documents · Money · Messages · Tasks · Files · History (+ module-specific tabs). Counts on tabs. URL-addressable.
- **Right rail:** next deadlines, AI activity on this record, related records, comments. Collapsible.
- **Editing:** inline for single fields, drawer for sections, focus layout for large documents. ETag on every write; on 412 a conflict dialog shows their change vs yours field by field (DiffView) with "Keep mine" / "Take theirs" per field.

### 5.3 Create flows
Small records in a drawer (party, contact, task); large ones as a page with autosaved draft (quotation, sales order, shipment, invoice). Every create sends an Idempotency-Key; "Create and add another" where useful. Prefill from context (creating a shipment from a sales order copies its lines).

### 5.4 History (W-06)
Field-level diffs (`GET /audit?subject_type=&subject_id=`): who, when, what changed (old → new), with filters (fields, people, AI vs people). AI changes carry the AI mark and a link to the run.

### 5.5 Files, comments, tasks, messages
Files on any record (`/files`, `/file-links`; drag-drop, preview, versions). Comments with @mentions and edit history (`/comments`). Tasks with owner, due date, checklist (`/tasks`). Messages: the record's communication log and a composer (`POST /messages`, templates, attachments, recipients from master data, undo window).

### 5.6 Grid editor (line items)
For quotation lines, sales-order lines, packing-list packages, price-list lines, invoice lines: a spreadsheet-like grid with keyboard navigation, paste from Excel (column mapping on paste), per-cell validation, computed totals in exact decimals, product picker in-cell, and a running total bar. The most important editor in the product: owners judge us against Excel here.

### 5.7 Document surfaces
- **Generated documents:** split view — data form on the left, live preview (`POST /documents/generate/preview`) on the right; Finalize locks it (`/finalize`); Revise with a reason creates v2; Versions and Diff tabs.
- **Received documents:** PDF viewer with fields on the right; each field shows its source (typed by a person, read by AI with confidence and an evidence box on the page).

### 5.8 Archive, restore, dependents, permissions
DELETE archives; a 409 with dependents opens a dialog listing them with links. Archived records show a banner and read-only state; owners/admins see Restore. Actions a role can't take are hidden; data a role can't see shows "Hidden for your role". Every 403 has copy that names the missing permission in plain words.

### 5.9 Export and import
"Export" on every list and report: format (XLSX, CSV, PDF), columns as shown, filters applied; runs as a job with a toast and a download link (`POST /exports`, `GET /exports/{id}`). Import wizard (focus layout): template download → upload → column mapping (by hand or Suggested by AI) → invalid rows fixed in a grid → confirm.

### 5.10 System states
Loading skeletons that match the final layout (no spinners on pages), optimistic updates with rollback toasts, offline/reconnecting banner, session expiry dialog that keeps unsaved work, rate-limit and maintenance pages.

---

## 6. AI and agentic surfaces (day 1)

The AI layer is visible, explainable, switchable and always optional. With a feature switched off its surfaces disappear and the manual screens work unchanged (hard rule 12). Screen group T plus the agentic additions below; full specs in `modules/T-ai.md`.

### 6.1 Visual language
The gradient mark (12–16 px) plus a small "AI" label marks anything AI produced. AI-authored fields carry "Suggested by AI · 97% confident"; low confidence (< threshold) shows warn tone and "Check this". A "Why?" popover explains the reasoning in one or two sentences and lists sources. Provenance (model, prompt version, run id) sits in a details disclosure, not in the way.

### 6.2 Evidence
Every AI value links to its evidence: clicking opens the document at the page with the bounding box highlighted, or the email/WhatsApp message with the quoted span highlighted. No evidence, no value (hard rule 5).

### 6.3 AI twin in every editor
Each form and editor has "Draft with AI" (`POST /ai/drafts`): the AI fills the form as ghost values; the person reviews a field-by-field summary, accepts all or per field, then saves as usual. Field-level suggestions appear as ghost text with Tab to accept. Nothing saves itself.

### 6.4 Approvals ("Waiting for you")
Queue grouped by desk and urgency; each card shows what will happen, to whom, why, evidence, risk flags (first contact, bank change, amount above limit), and the autonomy policy that routed it here. Keyboard: J/K move, A approve, E edit, R reject with reason. Batch approve for low-risk items. After approval an undo countdown ("Sending in 0:42 · Undo") then "Sent for you". Phone: swipe to approve with confirmation for risky items; web push.

### 6.5 Desks (agentic)
A desk is a role-shaped AI worker: **Documentation desk, Logistics desk, Sales desk, Collections desk, Compliance desk** (final list from backend ADR 0210). Each desk page shows: what it is working on (plans with steps and their state: done, waiting for you, scheduled), items waiting for you, what it did recently (with outcomes), its autonomy per action type, its accuracy (from shadow mode), and Pause / Resume. Long-running work on a shipment appears on the shipment's AI activity as a plan; every state change still goes through the shipment's single writer, shown as "Proposed by Logistics desk · approved by Priya".

### 6.6 AI activity and runs
Every record has an AI activity feed: what AI read, decided, proposed, and what happened (approved, edited, rejected). A run detail page shows the steps, tools used, evidence, timings and cost. Filters by desk, job, outcome.

### 6.7 Shadow mode and accuracy
Per job: accuracy, precision on blocking findings, sample of disagreements (what AI would have done vs what staff did) for review, and the threshold to earn autonomy. Owners promote a job's autonomy from here (Always ask → Ask if unsure → Act, then tell me), never automatically.

### 6.8 Autonomy and policies
Matrix of action types × recipient classes with the current level, who set it and when; the "Never automatic" list shown permanently (sending money, changing bank details, first contact with a new recipient, filing with a government). Earned-autonomy proposals appear here for an owner to accept.

### 6.9 Purser
Assist panel (⌘J) and a full page: conversation with citations as record chips; it drafts (into Approvals or a form), never sends, pays, files or deletes. Suggested prompts per page ("What could miss the vessel?").

### 6.10 Other AI surfaces
Smart inbox cards (intent, linked records, promises captured, fraud flags), document reading and check (review split view), RFQ analysis on enquiries, freight quote reading, exception planner (recovery options with cost and delay), memory review (facts awaiting confirmation), skills and evals (admins), AI switches and usage/cost meter, voice notes (transcript → tasks and facts to confirm), regulatory watch (pack update proposals with sources and a diff, approve to apply), external systems (MCP/partner connections with scopes and logs).

---

## 7. Global from day 1

- **Languages:** UI in English first, then by the country tiering in the backend's `GLOBAL_PLAN.md` (expected early: Spanish, French, Arabic, Portuguese, Chinese, Turkish, German, Hindi). Message catalogues per locale; translation through a workflow with review; pseudo-locale and RTL tests in CI.
- **Right-to-left:** logical properties only (`ms-`, `pe-`, `start-`), `dir` from the locale, mirrored direction icons, numbers and references stay LTR inside RTL text, tables and charts mirror correctly.
- **Formatting:** numbers, currencies, dates, first day of week, fiscal year from the workspace; user, workspace and port time zones shown explicitly where deadlines matter.
- **Country-pack-driven UI:** registrations, tax ids, declarations, incentives and required documents come from packs. The frontend renders their fields from pack metadata (field schema, labels, validation, help text per country) through one **PackForm** renderer, so a new country needs data, not code. Labels follow the pack ("Shipping bill", "EEI", "Export declaration (MRN)").
- **Multi-entity and residency:** workspace switcher for groups of companies; region shown in Settings › Security (data stays in its cell).
- **Documents in the buyer's language:** template language per buyer and per document, preview in that language.

---

## 8. Phone, PWA and the mobile app

Phone layouts for every screen (lists as cards, no horizontal page scroll at 390 px, touch targets ≥ 44 px). Phone-first flows: approvals, inbox replies, tasks, shipment status, operations home. PWA: install prompt, offline shell, web push for approvals and deadlines. The native app (`eximflow-app`, Expo) follows after F7 for owners: approvals, inbox, voice notes, notifications, deep links into the web app.

---

## 9. Accessibility, performance, security

- **Accessibility:** WCAG 2.2 AA. Real elements, labels, focus order, focus visible, skip links, ARIA only where needed, live regions for toasts and SSE updates, axe checks in e2e, keyboard-only acceptance runs.
- **Performance budgets:** route JS ≤ 180 KB gzip (heavy panels lazy), LCP < 2.0 s, INP < 200 ms, CLS < 0.05, lists virtualised over 200 rows, images and PDFs lazy.
- **Security:** tokens in memory (Clerk handles refresh), no secrets in the client, CSP with nonces, no PII in logs/analytics, clickjacking protection, download links short-lived, cost-hidden data never sent to the client (the backend enforces; the UI never relies on hiding alone).

---

## 10. Screens by group

Every screen in SCREEN_INVENTORY has a spec in `docs/frontend/modules/`: purpose, layout, data (endpoints), interactions, states, roles, AI twin, global notes, acceptance. Groups:

| Group | Screens | Phase mix | Spec |
|---|---|---|---|
| A Access and app shell | 19 | C0 14 · C2 1 · P1 4 | `modules/A-access-shell.md` |
| B Onboarding | 8 | C0 5 · C2 1 · C3 1 · P1 1 | `modules/B-onboarding.md` |
| C Home and work | 8 | C2 4 · P1 4 | `modules/C-home-work.md` |
| D Parties | 23 | C0 13 · C1–C5 5 · P1 4 · AI 1 | `modules/D-parties.md` |
| E Products and pricing | 18 | C1 14 · P1 4 | `modules/E-products-pricing.md` |
| F Sales | 33 | C1 26 · C2 3 · C5 1 · P1 2 · AI 1 | `modules/F-sales.md` |
| G Purchasing and stock | 12 | C1 4 · P1 7 · P2 1 | `modules/G-purchasing-stock.md` |
| H Shipments | 36 | C2 25 · C3–C6 4 · P1 7 | `modules/H-shipments.md` |
| I Documents and templates | 17 | C1–C3 11 · P1 4 · P2 1 · AI 1 | `modules/I-documents.md` |
| J Customs and government | 7 | C4 5 · P1 1 · P2 1 | `modules/J-customs.md` |
| K Letters of credit and bank | 17 | C4 16 · P2 1 | `modules/K-lc-bank.md` |
| L Money | 14 | C5 10 · P1 4 | `modules/L-money.md` |
| M Proceeds, refunds and incentives | 12 | C6 6 · P1 6 | `modules/M-proceeds-incentives.md` |
| N Messages and inbox | 8 | C3 6 · P1 1 · AI 1 | `modules/N-messages-inbox.md` |
| O Reports | 15 | C7 9 · P1 6 | `modules/O-reports.md` |
| P Data in and out | 5 | C0 · C7 · P1 | `modules/P-data.md` |
| Q Settings and setup | 17 | C0 11 · C2–C6 3 · P1 3 | `modules/Q-settings.md` |
| R Risk and claims | 4 | P1 4 | `modules/R-risk-claims.md` |
| S External portals | 6 | P1 1 · P2 5 | `modules/S-portals.md` |
| T AI layer + agentic surfaces | 9 + new | AI | `modules/T-ai.md` |
| U Print layouts | 20 | C1–C3 14 · P1 6 | `modules/U-print-layouts.md` |
| W Shared patterns | 14 | C0 12 · P1 2 | `modules/W-shared-patterns.md` |

Plus new screens from the day-1 direction (in the group files): global (PackForm-driven registrations and declarations for every pack, language settings, multi-entity switcher) and agentic (desks, runs, shadow mode, autonomy matrix, voice notes, regulatory watch, external systems).

---

## 11. Waves, side by side with the backend

All core APIs for C0–C6 exist on the backend `main` today; C7 (reports, imports, Tally) lands with backend wave B3A. The frontend therefore does not wait for the backend phase by phase; it waits only for F0.

| Wave | Frontend scope | Backend it needs | Runs |
|---|---|---|---|
| F0 | Foundation: auth, API client, i18n/RTL, live updates, shell, shared patterns W, component catalogue, dark mode, two proof screens | on main | now |
| F1 | B onboarding, D parties, E products and pricing, Q settings (company, users, roles, registrations via PackForm, bank accounts, numbering, templates, payment terms) | on main | after F0, 4 agents |
| F2 | F sales (incl. grid editor), G purchasing, U print preview for quote/PI/PO | on main | with F1, 3 agents |
| F3 | H shipments (file, bookings, containers, packing-list builder, VGM, BL, tracks), C home and work (operations home, my tasks) | on main | after F1, 4 agents |
| F4 | I documents and templates (editor, review, versions), N messages and inbox, U print layouts | on main | with F3, 3 agents |
| F5 | J customs, K LC and bank, L money, M proceeds and incentives | on main | after F3, 4 agents |
| F6 | O reports, P data in and out (import wizard, exports, Tally settings), remaining Q; the 13-step acceptance test through the UI | B3A | after F5, 3 agents |
| F7 | T AI layer and agentic surfaces: approvals 2.0, desks, AI activity and runs, shadow mode and accuracy, autonomy matrix, Draft with AI everywhere, Purser panel, voice notes, regulatory watch, external systems | AI waves (ADR 0210) | in parallel from F2 onward, 3 agents |
| F8 | Global: locales beyond English, RTL polish, PackForm for every pack, multi-entity switcher, documents in the buyer's language | global waves (GLOBAL_PLAN) | in parallel from F2 onward, 2 agents |
| F-P1 | Screens for P1 backend waves (R risk and claims, S share links, P1 rows of every group) | P1-W1..W3 | one wave behind each backend wave |
| F-P2 | Portals (S), designer, remaining P2 | P2 waves | one wave behind |
| Mobile | `eximflow-app` (Expo): approvals, inbox, voice, notifications | — | after F7 |

**Parallel capacity:** about 8 agents run at once on the build machine across both repos; the lead keeps 2–4 backend and 4–6 frontend agents busy. Each frontend agent owns one or two screen groups in its own worktree.

**Rolling integration (frontend):** a finished agent merges `merge/fe-<wave>` into its branch, runs `pnpm check` and the e2e suite against the local API, and the lead fast-forwards. Shared files (navigation, catalogue, messages) take additive edits only.

**Test data:** each e2e suite provisions its own workspace (a dev-only backend endpoint to create a seeded workspace, requested from the backend team in B3B) so parallel agents don't collide on the demo workspace.

---

## 12. Definition of done for a screen

1. Matches the design language (tokens, components, voice); reviewed against the canvas board if one exists.
2. Real API through the generated client; no mocks unless the endpoint doesn't exist (then marked `// MOCK:` with the endpoint).
3. All states: loading, empty, error, archived, permission-hidden, cost-hidden, conflict (412), AI off, offline.
4. Responsive to 390 px; touch targets ≥ 44 px; keyboard complete; axe clean; RTL renders correctly.
5. Every string in the message catalogue; formatting through `lib/format.ts`.
6. Screen id (e.g. `SHP-03e`) in a comment at the component's top, matching the backend's `x-screens`, so screens and endpoints trace both ways.
7. Tests: component tests for logic; the phase's Playwright acceptance flow covers it; visual snapshot in both themes.
8. `pnpm check` green.

---

## 13. Decisions for the owner

| Decision | Needed by | Recommendation |
|---|---|---|
| Clerk account (organisations, 2FA, SSO) and production keys | F0 → staging | Create it; demo sign-in covers development meanwhile |
| UI languages and their order | F8 | Follow the country tiering from GLOBAL_PLAN; start with Spanish, French, Arabic |
| Error monitoring and product analytics tools | F0 → staging | Self-hosted or EU/India-region options to match data residency |
| Flag icon set and non-Latin fonts | F0 | Open-licensed SVG flags; Noto Sans families |
| Dark mode | F0 | Yes, from F0 |
| Design review cadence | every wave | Owner reviews each wave on staging against this plan before the next starts |

