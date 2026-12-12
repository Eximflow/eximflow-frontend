import AxeBuilder from "@axe-core/playwright";
import { expect as baseExpect, test, type Page } from "@playwright/test";

// The dev server compiles routes on first visit; give it room.
const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ timeout: 150_000 });

/**
 * Group O — Reports (RPT-01…RPT-15, dashboards), mock mode. Desktop covers the acceptance flows with the
 * keyboard: catalogue → order book → filter + group → save a team view → reopen it → export CSV → schedule with
 * an outside recipient (waits for approval) → approve → pause; workspaces without a pack don't see its reports;
 * roles without finance see "hidden for your role"; AI off hides the AI twins. Phone checks cards, the filter
 * sheet, sticky actions and overflow. Mock state lives in the tab, so flows move with in-app navigation.
 */

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;
const DASHBOARD = "/reports/dashboards/72646200-0000-4000-8000-000000000001";

async function axe(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(300);
  const r = await new AxeBuilder({ page })
    .include("main")
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  const bad = r.violations.filter(
    (v) => v.impact === "serious" || v.impact === "critical",
  );
  expect(
    bad.map(
      (v) =>
        `${v.id}: ${v.nodes
          .map((n) => n.target.join(" "))
          .slice(0, 3)
          .join(" | ")}`,
    ),
  ).toEqual([]);
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(over).toBeLessThanOrEqual(1);
}

async function as(page: Page, subject: string, org?: string) {
  const url = new URL(
    page.url() === "about:blank"
      ? (process.env.E2E_BASE_URL ?? "http://localhost:3100")
      : page.url(),
  );
  const base = `${url.protocol}//${url.host}`;
  await page
    .context()
    .addCookies([
      { name: "ef_demo_subject", value: subject, url: base },
      ...(org ? [{ name: "ef_demo_org", value: org, url: base }] : []),
    ]);
}

test.describe("RPT-01 catalogue", () => {
  test("default dashboard, every report by category, saved views and what's scheduled; keyboard opens a report", async ({
    page,
  }) => {
    await page.goto("/reports");
    await expect(
      page.getByRole("heading", { level: 1, name: "Reports" }),
    ).toBeAttached();
    await expect(
      page.getByRole("heading", { name: "Owner overview" }),
    ).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Overdue receivables" }),
    ).toContainText("₹");
    const cards = page.locator("[data-report-card]");
    await expect(cards).toHaveCount(12);
    await expect(
      page.getByRole("region", { name: "Saved views" }),
    ).toContainText("Delayed lines by buyer");
    await expect(page.getByRole("region", { name: "Coming up" })).toContainText(
      "waiting for approval",
    );
    await noHorizontalScroll(page);
    if (!isPhone(page)) {
      await page.locator('[data-report-card="order-book"]').focus();
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(/\/reports\/order-book/);
      await expect(
        page.getByRole("heading", { level: 1, name: "Order book" }),
      ).toBeAttached();
    }
  });

  test("axe on the catalogue", async ({ page }) => {
    await page.goto("/reports");
    await expect(page.locator("[data-report-card]").first()).toBeVisible();
    await axe(page);
  });

  test("a workspace without the India pack never sees realisation or incentives, and sees licences for its own relief programmes", async ({
    page,
  }) => {
    await page.goto("/reports");
    await as(page, "demo_owner", "org_demo_nordhafen");
    await page.goto("/reports");
    await expect(page.locator("[data-report-card]").first()).toBeVisible();
    await expect(page.locator('[data-report-card="realisation"]')).toHaveCount(
      0,
    );
    await expect(page.locator('[data-report-card="incentives"]')).toHaveCount(
      0,
    );
    // The EU pack has duty-relief programmes (inward processing, customs warehousing ...), so it has the licences report.
    await expect(page.locator('[data-report-card="licences"]')).toHaveCount(1);
    await expect(
      page.locator('[data-report-card="export-register"]'),
    ).toHaveCount(1);
    await page.goto("/reports/realisation");
    await expect(
      page.getByRole("heading", { name: "Not used in this workspace" }),
    ).toBeVisible();
  });

  test("AI off: no Ask in words, no AI summary; the catalogue is the manual path", async ({
    page,
  }) => {
    await page.goto("/reports");
    const url = new URL(page.url());
    await page
      .context()
      .addCookies([
        {
          name: "ef_mock_ai",
          value: "off",
          url: `${url.protocol}//${url.host}`,
        },
      ]);
    await page.goto("/reports");
    await expect(page.locator("[data-report-card]").first()).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Ask in words" }),
    ).toHaveCount(0);
    await page.goto("/reports/order-book");
    await expect(page.locator("[data-row-id]").first()).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Summarise with AI" }),
    ).toHaveCount(0);
  });

  test("Ask in words opens the report with the filters set; an unsupported question links the closest report", async ({
    page,
  }) => {
    test.skip(isPhone(page), "desktop flow");
    await page.goto("/reports");
    await page.getByRole("button", { name: "Ask in words" }).click();
    const box = page.getByRole("textbox", { name: "Your question" });
    await box.fill("Which buyers in Germany owe us money overdue?");
    await page.getByRole("button", { name: "Find the report" }).click();
    await page.getByRole("button", { name: "Open this report" }).click();
    await expect(page).toHaveURL(/\/reports\/ageing\?.*overdue_only=true/);
    await expect(page.locator("[data-row-id]").first()).toBeVisible();

    await page.goto("/reports");
    await page.getByRole("button", { name: "Ask in words" }).click();
    await page.getByRole("textbox", { name: "Your question" }).fill("what's going on?");
    await page.getByRole("button", { name: "Find the report" }).click();
    await expect(
      page.getByText("No report answers that question yet."),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: /^Closest report:/ })).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Open this report" }),
    ).toHaveCount(0);
  });
});

test.describe("RPT-02 viewer", () => {
  test("viewer role: amounts hidden for the role on receivables ageing", async ({
    page,
  }) => {
    await page.goto("/reports");
    await as(page, "demo_viewer");
    await page.goto("/reports/ageing");
    await expect(page.getByText(/columns? hidden for your role/)).toBeVisible();
  });

  test("filter, group, save a team view, reopen it, export CSV (keyboard), schedule with an outside address, approve, pause", async ({
    page,
  }) => {
    test.skip(isPhone(page), "desktop flow; phone has its own test");
    await page.goto("/reports/order-book");
    await expect(page.locator("table tbody tr").first()).toBeVisible();

    // filters and grouping live in the URL
    await page
      .getByRole("button", { name: "Delayed only", exact: true })
      .click();
    await expect(page).toHaveURL(/delayed=true/);
    await page
      .getByRole("combobox", { name: "Group by" })
      .selectOption("buyer");
    await expect(page).toHaveURL(/group_by=buyer/);
    await expect(
      page.locator("tbody th[scope=rowgroup]").first(),
    ).toBeVisible();

    // "/" focuses search
    await page.locator("body").click({ position: { x: 5, y: 300 } });
    await page.keyboard.press("/");
    await expect(
      page.getByRole("searchbox", { name: "Search this report" }),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await page.locator("body").click({ position: { x: 5, y: 300 } });

    // save as a team view
    await page.getByRole("button", { name: /Saved views:/ }).click();
    await page.getByRole("menuitem", { name: "Save view" }).click();
    const save = page.getByRole("dialog", { name: "Save this view" });
    await save
      .getByRole("textbox", { name: "View name" })
      .fill("Late lines by buyer (team)");
    await save
      .getByRole("radio", { name: "Everyone in the workspace" })
      .click();
    await save.getByRole("button", { name: "Save view" }).click();
    await expect(page).toHaveURL(/view=/);
    await expect(
      page.getByRole("button", {
        name: /Saved views: Late lines by buyer \(team\)/,
      }),
    ).toBeVisible();

    // reopen it from the catalogue: same state
    await page.locator('a[href="/reports"]:visible').first().click();
    await page
      .getByRole("link", { name: /Late lines by buyer \(team\)/ })
      .click();
    await expect(page).toHaveURL(/view=/);
    await expect(page.getByRole("combobox", { name: "Group by" })).toHaveValue(
      "buyer",
    );
    await expect(
      page.getByRole("button", { name: "Delayed only", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");

    // export CSV with the keyboard: E opens the menu
    await page.locator("body").click({ position: { x: 5, y: 300 } });
    await page.keyboard.press("e");
    await page.getByRole("menuitem", { name: /CSV/ }).click();
    await expect(page.getByText("Order book is ready")).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByRole("button", { name: "Download" })).toBeVisible();

    // schedule with an outside recipient → waits for approval
    await page.getByRole("button", { name: "Schedule this report" }).click();
    const dialog = page.getByRole("dialog", { name: "Schedule report" });
    await dialog
      .getByRole("textbox", { name: "Name", exact: true })
      .fill("Late lines to the agent in Hamburg");
    await dialog
      .getByLabel("Add a person or email")
      .fill("orders@hamburg-buyer.example");
    await dialog.getByLabel("Add a person or email").press("Enter");
    await expect(dialog.getByText("Outside the company").first()).toBeVisible();
    await dialog
      .getByRole("button", { name: "Schedule and ask for approval" })
      .click();
    await expect(
      page.getByText("It waits for an approval before the first send"),
    ).toBeVisible();

    // the list: waiting → approve → active → pause
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Scheduled reports" }).click();
    await expect(page).toHaveURL(/\/reports\/schedules/);
    const row = page.locator("tr", {
      hasText: "Late lines to the agent in Hamburg",
    });
    await expect(row).toContainText("Waiting for approval");
    await row.getByRole("button", { name: /Actions for/ }).click();
    await expect(
      page.getByRole("menuitem", { name: /Send now/ }),
    ).toBeDisabled();
    await page.getByRole("menuitem", { name: "Approve schedule" }).click();
    await expect(row).toContainText("Active");
    await row.getByRole("button", { name: /Actions for/ }).click();
    await page.getByRole("menuitem", { name: "Pause" }).click();
    await expect(row).toContainText("Paused");
  });

  test("axe on the viewer; the chart has a table view; PDF is offered for small reports", async ({
    page,
  }) => {
    await page.goto("/reports/licences");
    await expect(page.locator("table, [data-row-id]").first()).toBeVisible();
    await page.getByRole("button", { name: "Show table" }).first().click();
    await expect(
      page.getByRole("button", { name: "Show chart" }).first(),
    ).toBeVisible();
    await page.getByRole("button", { name: "Show chart" }).first().click();
    await axe(page);
  });

  test("phone: licence cards show the state, not the programme, in the badge slot (Gulfgate, AE)", async ({
    page,
  }) => {
    test.skip(!isPhone(page), "phone only");
    await page.goto("/reports");
    await as(page, "demo_owner", "org_demo_gulfgate");
    await page.goto("/reports/licences");
    const card = page.locator("[data-row-id]").first();
    await expect(card).toBeVisible();
    // The status (Active, Obligation fulfilled ...) is on the card; the long programme name is only a truncated fact.
    await expect(card).toContainText(/Active|Obligation fulfilled|Closed|Expired/);
    await noHorizontalScroll(page);
  });

  test("phone: cards, filter sheet, sticky export, no sideways scroll", async ({
    page,
  }) => {
    test.skip(!isPhone(page), "phone only");
    await page.goto("/reports/order-book");
    await expect(page.locator("[data-row-id]").first()).toBeVisible();
    await expect(page.locator("table")).toHaveCount(0);
    await noHorizontalScroll(page);
    await page.getByRole("button", { name: /Open filters/ }).click();
    const sheet = page.getByRole("dialog", { name: "Filters" });
    await sheet.getByRole("checkbox", { name: "Delayed only" }).click();
    await sheet.getByRole("button", { name: "Show results" }).click();
    await expect(page).toHaveURL(/delayed=true/);
    await expect(
      page.getByRole("button", { name: "Export" }).last(),
    ).toBeVisible();
    await noHorizontalScroll(page);
  });
});

test.describe("saved views contract (#207)", () => {
  test("a saved view keeps its sort and grouping as view fields and reopens the same", async ({
    page,
  }) => {
    test.skip(isPhone(page), "desktop flow");
    await page.goto("/reports/order-book?sort=-balance_value_base&group_by=buyer");
    await expect(page.locator("table tbody tr").first()).toBeVisible();
    await page.getByRole("button", { name: /Saved views:/ }).click();
    await page.getByRole("menuitem", { name: "Save view" }).click();
    const save = page.getByRole("dialog", { name: "Save this view" });
    await save.getByRole("textbox", { name: "View name" }).fill("Biggest balance by buyer");
    await save.getByRole("button", { name: "Save view" }).click();
    await expect(page).toHaveURL(/view=/);
    // The request shape (sort/columns/display as view fields) is asserted on the mock store in
    // lib/api/reports/__tests__/saved-views-contract.test.ts; here: the view reopens with its sort and grouping.
    // Client-side navigation: the mock store is in memory, so a full reload would drop the saved view.
    await page.locator('a[href="/reports"]:visible').first().click();
    await page.getByRole("link", { name: /Biggest balance by buyer/ }).click();
    await expect(page.getByRole("combobox", { name: "Group by" })).toHaveValue("buyer");
    // `?view=` applies the saved sort without writing it to the URL: assert on the rendered sort.
    await expect(page.getByRole("columnheader", { name: /^Balance value \(base\)/ })).toHaveAttribute("aria-sort", "descending");
    await expect(page.getByRole("columnheader", { name: /^Delay/ })).not.toHaveAttribute("aria-sort", /.+/);
  });
});

test.describe("dashboards", () => {
  test("default dashboard loads widgets independently; reorder by keyboard and add a widget", async ({
    page,
  }) => {
    await page.goto(DASHBOARD);
    await expect(
      page.getByRole("heading", { level: 1, name: "Owner overview" }),
    ).toBeAttached();
    await expect(
      page.getByRole("region", { name: "Exports this quarter" }),
    ).toContainText("vs previous period");
    test.skip(isPhone(page), "editing is checked on desktop");
    await page.getByRole("button", { name: "Edit dashboard" }).click();
    const first = page.locator("[data-dashboard-board] > li").first();
    await expect(first).toContainText("Balance value");
    await page.getByRole("button", { name: "Move Order book down" }).focus();
    await page.keyboard.press("Enter");
    await expect(
      page.locator("[data-dashboard-board] > li").first(),
    ).toContainText("Overdue receivables");
    // Alt+↑ on the widget moves it back
    await page.getByRole("button", { name: "Move Order book up" }).focus();
    await page.keyboard.press("Alt+ArrowUp");
    await expect(
      page.locator("[data-dashboard-board] > li").first(),
    ).toContainText("Balance value");
    // add a number tile
    await page.getByRole("button", { name: "Add a widget" }).click();
    const add = page.getByRole("dialog", { name: "Add a widget" });
    await add.getByRole("combobox", { name: "Report" }).click();
    await page.getByRole("option", { name: "LC register" }).click();
    await add.getByRole("button", { name: "Add widget" }).click();
    await expect(page.locator("[data-dashboard-board] > li")).toHaveCount(9);
    await page.getByRole("button", { name: "Done" }).click();
    await noHorizontalScroll(page);
  });

  test("dashboards list and archive shows the schedule that still emails it", async ({
    page,
  }) => {
    await page.goto("/dashboards");
    await expect(
      page.getByRole("link", { name: /Owner overview/ }),
    ).toBeVisible();
    await page.getByRole("link", { name: /Owner overview/ }).click();
    await expect(page).toHaveURL(/\/reports\/dashboards\//);
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Archive dashboard" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Archive dashboard" })
      .click();
    const blocked = page.getByRole("dialog", {
      name: "Still emailed on a schedule",
    });
    await expect(blocked).toContainText("Owner overview, Friday evening");
  });
});

test.describe("audit states", () => {
  test("a chart of a figure hidden for the role is left out; empty results read — in the facts", async ({
    page,
  }) => {
    await page.goto("/reports");
    await as(page, "demo_viewer");
    await page.goto("/reports/margin");
    await expect(page.locator("[data-row-id]").first()).toBeVisible();
    await expect(page.getByText(/columns? hidden for your role/)).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Chart", exact: true }),
    ).toHaveCount(0);
    await expect(page.getByRole("tab", { name: "Chart" })).toHaveCount(0);

    await as(page, "demo_owner");
    await page.goto("/reports/order-book?q=zzzz-nothing");
    await expect(
      page.getByRole("heading", { name: "Nothing matches these filters" }),
    ).toBeVisible();
    await expect(page.locator("dl dd").nth(1)).toHaveText("—");
  });

  test("schedules: archive moves a schedule to Archived, where it reads Archived; an empty filter offers Show all", async ({
    page,
  }) => {
    test.skip(isPhone(page), "the table flow is desktop; phone shows cards");
    await page.goto("/reports/schedules");
    const row = page.locator("tbody tr", { hasText: "Monday order book" });
    await row.getByRole("button", { name: "Actions for Monday order book" }).click();
    await page.getByRole("menuitem", { name: "Archive" }).click();
    await expect(row).toHaveCount(0);
    await page.getByRole("button", { name: "Archived", exact: true }).click();
    const archived = page.locator("tbody tr", { hasText: "Monday order book" });
    await expect(archived).toContainText("Archived");
    await page.getByRole("button", { name: "Paused", exact: true }).click();
    await page.getByPlaceholder("Find a schedule").fill("no such schedule");
    await expect(
      page.getByRole("heading", { name: "No schedules match" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Show all schedules" }).click();
    await expect(page.locator("tbody tr").first()).toBeVisible();
  });

  test("a half-width table widget stops at six rows and links to the rest", async ({
    page,
  }) => {
    await page.goto(DASHBOARD);
    const widget = page.getByRole("region", { name: "Pending documents" });
    await expect(widget.getByText(/more rows? in the report/)).toBeVisible();
    await expect(widget.locator("[data-row-id]")).toHaveCount(6);
    await noHorizontalScroll(page);
  });
});
