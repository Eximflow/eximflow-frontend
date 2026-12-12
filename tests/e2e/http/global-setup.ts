/** Global setup for the http project (playwright.config.ts, only when E2E_HTTP=1): the backend must be up. */
import { checkBackend } from "./support/backend";
import { E2E_API_URL, E2E_HTTP_PORT } from "./support/env";

export default async function globalSetup(): Promise<void> {
  await checkBackend(E2E_API_URL, { webPort: E2E_HTTP_PORT });
}
