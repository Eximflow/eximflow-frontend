import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3100);
/** Point at an already-running server (e.g. `pnpm dev`) to skip the build. */
const external = process.env.E2E_BASE_URL;

/**
 * `pnpm e2e:http` (E2E_HTTP=1): the `http` project against a running, seeded backend (docs/build/E2E_HTTP.md).
 * It builds the app in http mode on its own port; mock runs never build it.
 */
const httpRun = process.env.E2E_HTTP === "1";
const HTTP_PORT = Number(process.env.E2E_HTTP_PORT || 3101);
const API_URL = process.env.E2E_API_URL || "http://localhost:8000/api/v1";
/** Point the http project at an already-running http-mode app to skip its build. */
const httpExternal = process.env.E2E_HTTP_BASE_URL;
const HTTP_SPECS = "**/tests/e2e/http/**";

/**
 * Projects: `desktop` and `phone` run by default (`pnpm e2e`). The responsive matrix (plan: iPad portrait and
 * landscape, monitor, TV) runs with `pnpm e2e:matrix` or `--project=<name>`. All of them run mock mode and ignore
 * tests/e2e/http, which only the `http` project runs.
 */
const desktop = { name: "desktop", testIgnore: HTTP_SPECS, use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } };
const phone = { name: "phone", testIgnore: HTTP_SPECS, use: { ...devices["Pixel 7"] } };
const matrix = [
  { name: "tablet-portrait", testIgnore: HTTP_SPECS, use: { ...devices["Desktop Chrome"], viewport: { width: 768, height: 1024 }, hasTouch: true } },
  { name: "tablet-landscape", testIgnore: HTTP_SPECS, use: { ...devices["Desktop Chrome"], viewport: { width: 1024, height: 768 }, hasTouch: true } },
  { name: "monitor", testIgnore: HTTP_SPECS, use: { ...devices["Desktop Chrome"], viewport: { width: 1920, height: 1080 } } },
  { name: "tv", testIgnore: HTTP_SPECS, use: { ...devices["Desktop Chrome"], viewport: { width: 2560, height: 1440 } } },
];
/** Write paths on the real backend: desktop only, one test at a time (shared backend state). */
const http = {
  name: "http",
  testDir: "tests/e2e/http",
  testMatch: "**/*.spec.ts",
  workers: 1,
  fullyParallel: false,
  // No retries, even on CI: a retry would run against backend state the failed attempt already changed.
  retries: 0,
  use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, baseURL: httpExternal ?? `http://localhost:${HTTP_PORT}` },
};

const mockServer = {
  command: `pnpm build && pnpm start -p ${PORT}`,
  url: `http://localhost:${PORT}`,
  // Always test a fresh build; a server left on this port may be stale.
  reuseExistingServer: false,
  timeout: 240_000,
  // Same latency as `pnpm dev` (.env.example) so loading and streaming states are exercised.
  // The component catalogue and pattern demos (/ui, app/(dev)) are only routed in a production build that opts in;
  // f0-ui.spec and patterns.spec test them.
  env: { NEXT_PUBLIC_API_MODE: "mock", NEXT_PUBLIC_MOCK_LATENCY_MS: "250", NEXT_PUBLIC_DEV_CATALOGUE: "1" },
};

/**
 * The http-mode build (demo sign-in, so no Clerk key). It replaces the mock server in an http run rather than
 * joining it: both build into the same `.next`, so running both would overwrite one server's files under the other.
 */
const httpServer = {
  command: `pnpm build && pnpm start -p ${HTTP_PORT}`,
  url: `http://localhost:${HTTP_PORT}`,
  reuseExistingServer: false,
  timeout: 240_000,
  env: { NEXT_PUBLIC_API_MODE: "http", NEXT_PUBLIC_API_URL: API_URL, NEXT_PUBLIC_DEPLOY_TARGET: "demo", NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "" },
};

const webServer = [...(!httpRun && !external ? [mockServer] : []), ...(httpRun && !httpExternal ? [httpServer] : [])];

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL: external ?? `http://localhost:${PORT}`, trace: "retain-on-failure" },
  // An http run has only the http project (its server is the only one started); a mock run never lists it.
  projects: httpRun ? [http] : [desktop, phone, ...matrix],
  ...(httpRun ? { workers: 1, globalSetup: "./tests/e2e/http/global-setup.ts" } : {}),
  webServer: webServer.length ? webServer : undefined,
});
