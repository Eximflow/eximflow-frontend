/**
 * The http e2e project runs against a backend the runner started (Playwright never starts it). `checkBackend`
 * asks `GET <api>/readyz` and fails fast with the recipe to start one, so a missing backend is one clear error
 * instead of every test timing out.
 */
import { E2E_HTTP_PORT } from "./env";

/** How to start a seeded backend for these tests (docs/build/E2E_HTTP.md, docs/build/HTTP_SMOKE.md). */
export function backendRecipe(webPort: number = E2E_HTTP_PORT): string {
  return [
    "Start a seeded backend in eximflow-backend, then run `pnpm e2e:http` again:",
    "  make up && make migrate",
    "  uv run python -m app.seed reference && uv run python -m app.seed demo",
    `  APP_ENV=development AUTH_PROVIDER=fake LLM_PROVIDER_MODE=fake EMBEDDING_PROVIDER=fake CORS_ORIGINS='["http://localhost:${webPort}"]' \\`,
    "    uv run uvicorn app.main:app --port 8000",
    "Another backend URL: E2E_API_URL=http://host:port/api/v1. See docs/build/E2E_HTTP.md.",
  ].join("\n");
}

export interface CheckBackendOptions {
  fetch?: typeof fetch;
  timeoutMs?: number;
  webPort?: number;
}

/** Resolves when `GET <apiUrl>/readyz` answers 2xx; otherwise throws with the reason and the start recipe. */
export async function checkBackend(apiUrl: string, opts: CheckBackendOptions = {}): Promise<void> {
  const url = `${apiUrl.replace(/\/$/, "")}/readyz`;
  const doFetch = opts.fetch ?? fetch;
  let reason: string;
  try {
    const res = await doFetch(url, { signal: AbortSignal.timeout(opts.timeoutMs ?? 5_000) });
    if (res.ok) return;
    const body = await res.text().catch(() => "");
    reason = `answered ${res.status}${body ? `: ${body.slice(0, 500)}` : ""}`;
  } catch (e) {
    const cause = e instanceof Error ? ((e.cause as Error | undefined)?.message ?? e.message) : String(e);
    reason = `is unreachable (${cause})`;
  }
  throw new Error(`The backend is not ready: GET ${url} ${reason}.\n\n${backendRecipe(opts.webPort)}`);
}
