import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * F0 shell acceptance: navigation (sidebar, collapse, phone tabs + More), top bar (lookup, ⌘K, approvals,
 * notifications, Ask Purser, help, user menu), shortcuts, access screens, system states and the PWA bits.
 */

function base(): string {
  return process.env.E2E_BASE_URL ?? `http://localhost:${process.env.E2E_PORT ?? 3100}`;
}

async function as(page: Page, subject: string, extra: Record<string, string> = {}) {
  const { hostname } = new URL(base());
  await page.context().addCookies(
    Object.entries({ ef_demo_subject: subject, ...extra }).map(([name, value]) => ({ name, value, domain: hostname, path: "/" })),
  );
}

async function axeClean(page: Page, include?: string) {
  // Measure settled colours: entrance animations fade text in, which reads as low contrast mid-flight.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(250);
  const builder = new AxeBuilder({ page });
  if (include) builder.include(include);
  const r = await builder.withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  const bad = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]);
}

test.describe("desktop shell", () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) < 900, "desktop layout (sidebar from 900 px)");

  test("sidebar shows every work group and navigates", async ({ page }) => {
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Primary" });
    for (const group of ["Home", "Sell", "Buy", "Ship", "Money", "Masters", "Insights", "AI"]) await expect(nav.getByRole("group", { name: group })).toBeVisible();
    await nav.getByRole("link", { name: "Shipments" }).click();
    await expect(page).toHaveURL(/\/shipments$/);
    await expect(nav.getByRole("link", { name: "Shipments" })).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("navigation", { name: "Breadcrumb" }).first()).toContainText("Ship");
  });

  test("badges show work waiting", async ({ page }) => {
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Primary" });
    await expect(nav.getByRole("link", { name: /Inbox, \d+ waiting/ })).toBeVisible();
    await expect(nav.getByRole("link", { name: /Approvals, \d+ waiting/ })).toBeVisible();
  });

  test("settings pages open from the sidebar", async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) < 1280, "the icon rail links Settings home only");
    await page.goto("/");
    await page.getByRole("button", { name: "Show all settings" }).click();
    await page.getByRole("link", { name: "Profile and preferences" }).click();
    await expect(page).toHaveURL(/\/settings\/profile$/);
    await expect(page.getByRole("heading", { level: 1, name: "Profile and preferences" })).toBeVisible();
  });

  test("⌘\\ collapses the sidebar to icons and back, and remembers", async ({ page }) => {
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Primary" });
    const wide = async () => (await nav.boundingBox())!.width > 200;
    const start = await wide();
    // Automatic below 1280 px: icons on iPad landscape, full on laptops.
    expect(start).toBe((page.viewportSize()?.width ?? 0) >= 1280);
    await page.keyboard.press("ControlOrMeta+\\");
    await expect.poll(wide).toBe(!start);
    await page.reload();
    await expect.poll(wide).toBe(!start);
    await page.keyboard.press("ControlOrMeta+\\");
    await expect.poll(wide).toBe(start);
  });

  test("command palette: go to a page", async ({ page }) => {
    await page.goto("/");
    await page.keyboard.press("ControlOrMeta+k");
    const dialog = page.getByRole("dialog", { name: "Command palette" });
    await expect(dialog).toBeVisible();
    await page.keyboard.type("payments");
    await expect(dialog.getByRole("option", { name: /Payments/ }).first()).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/payments/);
  });

  test("command palette: open a record by number, then it is in Recent", async ({ page }) => {
    await page.goto("/");
    await page.keyboard.press("ControlOrMeta+k");
    await page.keyboard.type("EXP-0418");
    await expect(page.getByRole("option", { name: /EXP-0418 · Rhein Chemie/ })).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/shipments\/EXP-0418$/);
    await page.keyboard.press("ControlOrMeta+k");
    await expect(page.getByRole("dialog", { name: "Command palette" })).toContainText("Recent");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Command palette" })).toBeHidden();
  });

  test("command palette: ask Purser", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Ask Purser" })).toBeVisible();
    await page.keyboard.press("ControlOrMeta+k");
    await page.keyboard.type("what could miss the vessel");
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(page).toHaveURL(/\/purser\?q=what/);
  });

  test("record lookup opens an exact number with Enter", async ({ page }) => {
    await page.goto("/");
    const field = page.getByRole("combobox", { name: "Open a record by number" });
    await field.fill("MSCU 123456-7");
    await expect(page.getByRole("option", { name: /EXP-0415/ }).first()).toBeVisible();
    await field.press("Enter");
    await expect(page).toHaveURL(/\/shipments\/EXP-0415$/);
  });

  test("search page filters by type", async ({ page }) => {
    await page.goto("/search?q=germany");
    await expect(page.getByRole("heading", { level: 1, name: "Search" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Rhein Chemie/ }).first()).toBeVisible();
    await page.getByRole("button", { name: /^Parties/ }).click();
    await expect(page).toHaveURL(/type=party/);
    await expect(page.getByRole("link", { name: /EXP-0418/ })).toHaveCount(0);
    await axeClean(page);
  });

  test("notifications: open, mark one read, mark all read", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: /^Notifications, \d+ unread/ }).click();
    const drawer = page.getByRole("dialog", { name: "Notifications" });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole("button", { name: /^Unread: SI cut-off for EXP-0418/ })).toBeVisible();
    await drawer.getByRole("tab", { name: "Unread" }).click();
    await drawer.getByRole("button", { name: "Mark all read" }).click();
    await expect(drawer.getByText("No unread notifications")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("banner").getByRole("button", { name: "Notifications", exact: true })).toBeVisible();
  });

  test("notifications: opening one goes to its record", async ({ page }) => {
    await page.goto("/");
    await page.keyboard.press("Shift+N");
    await page.getByRole("dialog", { name: "Notifications" }).getByRole("button", { name: /BL draft for EXP-0409/ }).click();
    // Mock mode redirects the legacy demo id to the documents module's own id for the same BL draft.
    await expect(page).toHaveURL(/\/documents\/(doc-bl-0409|[0-9a-f-]{36})$/);
  });

  test("⌘J opens the assist panel with Purser, and tabs switch", async ({ page }) => {
    await page.goto("/shipments");
    await expect(page.getByRole("button", { name: "Ask Purser" })).toBeVisible();
    await page.keyboard.press("ControlOrMeta+j");
    const panel = page.getByRole("complementary", { name: "Assist" });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("tab", { name: /Purser/ })).toHaveAttribute("aria-selected", "true");
    await panel.getByRole("tab", { name: /Comments/ }).click();
    await expect(panel.getByText("No comments yet")).toBeVisible();
    await page.keyboard.press("ControlOrMeta+j");
    await expect(panel).toBeHidden();
  });

  test("user menu switches theme and density", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: /Account menu/ }).click();
    const menu = page.getByRole("dialog", { name: "Account" });
    await menu.getByRole("radio", { name: "Dark" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await menu.getByRole("radio", { name: "Compact" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-density", "compact");
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
  });

  test("? opens keyboard shortcuts from the registry", async ({ page }) => {
    await page.goto("/");
    await page.locator("body").press("?");
    const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Search, open a record or run an action");
    await expect(dialog).toContainText("Go to Shipments");
    await dialog.getByPlaceholder("Find a shortcut").fill("sidebar");
    await expect(dialog).toContainText("Collapse or expand the sidebar");
    await axeClean(page, "[role=dialog]");
  });

  test("g then s goes to Shipments", async ({ page }) => {
    await page.goto("/");
    await page.locator("body").press("g");
    await page.locator("body").press("s");
    await expect(page).toHaveURL(/\/shipments$/);
  });

  test("workspace switcher lists workspaces and switches", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: /Workspace: Meridian Exports/ }).first().click();
    const menu = page.getByRole("menu", { name: "Switch workspace" });
    await expect(menu.getByRole("menuitemradio", { name: /Meridian Exports/ })).toHaveAttribute("aria-checked", "true");
    await menu.getByRole("menuitemradio", { name: /Nordhafen Handel/ }).click();
    await expect(page.getByRole("button", { name: /Workspace: Nordhafen Handel/ }).first()).toBeVisible();
  });

  test("help menu offers shortcuts and support", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Help" }).click();
    await page.getByRole("menuitem", { name: "Contact support" }).click();
    const drawer = page.getByRole("dialog", { name: "Contact support" });
    await drawer.getByRole("textbox").fill("The BL draft check flagged the wrong port.");
    await drawer.getByRole("button", { name: "Send to support" }).click();
    await expect(page.getByText("Sent to EximFlow support")).toBeVisible();
  });
});

test.describe("phone shell", () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) >= 900, "phone layout (bottom tabs below 900 px)");

  test("bottom tabs navigate and More lists every page", async ({ page }) => {
    await page.goto("/");
    const tabs = page.getByRole("navigation", { name: "Primary mobile" });
    await tabs.getByRole("link", { name: /Shipments/ }).click();
    await expect(page).toHaveURL(/\/shipments$/);
    await tabs.getByRole("button", { name: "More" }).click();
    const sheet = page.getByRole("dialog", { name: "All pages" });
    await expect(sheet.getByRole("link", { name: "Letters of credit" })).toBeVisible();
    await sheet.getByRole("link", { name: "Parties" }).click();
    await expect(page).toHaveURL(/\/parties$/);
    const box = await tabs.getByRole("link", { name: /Shipments/ }).boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
  });

  test("search icon opens the palette full screen", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Search or ask" }).click();
    const dialog = page.getByRole("dialog", { name: "Command palette" });
    await expect(dialog).toBeVisible();
    const box = await dialog.boundingBox();
    // Full screen on phones; a centred dialog from 768 px (iPad portrait).
    if (page.viewportSize()!.width < 768) expect(box!.width).toBeGreaterThanOrEqual(page.viewportSize()!.width - 4);
    else expect(box!.width).toBeLessThanOrEqual(640);
  });
});

test.describe("access and states", () => {
  test("sign in as a demo person lands where they were going", async ({ page }) => {
    await page.goto("/sign-in?next=%2Fshipments");
    await expect(page.getByRole("heading", { level: 1, name: "Sign in to EximFlow" })).toBeVisible();
    await axeClean(page);
    await page.getByRole("button", { name: /Continue as Meera Iyer, Finance/ }).click();
    await expect(page).toHaveURL(/\/shipments$/);
  });

  test("sign in by email validates", async ({ page }) => {
    await page.goto("/sign-in");
    await page.getByRole("button", { name: "Continue with email" }).click();
    await expect(page.getByText("Enter an email address like name@company.com.")).toBeVisible();
    await page.getByLabel("Email").fill("nobody@elsewhere.example");
    await page.getByRole("button", { name: "Continue with email" }).click();
    await expect(page.getByText(/There’s no account with that email/)).toBeVisible();
    await page.getByLabel("Email").fill("neha@meridian-exports.example");
    await page.getByRole("button", { name: "Continue with email" }).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test("sign out from the user menu", async ({ page, isMobile }) => {
    await page.goto("/");
    await page.getByRole("button", { name: /Account menu/ }).click();
    await page.getByRole("dialog", { name: "Account" }).getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/sign-in/);
    await expect(page.getByText("You’ve signed out.")).toBeVisible();
    test.info().annotations.push({ type: "layout", description: isMobile ? "phone" : "desktop" });
  });

  test("sign up creates a workspace in two steps", async ({ page }) => {
    await page.goto("/sign-up");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("Enter your name.")).toBeVisible();
    await page.getByLabel("Full name").fill("Ana Costa");
    await page.getByLabel("Work email").fill("ana@lisboa-trade.example");
    await page.getByLabel("Password").fill("a long passphrase 42");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Set up your company" })).toBeVisible();
    await page.getByLabel("Company name").fill("Lisboa Trade Lda");
    await page.getByRole("combobox", { name: "Country" }).click();
    await page.keyboard.type("Portugal");
    await page.getByRole("option", { name: /Portugal/ }).click();
    await expect(page.getByRole("combobox", { name: "Base currency" })).toHaveValue(/Euro|EUR/);
    await expect(page.getByText(/Portugal country pack will be switched on/)).toBeVisible();
    await page.getByRole("button", { name: "Create Lisboa Trade Lda" }).click();
    await expect(page).toHaveURL(/\/onboarding/);
  });

  test("invitation shows workspace and role, and joins", async ({ page }) => {
    await page.goto("/invite/demo");
    await expect(page.getByRole("heading", { level: 1, name: "Join Meridian Exports" })).toBeVisible();
    await expect(page.getByText(/as Operations/)).toBeVisible();
    await page.getByLabel("Full name").fill("Tomás Ruiz");
    await page.getByLabel("Password").fill("another long phrase");
    await page.getByRole("button", { name: "Join Meridian Exports" }).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test("expired invitation explains what to do", async ({ page }) => {
    await page.goto("/invite/expired");
    await expect(page.getByText(/This invitation has expired/)).toBeVisible();
  });

  test("reset password: request a link, then set a new one", async ({ page }) => {
    await page.goto("/reset");
    await page.getByLabel("Email").fill("asha@meridian-exports.example");
    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
    await page.goto("/reset?token=abc123");
    await page.getByLabel("New password", { exact: true }).filter({ visible: true }).fill("a brand new phrase");
    // A streamed Suspense leftover (<div hidden id="S:0">) can briefly hold a hidden copy of the form under CI load.
    await page.getByLabel("Confirm new password").filter({ visible: true }).fill("a different phrase");
    await page.getByRole("button", { name: "Set new password" }).click();
    await expect(page.getByText("The passwords don’t match.")).toBeVisible();
    await page.getByLabel("Confirm new password").filter({ visible: true }).fill("a brand new phrase");
    await page.getByRole("button", { name: "Set new password" }).click();
    await expect(page).toHaveURL(/\/sign-in\?reset=1/);
    await expect(page.getByText("Your password is changed.")).toBeVisible();
  });

  test("no access names the permission and who to ask", async ({ page }) => {
    await as(page, "demo_viewer");
    await page.goto("/settings/users");
    await expect(page.getByRole("heading", { level: 1, name: "Your role can’t open this page" })).toBeVisible();
    await expect(page.getByText("Manage users and roles")).toBeVisible();
    await expect(page.getByText("Asha Mehta")).toBeVisible();
    await page.getByRole("button", { name: "Ask for access" }).click();
    await expect(page.getByRole("button", { name: "Access requested" })).toBeDisabled();
    await axeClean(page);
  });

  test("viewer doesn't see settings they can't use", async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) < 1280, "full sidebar");
    await as(page, "demo_viewer");
    await page.goto("/");
    await page.getByRole("button", { name: "Show all settings" }).click();
    await expect(page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Users" })).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Profile and preferences" })).toBeVisible();
  });

  test("AI off hides the AI group and Ask Purser", async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) < 1280, "full sidebar");
    await as(page, "demo_owner", { ef_mock_ai: "off" });
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Primary" });
    await expect(nav.getByRole("group", { name: "Home" })).toBeVisible();
    await expect(nav.getByRole("group", { name: "AI" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Ask Purser" })).toHaveCount(0);
  });

  test("workspace on hold shows the suspended state", async ({ page }) => {
    await page.goto("/shipments?workspace=suspended");
    await expect(page.getByRole("heading", { level: 1, name: /is on hold/ })).toBeVisible();
    await expect(page.getByRole("link", { name: "Update billing" })).toBeVisible();
    await page.goto("/?workspace=active");
    await expect(page.getByRole("heading", { level: 1, name: /is on hold/ })).toHaveCount(0);
  });

  test("offline banner while the connection is down", async ({ page, context }) => {
    await page.goto("/");
    await context.setOffline(true);
    await expect(page.getByRole("status").filter({ hasText: "You’re offline" })).toBeVisible();
    await context.setOffline(false);
    await expect(page.getByText("Back online")).toBeVisible();
  });

  test("profile saves name and phone", async ({ page }) => {
    await page.goto("/settings/profile");
    const name = page.getByLabel("Full name");
    await expect(name).not.toHaveValue("");
    await name.fill("Asha R. Mehta");
    await page.getByLabel(/^Phone/).fill("+91 22 4000 1234");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Profile saved")).toBeVisible();
    await expect(page.getByRole("button", { name: "Save changes" })).toBeDisabled();
  });

  test("profile notification settings save", async ({ page }) => {
    await page.goto("/settings/profile#notifications");
    await page.getByRole("switch", { name: "Email: Shipment alerts" }).click();
    await page.getByRole("button", { name: "Save notification settings" }).click();
    await expect(page.getByText("Notification settings saved")).toBeVisible();
    await axeClean(page);
  });
});

test.describe("PWA", () => {
  test("manifest, icons and the service worker are served", async ({ request }) => {
    const manifest = await (await request.get("/manifest.webmanifest")).json();
    expect(manifest.name).toBe("EximFlow");
    expect(manifest.display).toBe("standalone");
    for (const icon of manifest.icons) expect((await request.get(icon.src)).status()).toBe(200);
    expect((await request.get("/sw.js")).status()).toBe(200);
    expect((await request.get("/offline.html")).status()).toBe(200);
  });
});
