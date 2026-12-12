@AGENTS.md

# EximFlow — web app (eximflow-frontend)

The product UI for EximFlow: a multi-tenant SaaS that runs the trade back office of exporters and importers with AI, with a person approving anything that leaves the company. The backend (`eximflow-backend`, FastAPI) owns the API contract (backend ADR 0001); this repo consumes it.

The source of truth for every screen is the design canvas "EximFlow — MVP UI" (claude.ai artifact `NheLiyef5LrDcJPEYKKR4V`, one `.dc.html` per screen). Match its layout, copy and behaviour; build it with the tokens and primitives here, not inline styles.

## Stack

Next.js 16 (App Router, Turbopack) · React 19 · TypeScript 6 strict · Tailwind CSS v4 (tokens in `app/globals.css` `@theme`) · TanStack Query 5 · Vitest + Testing Library · Playwright. Same toolchain and pins as `eximflow-landing`.

## Commands

```
pnpm dev                       # http://localhost:3000 (mock data by default)
pnpm typecheck                 # next typegen + tsc
pnpm lint
pnpm test                      # vitest (tests/unit + **/__tests__)
pnpm e2e                       # playwright: builds, then every route at desktop + phone
pnpm check:wording             # fails if UI text says "agent"
pnpm check                     # typecheck + lint + test + wording (the gate)
pnpm contract:sync [path]      # copy the backend contract to contracts/openapi.json and regenerate the client
pnpm api:check                 # generated client matches contracts/openapi.json (runs in CI)
```

## Layout

```
app/(app)/<route>/page.tsx     server component: `metadata` + renders one client screen
app/(focus)/…                  full-screen routes without the shell (Document review, Onboarding)
components/shell/              sidebar, mobile tabs, ⌘K palette, PageHeader/PageBody
components/ui/                 primitives: Button/ButtonLink, Card, StatusLabel, Pill, Tag, Segmented,
                               RouteBar, DocPips, Ring, AiMark/AiLabel, Confidence, Dialog, Sheet, toast, icons
components/<domain>/           a screen and its parts, e.g. components/operations/operations-screen.tsx
lib/api/core/                  config (mock|http), request(), mockResponse(), Money/Page/Grouped/Tone types
lib/api/<domain>/              types.ts · fixtures.ts (synthetic) · index.ts (interface, http + mock adapters, query hooks)
lib/format.ts  lib/tone.ts  lib/cn.ts  lib/use-now.ts  lib/auth/session.ts
```

## Data: one interface, two adapters

Each domain module exports an interface (`OperationsApi`), an `http` adapter that calls the endpoint from backend brief §5 with `request()`, a `mock` adapter that serves synthetic fixtures through `mockResponse()`, and TanStack Query hooks. `NEXT_PUBLIC_API_MODE=http` switches every domain to the backend. Mock mutations update module-level state so the UI reacts (approve → item leaves the queue). Fixture times are relative to now (`fromNow`) so clocks stay live. Types come from the committed contract `contracts/openapi.json`: update it with `pnpm contract:sync <backend openapi.json>` (CI checks it with `pnpm api:check`) and replace hand-written types with the generated ones.

## Rules

1. **Never say "agent" in the UI.** Say "AI", "AI analysis", "Suggested by AI", or name the job ("Document check", "Follow-ups"). Purser is the only named assistant; no "I" elsewhere. Verb-first buttons that name the outcome ("Approve & send"), never "Submit"/"OK". Confidence is "97% confident"; missing data is "Not stated".
2. **Colour = meaning only.** Status colours from tokens (`block`/`warn`/`ok`, plus `action` for links and primary actions). The AI gradient (`bg-ai`, `AiMark`) marks AI content only.
3. **Money is a decimal string + ISO currency** (`Money`), formatted with `formatMoney`/`formatMoneyCompact`; never float arithmetic for display. Quantities carry a unit. Times arrive in UTC and render in the tenant time zone (`lib/format.ts`).
4. **Nothing leaves without approval.** Actions that send, file or pay create or resolve an approval; the UI never implies an automatic send unless the automation's policy allows it.
5. **Synthetic data only** in fixtures and tests (no real companies' customer data).
6. **Responsive at every width.** Sidebar from 900px (`shell:` variant), bottom tabs below. Tables become cards or scroll inside their box below 900px; no horizontal page scroll at 390px. To hide something on phones use `max-md:hidden` (not `hidden md:flex`, which loses to component display classes). Touch targets ≥ 44px on phone.
7. **Accessible as built:** real `<button>`/`<a>`/`<input>` + `<label>`, `aria-label` on icon-only buttons, decorative SVG `aria-hidden`, text contrast ≥ 4.5:1.
8. **No new dependencies** without a note in the PR. Verify Next 16 APIs in `node_modules/next/dist/docs/` before using them.
