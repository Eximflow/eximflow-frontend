import { describe, expect, it } from "vitest";
import { ALL_ITEMS, MOBILE_TABS, NAV, crumbsForPath, currentItemId, isActive, itemForPath, permissionForPath, visibleNav } from "@/components/shell/nav";
import messages from "@/messages/en/shell.json";

const nav = messages.nav as Record<string, unknown>;

describe("navigation model", () => {
  it("has every work group in order", () => {
    expect(NAV.map((g) => g.id)).toEqual(["home", "sell", "buy", "ship", "money", "masters", "insights", "ai", "settings"]);
  });

  it("has a label for every item and group", () => {
    for (const item of [...ALL_ITEMS, ...MOBILE_TABS]) expect(nav[item.id], item.id).toBeTypeOf("string");
    for (const g of NAV) expect((nav.group as Record<string, string>)[g.id]).toBeTypeOf("string");
  });

  it("has unique ids and hrefs", () => {
    const ids = ALL_ITEMS.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    const hrefs = ALL_ITEMS.map((i) => i.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it("covers SCOPE §6 and the inventory routes", () => {
    const hrefs = new Set(ALL_ITEMS.map((i) => i.href));
    for (const r of ["/", "/tasks", "/inbox", "/sales", "/sales/enquiries", "/sales/quotations", "/sales/orders", "/purchasing/orders", "/stock", "/shipments", "/documents", "/customs", "/letters-of-credit", "/bank-submissions", "/payments", "/payments/invoices", "/payments/receipts", "/payments/realisation", "/payments/incentives", "/parties", "/products", "/price-lists", "/reports", "/purser", "/approvals", "/automations", "/settings", "/settings/profile", "/settings/company", "/settings/registrations", "/settings/bank-accounts", "/settings/users", "/settings/roles", "/settings/approval-limits", "/settings/numbering", "/settings/templates", "/settings/message-templates", "/settings/fx-rates", "/settings/country-packs", "/rule-packs", "/integrations", "/settings/data", "/settings/audit", "/settings/security", "/settings/billing"])
      expect(hrefs.has(r), r).toBe(true);
  });

  it("picks the longest matching item", () => {
    expect(itemForPath("/payments/invoices/INV-1")?.id).toBe("invoices");
    expect(itemForPath("/payments")?.id).toBe("payments");
    expect(itemForPath("/")?.id).toBe("operations");
    expect(itemForPath("/orders")?.id).toBe("salesOrders");
    expect(currentItemId("/settings/profile")).toBe("profile");
    expect(itemForPath("/nope")).toBeUndefined();
  });

  it("matches active state on segment boundaries", () => {
    expect(isActive("/shipments/EXP-1", "/shipments")).toBe(true);
    expect(isActive("/shipmentsx", "/shipments")).toBe(false);
    expect(isActive("/shipments", "/")).toBe(false);
  });

  it("builds breadcrumbs: group › page › record", () => {
    expect(crumbsForPath("/shipments/EXP-0418")).toEqual([
      { label: "nav.group.ship" },
      { label: "nav.shipments", href: "/shipments" },
      { label: "EXP-0418", literal: true, mono: true, href: "/shipments/EXP-0418" },
    ]);
    expect(crumbsForPath("/")).toEqual([{ label: "nav.operations", href: "/" }]);
  });

  it("hides items by permission and the AI group when AI is off", () => {
    const viewer = visibleNav({ can: (p) => !p || ["tenant:read", "master:read", "trade:read"].includes(p), aiEnabled: false });
    expect(viewer.map((g) => g.id)).not.toContain("ai");
    expect(viewer.flatMap((g) => g.items).map((i) => i.id)).not.toContain("payments");
    expect(viewer.flatMap((g) => g.items).map((i) => i.id)).not.toContain("users");
    const owner = visibleNav({ can: () => true, aiEnabled: true });
    expect(owner.map((g) => g.id)).toContain("ai");
    expect(permissionForPath("/settings/users")).toBe("members:manage");
    expect(permissionForPath("/settings/profile")).toBeUndefined();
  });

  it("gates Bank accounts on finance:read (view); add/edit needs finance:write on the screen", () => {
    expect(permissionForPath("/settings/bank-accounts")).toBe("finance:read");
    const ids = (perms: string[]) => visibleNav({ can: (p) => !p || perms.includes(p), aiEnabled: false }).flatMap((g) => g.items).map((i) => i.id);
    expect(ids(["finance:read"])).toContain("bankAccounts");
    expect(ids(["settings:manage", "trade:read"])).not.toContain("bankAccounts");
  });

  it("phone tabs are Home, Tasks, Shipments, Inbox", () => {
    expect(MOBILE_TABS.map((t) => t.href)).toEqual(["/", "/tasks", "/shipments", "/inbox"]);
  });
});
