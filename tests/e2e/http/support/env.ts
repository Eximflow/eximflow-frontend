/** Where the http e2e project finds the backend and serves the web app (playwright.config.ts reads the same env). */

/** The backend's `/api/v1` base URL. */
export const E2E_API_URL = (process.env.E2E_API_URL || "http://localhost:8000/api/v1").replace(/\/$/, "");

/** Port of the http-mode production build Playwright starts. */
export const E2E_HTTP_PORT = Number(process.env.E2E_HTTP_PORT || 3101);
