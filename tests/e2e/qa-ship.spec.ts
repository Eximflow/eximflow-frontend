import AxeBuilder from "@axe-core/playwright";
import { expect as baseExpect, test, type Page, type TestInfo } from "@playwright/test";

const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ timeout: 120_000 });

/**
 * QA sweep for the Ship area (qa-ship): shipments list and record (every tab and focus route), documents and their
 * review / editor / set / consistency screens, templates, print preview and gallery, customs, letters of credit, bank
 * submissions and licences.
 *
 * Every project in the responsive matrix runs the layout checks (phone, iPad portrait and landscape, desktop,
 * monitor, TV): no sideways page scroll, nothing escaping the viewport, and 44 px touch targets wherever the
 * device is touch. Desktop and phone add axe (light, dark and right-to-left) and the keyboard path of each page's
 * main action.
 *
 *   E2E_BASE_URL=http://localhost:3303 pnpm exec playwright test tests/e2e/qa-ship.spec.ts                    # desktop + phone + matrix
 *   E2E_BASE_URL=http://localhost:3303 pnpm exec playwright test tests/e2e/qa-ship.spec.ts --project=tv
 */

const ROUTES: [string, string][] = [
  ["shipments", "/shipments"],
  ["shipments board", "/shipments?v=board"],
  ["shipment plan", "/shipments/EXP-0418"],
  ["import shipment", "/shipments/IMP-0052"],
  ["shipment parties", "/shipments/EXP-0418/parties"],
  ["shipment cargo", "/shipments/EXP-0418/cargo"],
  ["shipment documents", "/shipments/EXP-0418/documents"],
  ["shipment customs", "/shipments/EXP-0418/customs"],
  ["shipment tracking", "/shipments/EXP-0391/tracking"],
  ["shipment freight", "/shipments/EXP-0415/freight"],
  ["shipment money", "/shipments/EXP-0418/money"],
  ["shipment compliance", "/shipments/EXP-0396/compliance"],
  ["shipment tasks", "/shipments/EXP-0418/tasks"],
  ["shipment messages", "/shipments/EXP-0418/messages"],
  ["shipment history", "/shipments/EXP-0418/history"],
  ["shipment booking", "/shipments/EXP-0418/booking"],
  ["shipment containers", "/shipments/EXP-0418/containers"],
  ["packing list", "/shipments/EXP-0418/packing-list"],
  ["shipping instructions", "/shipments/EXP-0415/si"],
  ["DG declaration", "/shipments/EXP-0418/dg-declaration"],
  ["consistency", "/shipments/EXP-0409/consistency"],
  ["documents", "/documents"],
  ["document", "/documents/61413d6d-fe7d-4ce2-8dc6-2283b58e8d50"],
  ["document editor", "/documents/e42fcbf5-29b9-40f2-8c14-7b4b9bf4cbc0/edit"],
  ["document review", "/documents/8f221d8d-8b96-49b4-a5b4-9887d7bd143e/review"],
  ["document set", "/document-sets/5eb46ce9-7f71-4e14-8077-f7d370a06326"],
  ["templates", "/settings/templates"],
  ["template", "/settings/templates/CI"],
  ["template designer", "/settings/templates/CI/design"],
  ["print gallery", "/print/gallery"],
  ["print preview", "/print/commercial-invoice/ci-in-de-0042"],
  ["customs", "/customs"],
  ["customs declaration", "/customs/ead62469-e4b6-40ba-8e06-573f7da55dd0"],
  ["broker job", "/customs/jobs/sh000000-0000-4000-8000-000000000001"],
  ["letters of credit", "/letters-of-credit"],
  ["letter of credit", "/letters-of-credit/35a94d04-8afe-4053-8bd0-ed5af77f89d1"],
  ["LC documents", "/letters-of-credit/b3094fe7-d37b-4c94-978b-b439ea35a1fe/documents"],
  ["LC scrutiny", "/letters-of-credit/b3094fe7-d37b-4c94-978b-b439ea35a1fe/scrutiny"],
  ["LC amendments", "/letters-of-credit/705bec6e-da7e-4d87-9ead-70d024692ee1/amendments"],
  ["LC utilisation", "/letters-of-credit/35a94d04-8afe-4053-8bd0-ed5af77f89d1/utilisation"],
  ["LC presentations", "/letters-of-credit/35a94d04-8afe-4053-8bd0-ed5af77f89d1/presentations"],
  ["bank submissions", "/bank-submissions"],
  ["bank submission", "/bank-submissions/9bb1b2d6-2e69-4687-a973-6ee44876d0a5"],
  ["licences", "/licences"],
  ["licence", "/licences/00000000-0000-4000-8022-000000000001"],
];

const project = (info: TestInfo) => info.project.name;
const axeProjects = new Set(["desktop", "phone"]);
const isTouch = (info: TestInfo) => Boolean(info.project.use.hasTouch || info.project.use.isMobile);

async function settle(page: Page) {
  await expect(page.locator("main").first()).toBeVisible();
  await page.waitForFunction(() => !document.querySelector("main [aria-busy=true]"), null, { timeout: 15_000 }).catch(() => {});
  await page.waitForTimeout(300);
}

async function open(page: Page, path: string) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(path);
  await settle(page);
}

/** Sideways page scroll, and boxes that leave the viewport without a scrolling or clipping ancestor. */
async function layoutProblems(page: Page) {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const out: string[] = [];
    const over = document.documentElement.scrollWidth - vw;
    if (over > 1) out.push(`page scrolls sideways by ${over}px`);
    const clipped = (el: Element) => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const cs = getComputedStyle(p);
        if (cs.overflowX !== "visible" || cs.position === "fixed") return true;
      }
      return false;
    };
    for (const el of document.querySelectorAll("body *")) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || r.width <= 2) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === "hidden" || cs.position === "fixed") continue;
      if ((r.right > vw + 1 || r.left < -1) && !clipped(el)) out.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)} [${Math.round(r.left)}..${Math.round(r.right)}]`);
      if (out.length > 5) break;
    }
    return out;
  });
}

/**
 * Touch targets under 44 px high (or 24 px wide) in the page body. The hit area counts its ::before/::after
 * extension (`hit`, `hit-y`, Button). Exempt: links inside running text, the evidence boxes drawn over a document
 * page (the field list beside it is the equivalent control) and controls inside a 44 px wrapper (inputs).
 */
async function smallTargets(page: Page) {
  return page.evaluate(() => {
    const out: string[] = [];
    const sel = "main a[href], main button, main [role=button], main [role=tab], main input:not([type=hidden]), main select, main [role=checkbox], main [role=switch], main summary";
    for (const el of document.querySelectorAll<HTMLElement>(sel)) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || el.closest("[aria-hidden=true], [inert], .sr-only, [data-box]")) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === "hidden" || cs.pointerEvents === "none" || Number(cs.opacity) === 0) continue;
      if (el.tagName === "A" && cs.display === "inline" && el.parentElement && /^(P|SPAN|LI)$/.test(el.parentElement.tagName)) continue;
      let h = r.height;
      let w = r.width;
      for (const pseudo of ["::after", "::before"]) {
        const p = getComputedStyle(el, pseudo);
        if (p.content !== "none" && p.position === "absolute") {
          h = Math.max(h, parseFloat(p.height) || 0);
          w = Math.max(w, parseFloat(p.width) || 0);
        }
      }
      if ((el.tagName === "INPUT" || el.tagName === "SELECT") && el.parentElement) {
        const pr = el.parentElement.getBoundingClientRect();
        h = Math.max(h, pr.height);
        w = Math.max(w, pr.width);
      }
      const label = el.closest("label");
      if (label) {
        const lr = label.getBoundingClientRect();
        h = Math.max(h, lr.height);
        w = Math.max(w, lr.width);
      }
      if (h < 43.5 || w < 24) out.push(`${el.tagName.toLowerCase()} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 40)}" ${Math.round(w)}x${Math.round(h)}`);
    }
    return out;
  });
}

async function axe(page: Page) {
  await page.waitForTimeout(200);
  const r = await new AxeBuilder({ page }).include("main").withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  return r.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`);
}

/* ------------------------------------------------------------- every width */

test.describe("layout at every width", () => {
  for (const [name, path] of ROUTES) {
    test(`${name} fits the screen; touch targets on touch devices`, async ({ page }, info) => {
      await open(page, path);
      expect(await layoutProblems(page), "layout").toEqual([]);
      if (isTouch(info)) expect(await smallTargets(page), "touch targets").toEqual([]);
    });
  }
});

/* ---------------------------------------------- axe: light, dark and right-to-left */

test.describe("accessibility", () => {
  for (const [name, path] of ROUTES) {
    test(`${name}: axe clean in light, dark and right-to-left`, async ({ page, context }, info) => {
      test.skip(!axeProjects.has(project(info)), "axe runs on desktop and phone");
      await open(page, path);
      expect(await axe(page), "light").toEqual([]);

      await context.addCookies([{ name: "ef_theme", value: "dark", url: page.url() }]);
      await open(page, path);
      await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
      expect(await axe(page), "dark").toEqual([]);

      await context.addCookies([
        { name: "ef_theme", value: "light", url: page.url() },
        { name: "ef_locale", value: "ar", url: page.url() },
      ]);
      await open(page, path);
      await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
      expect(await layoutProblems(page), "right-to-left layout").toEqual([]);
      expect(await axe(page), "right-to-left").toEqual([]);
    });
  }
});

/* ------------------------------------------------------------ keyboard only */

/**
 * Tab until the control named `name` has focus. Starts at the page heading (what "Skip to content" lands on) so the
 * sidebar's links don't count; focus routes have no sidebar and start from the top. Returns the number of presses.
 */
async function tabTo(page: Page, name: RegExp, max = 120) {
  await page.locator("main h1, h1").first().evaluate((h) => {
    if (!h.closest("main")) return;
    h.setAttribute("tabindex", "-1");
    (h as HTMLElement).focus();
  });
  for (let i = 0; i < max; i++) {
    const hit = await page.evaluate((src) => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return false;
      const text = (el.getAttribute("aria-label") ?? el.textContent ?? "").replace(/\s+/g, " ").trim();
      return new RegExp(src.source, src.flags).test(text);
    }, { source: name.source, flags: name.flags });
    if (hit) return i;
    await page.keyboard.press("Tab");
  }
  throw new Error(`Tab never reached ${name}`);
}

async function focusVisible(page: Page) {
  const ring = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement;
    const cs = getComputedStyle(el);
    return cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0 ? "outline" : cs.boxShadow !== "none" ? "shadow" : "none";
  });
  expect(ring, "focus is visible").not.toBe("none");
}

test.describe("keyboard: each page's main action", () => {
  test.beforeEach(async ({}, info) => {
    test.skip(project(info) !== "desktop", "keyboard paths on desktop");
  });

  const DIALOGS: [string, string, RegExp, RegExp][] = [
    ["shipments list → New shipment", "/shipments", /^New shipment/, /New shipment/],
    ["shipment → Change status", "/shipments/EXP-0418", /^Change status$/, /status/i],
    ["documents → Upload document", "/documents", /^Upload document/, /Upload document/],
    ["customs → Record declaration", "/customs", /^Record declaration/, /declaration/i],
    ["letters of credit → Add letter of credit", "/letters-of-credit", /^Add letter of credit/, /letter of credit/i],
    ["bank submissions → New bank submission", "/bank-submissions", /^New bank submission/, /bank submission/i],
    ["licence → Link an export", "/licences/00000000-0000-4000-8022-000000000001", /^Link an export$/, /Link to licence/],
  ];
  for (const [label, path, control, dialog] of DIALOGS) {
    test(`${label} opens from the keyboard and Escape returns focus`, async ({ page }) => {
      await open(page, path);
      await expect(page.getByRole("button", { name: control }).or(page.getByRole("link", { name: control })).first()).toBeVisible();
      await tabTo(page, control);
      await focusVisible(page);
      await page.keyboard.press("Enter");
      const dlg = page.getByRole("dialog", { name: dialog });
      await expect(dlg).toBeVisible();
      await expect.poll(() => dlg.evaluate((d) => d.contains(document.activeElement))).toBe(true);
      await page.keyboard.press("Escape");
      await expect(dlg).toBeHidden();
      await expect.poll(() => page.evaluate(() => (document.activeElement?.textContent ?? "").trim())).toMatch(control);
    });
  }

  test("record tabs move with the keyboard (shipment → Tracking)", async ({ page }) => {
    await open(page, "/shipments/EXP-0391");
    await expect(page.getByRole("link", { name: /^Tracking$/ })).toBeVisible();
    await tabTo(page, /^Tracking$/);
    await focusVisible(page);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/shipments\/EXP-0391\/tracking/);
  });

  test("print gallery → a document preview, from the keyboard", async ({ page }) => {
    await open(page, "/print/gallery");
    await tabTo(page, /Commercial invoice/i);
    await focusVisible(page);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/print\/commercial-invoice\//);
  });

  test("focus routes: the primary action is reachable and Done leaves (packing list, SI, DG)", async ({ page }) => {
    for (const [path, primary] of [
      ["/shipments/EXP-0418/packing-list", /^Finali[sz]e/],
      ["/shipments/EXP-0415/si", /^(Send to forwarder|Draft again)/],
      ["/shipments/EXP-0418/dg-declaration", /^Finali[sz]e/],
    ] as const) {
      await open(page, path);
      // The DG declaration blocks Finalize until the signatory is named (#91 AC2).
      if (path.endsWith("/dg-declaration")) await page.getByRole("textbox", { name: /^Signed by/ }).fill("Priya Kulkarni");
      await expect(page.getByRole("button", { name: primary }).first()).toBeEnabled();
      await page.waitForLoadState("networkidle").catch(() => {});
      await tabTo(page, primary);
      await focusVisible(page);
    }
    await page.keyboard.press("ControlOrMeta+Shift+Enter");
    await expect(page).not.toHaveURL(/dg-declaration/);
  });
});

/* ------------------------------------------------------------- dialogs on a phone */

test.describe("dialogs on a phone", () => {
  test.beforeEach(async ({}, info) => {
    test.skip(project(info) !== "phone", "phone sheets");
  });

  for (const [label, path, control] of [
    ["Change status", "/shipments/EXP-0418", /^Change status$/],
    ["Upload document", "/documents", /^Upload document$/],
    ["Link an export", "/licences/00000000-0000-4000-8022-000000000001", /^Link an export$/],
  ] as const) {
    test(`${label} opens as a sheet that fits, with 44 px targets`, async ({ page }) => {
      await open(page, path);
      await page.getByRole("button", { name: control }).first().click();
      const dlg = page.getByRole("dialog").last();
      await expect(dlg).toBeVisible();
      await page.waitForTimeout(400);
      const box = await dlg.boundingBox();
      const vw = page.viewportSize()!.width;
      expect(box && box.x >= -1 && box.x + box.width <= vw + 1, "sheet inside the screen").toBe(true);
      expect(await layoutProblems(page)).toEqual([]);
      const small = await dlg.evaluate((root) => {
        const out: string[] = [];
        for (const el of root.querySelectorAll<HTMLElement>("button, a[href], input:not([type=hidden]), select, [role=tab]")) {
          const r = el.getBoundingClientRect();
          if (!r.height || el.closest(".sr-only, [aria-hidden=true]")) continue;
          let h = r.height;
          const p = getComputedStyle(el, "::after");
          if (p.content !== "none" && p.position === "absolute") h = Math.max(h, parseFloat(p.height) || 0);
          if ((el.tagName === "INPUT" || el.tagName === "SELECT") && el.parentElement) h = Math.max(h, el.parentElement.getBoundingClientRect().height);
          const label = el.closest("label");
          if (label) h = Math.max(h, label.getBoundingClientRect().height);
          if (h < 43.5) out.push(`${el.tagName.toLowerCase()} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 30)}" ${Math.round(h)}`);
        }
        return out;
      });
      expect(small).toEqual([]);
      const r = await new AxeBuilder({ page }).include("dialog[open]").withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
      expect(r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
    });
  }
});
