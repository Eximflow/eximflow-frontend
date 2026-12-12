/**
 * Browser helpers for the http e2e project. `headerAction` and `dismissToasts` are copied from
 * tests/e2e/acceptance.spec.ts (keep them in step); `signIn` sets the demo session cookies the app reads in http mode.
 */
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { DEMO_ORG_COOKIE, DEMO_SUBJECT_COOKIE } from "@/lib/auth/demo-subjects";
import { signInSubject, workspaceInfo, type Person, type Workspace } from "./workspaces";

/** Real backend calls take longer than mock data: the same 20 s the acceptance spec allows. */
export const expect = baseExpect.configure({ timeout: 20_000 });

const base = () => test.info().project.use.baseURL ?? "http://localhost:3101";

/**
 * Sign in as a demo person: the `ef_demo_subject` + `ef_demo_org` cookies (lib/auth/demo-subjects.ts), which the
 * demo session turns into the bearer `fake:<org>:<prefix><person>`. Call before the first `page.goto`.
 * Throws for a person the app would not sign in (today: anyone outside Meridian, until #60), rather than leaving the
 * test signed out.
 */
export async function signIn(page: Page, who: { workspace: Workspace; person: Person }): Promise<void> {
  const subject = signInSubject(who.workspace, who.person);
  const { org } = workspaceInfo(who.workspace);
  const url = base();
  await page.context().addCookies([
    { name: DEMO_SUBJECT_COOKIE, value: subject, url },
    { name: DEMO_ORG_COOKIE, value: org, url },
  ]);
}

/** A toast with this text is showing. */
export async function expectToast(page: Page, text: string | RegExp): Promise<void> {
  await expect(page.locator("[aria-live=polite]").getByText(text).first()).toBeVisible();
}

/** A header action: a button when it fits, else in the record's "More actions" menu. */
export async function headerAction(page: Page, name: string): Promise<void> {
  await expect(page.locator("main h1").first()).toBeAttached();
  // On a phone the toast stack can sit over the header's buttons (and hovering a toast pauses it): clear it, as a
  // person would, and start from the top.
  await dismissToasts(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  const button = page.getByRole("button", { name, exact: true }).filter({ visible: true }).first();
  if (await button.waitFor({ state: "visible", timeout: 3_000 }).then(() => true, () => false)) return button.click();
  await page.getByRole("button", { name: "More actions" }).first().click();
  await page.getByRole("menuitem", { name }).click();
}

export async function dismissToasts(page: Page): Promise<void> {
  const dismiss = page.locator("[aria-live=polite]").getByRole("button", { name: "Dismiss" });
  for (let i = await dismiss.count(); i > 0; i--) await dismiss.first().click().catch(() => {});
}
