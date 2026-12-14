import { test } from "@playwright/test";
import { checkRoute, supplierPreviewRoute, visits } from "./route-check";

// DOM snapshots inject scripts into every frame, which the sandbox correctly
// rejects. Retain screenshots and action traces without generating console errors.
test.use({ trace: { mode: "retain-on-failure", snapshots: false, screenshots: true } });

for (const visit of visits) {
  if (visit.route === supplierPreviewRoute) {
    test(`renders ${visit.url ?? visit.route}`, async ({ page }, info) => checkRoute(page, info, visit));
  }
}
