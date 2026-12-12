import { describe, expect, it, vi } from "vitest";
import { backendRecipe, checkBackend } from "../backend";

const API = "http://localhost:8000/api/v1";

describe("AC3: checkBackend fails fast with the start recipe", () => {
  it("resolves when GET /readyz answers 200", async () => {
    const fetch = vi.fn(async () => new Response('{"status":"ok"}', { status: 200 }));
    await expect(checkBackend(`${API}/`, { fetch })).resolves.toBeUndefined();
    expect(fetch).toHaveBeenCalledWith(`${API}/readyz`, expect.objectContaining({ signal: expect.any(AbortSignal) }));
  });

  it("throws with the URL, the cause and the recipe when the backend is unreachable", async () => {
    const fetch = vi.fn(async () => {
      throw new TypeError("fetch failed", { cause: new Error("connect ECONNREFUSED 127.0.0.1:8000") });
    });
    const err = await checkBackend(API, { fetch, webPort: 3101 }).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    const msg = (err as Error).message;
    expect(msg).toContain(`GET ${API}/readyz is unreachable (connect ECONNREFUSED 127.0.0.1:8000)`);
    expect(msg).toContain("make up && make migrate");
    expect(msg).toContain("uv run python -m app.seed reference && uv run python -m app.seed demo");
    expect(msg).toContain("APP_ENV=development AUTH_PROVIDER=fake LLM_PROVIDER_MODE=fake EMBEDDING_PROVIDER=fake");
    expect(msg).toContain(`CORS_ORIGINS='["http://localhost:3101"]'`);
    expect(msg).toContain("uv run uvicorn app.main:app --port 8000");
  });

  it("throws with the status and body when a dependency is not ready (503)", async () => {
    const fetch = vi.fn(async () => new Response('{"status":"degraded","checks":{"db":"down"}}', { status: 503 }));
    await expect(checkBackend(API, { fetch })).rejects.toThrow(/readyz answered 503: \{"status":"degraded"[\s\S]*make up && make migrate/);
  });

  it("the recipe allows the http web server's origin in CORS", () => {
    expect(backendRecipe(3999)).toContain(`CORS_ORIGINS='["http://localhost:3999"]'`);
  });
});
