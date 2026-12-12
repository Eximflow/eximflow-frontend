# E2E against the real backend: the `http` Playwright project

`pnpm e2e` runs every spec in **mock** mode: the data lives in the browser tab and nothing reaches a server. The
`http` project runs the specs in `tests/e2e/http/` against a **running, seeded backend**, through a production build
of the app in http mode. It is where write paths (create, edit, approve, upload) are tested for real.

| | `pnpm e2e` (mock) | `pnpm e2e:http` |
|---|---|---|
| Specs | `tests/e2e/*.spec.ts` (`tests/e2e/http/**` ignored) | `tests/e2e/http/**/*.spec.ts` |
| Projects | `desktop`, `phone` (+ matrix via `pnpm e2e:matrix`) | `http` only: desktop Chrome, 1440×900 |
| App | `pnpm build` + `pnpm start` on `E2E_PORT` (3100), `NEXT_PUBLIC_API_MODE=mock` | `pnpm build` + `pnpm start` on `E2E_HTTP_PORT` (3101), `NEXT_PUBLIC_API_MODE=http`, `NEXT_PUBLIC_API_URL=$E2E_API_URL` |
| Backend | none | yours, at `E2E_API_URL` (default `http://localhost:8000/api/v1`); Playwright never starts it |
| Parallelism | fully parallel | `workers: 1`, not parallel (shared backend state) |

## 1. Start the backend (in `eximflow-backend`)

```
make up && make migrate
uv run python -m app.seed reference && uv run python -m app.seed demo          # both idempotent
APP_ENV=development AUTH_PROVIDER=fake LLM_PROVIDER_MODE=fake EMBEDDING_PROVIDER=fake \
  CORS_ORIGINS='["http://localhost:3101"]' uv run uvicorn app.main:app --port 8000
```

On macOS, add `DYLD_FALLBACK_LIBRARY_PATH=/opt/homebrew/lib` before `uv run uvicorn` if WeasyPrint can't find its
libraries (docs/build/HTTP_SMOKE.md). If you change `E2E_HTTP_PORT`, allow that origin in `CORS_ORIGINS`.

Before any test runs, the global setup (`tests/e2e/http/global-setup.ts`) asks `GET $E2E_API_URL/readyz`. If the
backend is down or a dependency isn't ready, the run stops at once with this recipe in the message.

## 2. Run

```
pnpm e2e:http                                    # build the http-mode app, run every http spec
pnpm e2e:http tests/e2e/http/smoke.spec.ts       # one spec
pnpm e2e:http -g "seeded party"                  # tests whose title matches
pnpm e2e:http --list                             # what would run (no build, no browser)
```

Environment:

| Variable | Default | What |
|---|---|---|
| `E2E_API_URL` | `http://localhost:8000/api/v1` | The backend the app and the helpers call |
| `E2E_HTTP_PORT` | `3101` | Port of the http-mode app Playwright builds and starts |
| `E2E_HTTP_BASE_URL` | unset | An http-mode app you already run (e.g. `NEXT_PUBLIC_API_MODE=http NEXT_PUBLIC_API_URL=… pnpm dev --port 3101`): skips the build |

An http run builds only the http-mode app: both builds write the same `.next`, so the mock server is not started
alongside it. Run `pnpm e2e` and `pnpm e2e:http` one after the other, never at the same time (one Playwright run at a
time on this machine anyway).

## 3. Results and traces

The list reporter prints to the terminal (`github` on CI). A failing test keeps its trace (`trace: "retain-on-failure"`)
under `test-results/<spec>-<test>-http/trace.zip`, with screenshots and the error context next to it. Open one with:

```
pnpm exec playwright show-trace test-results/<folder>/trace.zip
```

## 4. Writing a spec

One file per module in `tests/e2e/http/`, importing from `./support`:

```ts
import { test } from "@playwright/test";
import { api, expect, expectToast, signIn, uniq } from "./support";

test("ops adds a customer", async ({ page }) => {
  const name = uniq("Customer");                      // "Customer E2E m4x1k2p0": never collides with the seed
  await signIn(page, { workspace: "meridian", person: "ops" });
  await page.goto("/parties?new=1");
  // … do the action through the UI …
  await expectToast(page, /added/);
  const found = await api("meridian", "ops").get("/parties", { query: { q: name } });   // assert on the backend
  expect("items" in found && found.items.length).toBe(1);
});
```

| Helper | What |
|---|---|
| `signIn(page, { workspace, person })` | Sets `ef_demo_subject` + `ef_demo_org`; the app signs in with `fake:<org>:<prefix><person>`. Call before the first `goto`. **Meridian only for now** (below): any other workspace throws. |
| `api(workspace, person)` | Typed backend client (paths, bodies and responses from `lib/api/schema.d.ts`) with the fake bearer; `If-Match` / `Idempotency-Key` when given; `raw()` for status checks. For arranging data and asserting results, **never** for the action under test. |
| `uniq(label)` | `<label> E2E <timestamp36>`, unique per call. |
| `aiOff(workspace)` | AI off for the workspace (`PUT /ai/features/all`); returns the teardown that puts the workspace-wide switch back. Per-feature switches are never touched. A workspace that inherited `on` ends with a stored `on` (same behaviour), and if the deployment no longer allows the previous mode (409 `ai_feature_unavailable`) AI stays off without failing the teardown. |
| `expectToast`, `headerAction`, `dismissToasts` | Same as in `acceptance.spec.ts`. |

Workspaces: `meridian` (subjects `demo_<person>`, `org_demo_meridian`) and `nordhafen` (`demo_eu_<person>`,
`org_demo_nordhafen`). A workspace's prefix comes from `DEMO_WORKSPACES` once it carries one (#60), else from
`tests/e2e/http/support/workspaces.ts`. People: `owner`, `admin`, `ops`, `ops2`, `sales`, `purchasing`, `finance`,
`viewer` (what each workspace seeds is in the backend's `app/seed/`).

**UI sign-in works for Meridian only, until #60 or an app change.** The app accepts the `ef_demo_subject` cookie only
when `isDemoSubject` (`lib/auth/demo-subjects.ts`) knows it, and today it knows only Meridian's `demo_<person>`. With
`demo_eu_owner` the proxy would send the page to `/sign-in` and the test would quietly run signed out, so `signIn`
throws for any other workspace instead. `api("nordhafen", …)` works: it calls the backend directly with the fake
bearer. Nordhafen UI specs wait for #60 to add the other workspaces' subjects to the app.

The helpers' unit tests run with the unit suite: `pnpm vitest run tests/e2e/http/support`.
