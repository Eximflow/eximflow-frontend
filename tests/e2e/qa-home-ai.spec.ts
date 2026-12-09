import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type TestInfo } from "@playwright/test";

/**
 * Responsive, accessibility and keyboard regression for the shell, access screens, home and work, search,
 * approvals, every AI page, automations, Purser and onboarding. Runs in every project of the matrix:
 *
 *   E2E_BASE_URL=http://localhost:3301 pnpm exec playwright test tests/e2e/qa-home-ai.spec.ts            # all six
 *   … --project=tablet-portrait --project=tablet-landscape --project=monitor --project=tv                   # matrix only
 *
 * - every width: no sideways page scroll, nothing pushed past the viewport edge;
 * - touch projects (phone, iPads): every control is a 44 px target (an invisible `hit` area counts), except the
 *   secondary links inside a dense row, which keep the 24 px minimum;
 * - TV: the TV zoom never makes the shell or an access page taller than the screen;
 * - dark theme and Arabic (right to left) pass axe; the shell mirrors;
 * - keyboard: each page's main action works without a mouse.
 */

// A dev server compiles each route on first visit; give each check room.
test.describe.configure({ timeout: 90_000 });

const base = () => process.env.E2E_BASE_URL ?? `http://localhost:${process.env.E2E_PORT ?? 3100}`;

const ACCESS = ["/sign-in", "/sign-up", "/invite/demo", "/reset", "/reset?token=demo"];
const APP = [
  "/",
  "/tasks",
  "/inbox",
  "/notifications",
  "/search?q=EXP",
  "/approvals",
  "/ai/desks",
  "/ai/desks/logistics",
  "/ai/desks/cases/dc000000-0000-4000-8000-0000000001a2",
  "/ai/activity",
  "/ai/activity/e3000000-0000-4000-8000-000000000009",
  "/ai/accuracy",
  "/ai/autonomy",
  "/ai/memory",
  "/ai/voice-notes",
  "/ai/regulatory-watch",
  "/ai/recovery",
  "/settings/ai",
  "/settings/ai/usage",
  "/settings/ai/skills",
  "/settings/ai/skills/5c000000-0000-4000-8000-000000000002",
  "/settings/external-systems",
  "/automations",
  "/purser",
  "/onboarding",
];

async function cookies(page: Page, values: Record<string, string>) {
  const { hostname } = new URL(base());
  await page.context().addCookies(Object.entries(values).map(([name, value]) => ({ name, value, domain: hostname, path: "/" })));
}

async function open(page: Page, route: string) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(route);
  await expect(page.locator("h1").first()).toBeAttached();
  await page.waitForLoadState("networkidle");
  // Skeletons gone: the layout we measure is the real one.
  await expect.poll(() => page.locator('[aria-busy="true"]').count(), { timeout: 10_000 }).toBe(0);
}

const isTouch = (info: TestInfo) => !!info.project.use.hasTouch || !!info.project.use.isMobile;

/** Layout problems at this width: sideways scroll and elements past the viewport edge (outside any scroller). */
async function layoutProblems(page: Page) {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const out: string[] = [];
    const over = document.documentElement.scrollWidth - vw;
    if (over > 1) out.push(`page scrolls sideways by ${over}px`);
    const clipped = (el: Element) => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(p).overflowX)) return true;
      return false;
    };
    for (const el of document.querySelectorAll("body *")) {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (!r.width || !r.height || cs.visibility === "hidden" || cs.position === "fixed" || el.closest("[aria-hidden=true],[inert],nextjs-portal")) continue;
      if ((r.right > vw + 1 || r.left < -1) && !clipped(el)) out.push(`${el.tagName.toLowerCase()} "${(el.textContent ?? "").trim().slice(0, 30)}" spans ${Math.round(r.left)}–${Math.round(r.right)}`);
    }
    return out.slice(0, 8);
  });
}

/** Controls smaller than a 44 px touch target (the invisible ::after hit area counts). */
async function smallTargets(page: Page) {
  return page.evaluate(() => {
    const out: string[] = [];
    const sel = "a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=tab],[role=checkbox],[role=switch],[role=radio]";
    for (const el of document.querySelectorAll<HTMLElement>(sel)) {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (!r.width || !r.height || cs.visibility === "hidden" || el.closest("[aria-hidden=true],[inert],nextjs-portal,.sr-only")) continue;
      if (r.bottom < 0 || cs.opacity === "0") continue;
      // Links inside running text are exempt (WCAG 2.5.8 "inline").
      if (el.tagName === "A" && cs.display === "inline" && /^(P|SPAN|LI)$/.test(el.parentElement?.tagName ?? "")) continue;
      let h = r.height;
      let w = r.width;
      const after = getComputedStyle(el, "::after");
      if (after.content && after.content !== "none" && after.position === "absolute") {
        h = Math.max(h, parseFloat(after.height) || 0);
        w = Math.max(w, parseFloat(after.width) || 0);
      }
      // A control filling a 44 px field box, label or row link is that target.
      const box = el.tagName === "INPUT" || el.tagName === "TEXTAREA" ? el.parentElement : el.parentElement?.closest("a[href],label,[role=button]");
      if (box && box.getBoundingClientRect().height >= 43.5) continue;
      if (h >= 43.5 && w >= 24) continue;
      // Dense rows (tasks, activity): the row opens the item; secondary links in it keep the 24 px minimum.
      const row = el.closest("[data-task-id], li, [role=row], [role=listitem]");
      if (row && row.getBoundingClientRect().height >= 44 && h >= 19.5 && w >= 24) continue;
      out.push(`${el.tagName.toLowerCase()} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 40)}" ${Math.round(w)}×${Math.round(h)}`);
    }
    return [...new Set(out)].slice(0, 12);
  });
}

async function axe(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  return r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`);
}

/* ------------------------------------------------------------------ every width */

test.describe("layout at every width", () => {
  for (const route of [...ACCESS, ...APP]) {
    test(`${route}`, async ({ page }, info) => {
      await open(page, route);
      expect(await layoutProblems(page), "layout").toEqual([]);
      if (isTouch(info)) expect(await smallTargets(page), "touch targets under 44 px").toEqual([]);
      if (info.project.name === "tv") {
        // The TV zoom must not make viewport-height boxes taller than the screen.
        const sizes = await page.evaluate(() => ({ inner: innerHeight, doc: document.documentElement.scrollHeight, sidebar: document.querySelector(".shell-sidebar")?.getBoundingClientRect().height ?? 0 }));
        expect(sizes.sidebar, "sidebar fits the screen").toBeLessThanOrEqual(sizes.inner + 1);
        if (ACCESS.includes(route)) expect(sizes.doc, "access page fits the screen").toBeLessThanOrEqual(sizes.inner + 1);
      }
      if (info.project.name === "monitor" && !ACCESS.includes(route) && route !== "/onboarding") {
        // Content stays at reading width on a monitor (PageBody max 1480) instead of stretching.
        const widest = await page.evaluate(() => Math.max(...[...document.querySelectorAll("main *")].map((el) => el.getBoundingClientRect().width)));
        expect(widest).toBeLessThanOrEqual(1920 - 200);
      }
    });
  }
});

/* ------------------------------------------------------------------ dark theme and right to left */

test.describe("dark theme", () => {
  test.beforeEach(({}, info) => test.skip(!["desktop", "phone"].includes(info.project.name), "desktop and phone"));
  for (const route of [...ACCESS, ...APP]) {
    test(`axe ${route}`, async ({ page }) => {
      await cookies(page, { ef_theme: "dark" });
      await open(page, route);
      await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
      expect(await axe(page)).toEqual([]);
    });
  }
});

test.describe("right to left (Arabic)", () => {
  test.beforeEach(({}, info) => test.skip(!["desktop", "phone"].includes(info.project.name), "desktop and phone"));
  for (const route of [...ACCESS, ...APP]) {
    test(`${route}`, async ({ page }) => {
      await cookies(page, { ef_locale: "ar" });
      await open(page, route);
      await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
      expect(await layoutProblems(page), "layout").toEqual([]);
      expect(await axe(page)).toEqual([]);
    });
  }

  test("the shell mirrors: sidebar on the right, page content from the right", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "desktop shell");
    await cookies(page, { ef_locale: "ar" });
    await open(page, "/tasks");
    const box = await page.locator(".shell-sidebar").boundingBox();
    expect(box!.x).toBeGreaterThan(page.viewportSize()!.width / 2);
    const h1 = await page.locator("main h1").boundingBox();
    const main = await page.locator("main").boundingBox();
    expect(h1!.x + h1!.width).toBeGreaterThan(main!.x + main!.width - 80);
  });
});

/* ------------------------------------------------------------------ overlays on touch screens */

test("iPad: the Purser panel covers the page, then stays closed after the page changes", async ({ page }, info) => {
  test.skip(info.project.name !== "tablet-landscape", "overlay width (900–1279) with a keyboard");
  await open(page, "/approvals");
  await page.keyboard.press("ControlOrMeta+j");
  const panel = page.getByRole("complementary", { name: "Assist" });
  await expect(panel).toBeVisible();
  await open(page, "/tasks");
  await expect(panel).toBeHidden();
  await expect(page.getByRole("heading", { level: 1, name: /My tasks/ })).toBeVisible();
});

/* ------------------------------------------------------------------ keyboard: each page's main action */

/** Press Tab until `name` has focus (keyboard only, from the top of the page). */
async function tabTo(page: Page, match: (el: { tag: string; text: string; label: string }) => boolean, max = 80) {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press("Tab");
    const el = await page.evaluate(() => {
      const a = document.activeElement as HTMLElement | null;
      return { tag: a?.tagName.toLowerCase() ?? "", text: (a?.innerText ?? "").trim(), label: a?.getAttribute("aria-label") ?? (a as HTMLInputElement | null)?.labels?.[0]?.innerText ?? "" };
    });
    if (match(el)) return;
  }
  throw new Error("never reached the control with Tab");
}

/** Skip link first (the sidebar holds ~50 links), then Tab through the page itself. */
async function skipToMain(page: Page) {
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Enter");
  // Tab only counts from <main> once the jump has landed; pressing it earlier starts from the sidebar.
  await expect(page).toHaveURL(/#main$/);
  await expect(page.locator("#main")).toBeFocused();
}

test.describe("keyboard", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop", "keyboard paths on desktop"));

  test("skip link is the first stop and moves focus to the page", async ({ page }) => {
    await open(page, "/tasks");
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to content" });
    await expect(skip).toBeFocused();
    // It slides into view when focused.
    await expect.poll(async () => (await skip.boundingBox())?.y ?? -1).toBeGreaterThanOrEqual(0);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#main$/);
  });

  test("sign in with the keyboard only", async ({ page }) => {
    await open(page, "/sign-in");
    await tabTo(page, (el) => el.tag === "input" && /email/i.test(el.label));
    await page.keyboard.type("neha@meridian-exports.example");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/$/);
  });

  test("home: New shipment from the keyboard", async ({ page }) => {
    await open(page, "/");
    // The header actions mount once the person's permissions load; tabbing earlier walks past them.
    await expect(page.getByRole("link", { name: "New shipment" })).toBeVisible();
    await skipToMain(page);
    await tabTo(page, (el) => el.text === "New shipment", 10);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/shipments/, { timeout: 30_000 });
  });

  test("notifications: mark all read from the keyboard", async ({ page }) => {
    await open(page, "/notifications");
    await skipToMain(page);
    await tabTo(page, (el) => el.text === "Mark all as read", 10);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Mark all as read" })).toBeDisabled();
  });

  test("search: open the first result from the keyboard", async ({ page }) => {
    await open(page, "/search?q=EXP-0418");
    // The search field has focus on arrival; the type chips and then the results follow it.
    await expect(page.getByRole("searchbox").first()).toBeFocused();
    await tabTo(page, (el) => el.tag === "a" && el.text.startsWith("EXP-0418"), 10);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/shipments\//, { timeout: 30_000 });
  });

  test("find on this page: ⌘F, type, step, Esc", async ({ page }) => {
    await open(page, "/ai/accuracy");
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("ControlOrMeta+f");
    const bar = page.getByRole("search", { name: "Find on this page" });
    await expect(bar).toBeVisible();
    await page.keyboard.type("Document");
    await expect(bar.getByText(/^1 of \d+$/)).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(bar.getByText(/^2 of \d+$/)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(bar).toBeHidden();
  });

  test("Purser: ask from the keyboard", async ({ page }) => {
    await open(page, "/purser");
    // The question box has focus on arrival: type straight away.
    await expect(page.locator("#purser-composer")).toBeFocused();
    await page.keyboard.type("What could miss the vessel this week?");
    await page.keyboard.press("Enter");
    await expect(page.getByText("What could miss the vessel this week?").last()).toBeVisible();
  });
});
