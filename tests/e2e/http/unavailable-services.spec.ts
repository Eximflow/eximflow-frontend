import { test } from "@playwright/test";
import { expect, signIn } from "./support";

test("Outside people distinguishes missing upload review from an empty queue", async ({ page }) => {
  const calls: string[] = [];
  page.on("request", r => { if (new URL(r.url()).pathname.includes("/portal-uploads")) calls.push(r.method()); });
  await signIn(page, { workspace: "meridian", person: "owner" });
  await page.goto("/settings/outside-people");
  await expect(page.getByRole("heading", { name: "Outside people" })).toBeVisible();
  await page.getByText("Uploads to review", { exact: true }).first().click();
  await expect(page.getByText("Not available in this workspace yet")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Not available in this workspace yet")).toBeVisible();
  expect(calls).toEqual([]);
});

test("External systems identifies unavailable grants without claiming no connections", async ({ page }) => {
  const calls: string[] = [];
  page.on("request", r => { if (new URL(r.url()).pathname.endsWith("/external-systems/mcp-grants")) calls.push(r.method()); });
  await signIn(page, { workspace: "meridian", person: "owner" });
  await page.goto("/settings/external-systems");
  await expect(page.getByText("Not available in this workspace yet")).toBeVisible();
  expect(calls).toEqual([]);
});
