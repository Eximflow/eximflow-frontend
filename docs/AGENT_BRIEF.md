# Brief for every agent building EximFlow screens

You build ONE GitHub issue (written to `docs/agents/TICKET_STANDARD.md`). The issue wins over this brief; `CLAUDE.md` and `AGENTS.md` cover what it doesn't repeat.

**Loop:** issue → pre-flight → files it names → build → tests for every AC → verification → commit → PR. Read only the issue, this brief and the files/pages below that the ticket needs; no repo-wide exploration.

## Read before you write code

1. `CLAUDE.md` (rules), `AGENTS.md` (this Next.js version differs from your training data: read the guide in `node_modules/next/dist/docs/` before using a Next API).
2. `docs/frontend-patterns.md` and the pattern page you need (`docs/patterns/core.md` data modules, `ui.md`, `shell.md`, `patterns.md`). Copy the existing patterns; never invent a parallel one.
3. The screen's design in `docs/design/*.dc.html` when the ticket names one, and the screen id in `eximflow-backend/docs/product/SCREEN_INVENTORY.md`.
4. An exemplar domain the ticket names (e.g. `lib/api/parties/` + `components/parties/`): adapter, mock, hooks, keys, tests.

## Where you work

- ONLY in the worktree from your ticket (`../eximflow-frontend-wt/t-<issue#>`), on branch `t/<issue#>-<slug>` from `dev`. Setup: `pnpm install --frozen-lockfile --prefer-offline`.
- Edit only *Owns* files, plus delimited append-only blocks in files the ticket lists as append-only. Never edit the single-writer files in TICKET_STANDARD §5 (lockfile, configs, shell, ui primitives, shared patterns, generated client) unless the ticket owns them.
- Commit small, with messages ending in the Co-Authored-By line. Never merge or rebase.
- Scratch files only under `<worktree>/.scratch/` (gitignored).

## The API contract

- Types come from `lib/api/schema.d.ts` and `lib/api/operations.gen.ts`, generated from the committed backend contract `contracts/openapi.json` (FE #138). To update it (only if the ticket says so): `pnpm contract:sync /Users/kushaldulani/Documents/projects/nt/eximflow/eximflow-wt/dev-contract/openapi.json`, then bump the operation count in `tests/unit/api/ops.test.ts`. CI runs `pnpm api:check`: never hand-edit the generated files.
- Never call an endpoint that isn't in `schema.d.ts` without a `// MOCK: <METHOD path> not in openapi.json` marker, and only if the ticket says so. Mock → real: the http adapter calls the generated operation, the marker goes, the mock returns the same typed shape, both modes work.
- Production builds run `NEXT_PUBLIC_API_MODE=http`. Every screen must render its loading, empty, error and no-access states against the real API.

## Tests

- Vitest + Testing Library in `__tests__/`: adapters (http + mock agree), logic, hooks, screen states. Name tests after the ACs.
- Add the Playwright spec your ticket names and run it through the cloud gate (`scripts/agents/cloud-gate.sh "<vitest paths>" "<spec>"`), never locally (one Playwright run at a time on this machine).
- Synthetic data only. Relative times (`fromNow`) in fixtures; never a fixed "now" against relative fixtures.
- Fixture names (#442): company names in mock worlds and fixtures must be obviously synthetic, never real-looking. Use a "Demo" or "Synthetic" prefix (`Demo Exports Pvt Ltd`, `Demo Chemie GmbH`) or a "(demo)" suffix. Rename only display names: ids, slugs and org keys (`org_demo_meridian`, `rhein-chemie`) stay stable. Real carriers and banks may appear only as reference data, not as demo customers. Tests assert the same names, so rename them together (grep `lib`, `components`, `tests/e2e`, `messages`).

## What CI runs (#270)

- **Pull request:** typecheck, lint (cached), wording/strings/catalogues/api:check, the unit tests vitest links to your change (`--changed`) plus the tests that read files from disk, and only the e2e specs your change reaches (`scripts/ci/select-e2e.mjs`: changed specs, specs visiting the routes your files reach, the matching `routes.spec.ts` rows), desktop only unless your diff is responsive (breakpoint classes, media queries, viewport/phone code). The `changes` job's log says what was picked and why. No real-backend smoke. Docs-only PRs skip the tests.
- **Everything runs** when a shared file changes (`components/ui`, `components/shell`, `lib/api/core`, Playwright/Next/TS config, lockfile, `ci.yml`), and on every push to dev/main, the merge queue and the nightly run: all specs, desktop + phone, smoke. Shell-wide or i18n-plumbing changes add the sweeps (all of `routes.spec`, global, shell, f0-core, i18n-*).
- **Label `ci:full`** on a PR runs the full suite there (adding it re-runs the latest CI run). Use it for risky cross-cutting changes before merge.
- The cloud gate (`scripts/agents/cloud-gate.sh`) is unchanged: it runs exactly the specs you name.

## Gate before your final commit

```
pnpm typecheck && pnpm lint && pnpm check:wording
pnpm vitest run <the ticket's test paths>
```
Pipe long output through `tail -60`; paste the tails in the PR. Never modify, delete or skip an existing test; if one conflicts with your ticket, stop and report.

## Decisions

When the ticket is silent on a UI detail, copy the nearest existing screen and the design canvas; record anything you chose under "Decisions I made". Ticket contradicts the code, change needed outside *Owns*, a backend route missing from `schema.d.ts`, or blocked after 2 attempts → comment on the issue, label `status:blocked`, stop.

## Report

PR description = `.github/pull_request_template.md` with branch + final sha at the top. Open the PR if your dispatch says so; otherwise write it to `.scratch/PR.md` for the orchestrator. Final chat message ≤120 words: status, PR/sha, blockers.
