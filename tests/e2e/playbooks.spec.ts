import { expect, test, type Page } from "@playwright/test";

/**
 * Playbooks (TSK-03, TSK-04), mock mode: create a playbook, apply it to a shipment and see the tasks it adds,
 * at desktop and phone. The http adapter is covered by lib/api/operations/__tests__/playbooks-http.test.ts.
 */

const uid = (ns: string, n: number) =>
  `${[...ns.slice(0, 4).padEnd(4, "-")].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("").slice(0, 8)}-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const SHIPMENT_0418 = uid("shp", 418);

async function create(page: Page, name: string, task: string) {
  await page.goto("/settings/playbooks?playbook=new");
  const drawer = page.getByRole("dialog", { name: "New playbook", exact: true });
  await drawer.getByRole("textbox", { name: "Name", exact: true }).fill(name);
  await drawer.getByRole("textbox", { name: "Task", exact: true }).fill(task);
  await drawer.getByRole("button", { name: "Create playbook", exact: true }).click();
  await expect(page.getByText(`Created “${name}”`, { exact: true })).toBeVisible();
}

test.describe("playbooks", () => {
  test("create a playbook and see it in the list", async ({ page }) => {
    await create(page, "Reefer export e2e", "Pre-cool the container");
    await expect(page.getByRole("listitem").filter({ hasText: "Reefer export e2e" }).filter({ visible: true })).toHaveCount(1);
  });

  test("a name already in use is flagged on the name field", async ({ page }) => {
    await page.goto("/settings/playbooks?playbook=new");
    const drawer = page.getByRole("dialog", { name: "New playbook", exact: true });
    await drawer.getByRole("textbox", { name: "Name", exact: true }).fill("FCL export, sea");
    await drawer.getByRole("textbox", { name: "Task", exact: true }).fill("Book the slot");
    await drawer.getByRole("button", { name: "Create playbook", exact: true }).click();
    await expect(drawer.getByText("Another playbook already has this name", { exact: true })).toBeVisible();
  });

  test("apply a playbook and see how many tasks were added", async ({ page }) => {
    await page.goto(`/tasks?apply=playbook&shipment=${SHIPMENT_0418}`);
    const dialog = page.getByRole("dialog", { name: "Apply a playbook", exact: true });
    await dialog.getByRole("radio", { name: /^FCL export, sea/ }).click();
    await dialog.getByRole("button", { name: /^Create \d+ tasks?$/ }).click();
    await expect(dialog.getByTestId("apply-result")).toBeVisible();
    await expect(dialog.getByText(/^\d+ tasks? added$/)).toBeVisible();
    await dialog.getByRole("button", { name: "Done", exact: true }).click();
    await expect(dialog).toBeHidden();
    // The tasks screen behind the dialog refreshed: the first step's task is in my list (the shipment's owner is me).
    await expect(page.getByRole("button", { name: "Send SI to forwarder", exact: true }).filter({ visible: true }).first()).toBeVisible();
  });
});
