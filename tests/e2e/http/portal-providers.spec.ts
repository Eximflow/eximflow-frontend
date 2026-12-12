import { test } from "@playwright/test";
import { expect, signIn } from "./support";

/**
 * #440 on the real backend: a signed-in session on /portal never asks for member /me nor opens the member event
 * stream; the same session on a member page does (the positive control, so the absence cannot pass vacuously).
 */

const isMe = (pathname: string) => pathname.endsWith("/api/v1/me");
const isStream = (pathname: string) => pathname.endsWith("/api/v1/stream");

test("#440 /portal makes no member /me or stream request; a member page then does", async ({ page }) => {
  const seen: string[] = [];
  page.on("request", (r) => {
    const { pathname } = new URL(r.url());
    if (isMe(pathname)) seen.push("me");
    else if (isStream(pathname)) seen.push("stream");
  });
  await signIn(page, { workspace: "meridian", person: "owner" });

  await page.goto("/portal");
  await expect(page.locator("main, body").first()).toBeVisible();
  await page.waitForLoadState("networkidle");
  const onPortal = seen.length;

  await page.goto("/parties");
  await expect(page.getByRole("heading", { level: 1, name: "Parties" })).toBeVisible({ timeout: 30_000 });
  // Positive control: the same session does call /me and open the stream on a member page.
  await expect.poll(() => seen.slice(onPortal), { timeout: 30_000 }).toEqual(expect.arrayContaining(["me", "stream"]));
  expect(seen.slice(0, onPortal)).toEqual([]);
});
