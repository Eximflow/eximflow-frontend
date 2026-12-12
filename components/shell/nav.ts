/**
 * The whole navigation, written once by F0 shell: SCOPE_OF_WORK §6 + SCREEN_INVENTORY routes + plan §4.
 * Module agents never edit entries; if a route is missing, add ONE line to the right group (additive).
 *
 * Labels are i18n keys in messages/en/shell.json under `nav.<id>` (groups: `nav.group.<id>`).
 * `permission` hides the item (and guards the route) for roles without it. `ai` items show only when AI is on.
 */
import type { ShellIconName } from "./nav-icons";
import type { Permission } from "./session";

export type CountKey = "approvals" | "tasks" | "inbox" | "notifications";

export interface NavItem {
  id: string;
  href: string;
  icon: ShellIconName;
  /** Badge with the number of things waiting. */
  count?: CountKey;
  /** Count shown as the AI gradient badge (decisions waiting on a person). */
  urgent?: boolean;
  permission?: Permission;
  /** Shown only when the AI layer is on (GET /ai/features → enabled). */
  ai?: boolean;
  /** Other path prefixes that make this item current (legacy routes). */
  match?: string[];
  /** Not a page: opens a shell surface instead. */
  action?: "notifications";
  /** Screen ids it covers, for traceability. */
  screens?: string[];
}

export interface NavGroup {
  id: "home" | "sell" | "buy" | "ship" | "money" | "masters" | "insights" | "ai" | "settings";
  icon: ShellIconName;
  items: NavItem[];
  ai?: boolean;
}

export const NAV: NavGroup[] = [
  {
    id: "home",
    icon: "home",
    items: [
      { id: "operations", href: "/", icon: "pulse", screens: ["HOM-01", "HOM-02"] },
      { id: "ownerDashboard", href: "/dashboards/owner", icon: "dashboards", permission: "trade:read", screens: ["HOM-04"] },
      { id: "alerts", href: "/alerts", icon: "bell", permission: "trade:read", screens: ["HOM-04"] },
      { id: "tasks", href: "/tasks", icon: "tasks", count: "tasks", screens: ["TSK-01"] },
      { id: "inbox", href: "/inbox", icon: "inbox", count: "inbox", screens: ["INB-01"] },
      { id: "cases", href: "/cases", icon: "inbox", permission: "trade:read", screens: ["CAS-01", "CAS-02"] }, // #149
      { id: "notifications", href: "/notifications", icon: "bell", count: "notifications", action: "notifications", screens: ["SH-05"] },
      { id: "calendar", href: "/calendar", icon: "calendar", screens: ["CAL-01"] },
      { id: "activity", href: "/activity", icon: "activity", screens: ["HOM-03"] },
    ],
  },
  {
    id: "sell",
    icon: "pipeline",
    items: [
      { id: "pipeline", href: "/sales", icon: "pipeline", permission: "trade:read", screens: ["SAL-01"] },
      { id: "enquiries", href: "/sales/enquiries", icon: "enquiry", permission: "trade:read", screens: ["ENQ-01"] },
      { id: "quotations", href: "/sales/quotations", icon: "quote", permission: "trade:read", screens: ["QUO-01"] },
      { id: "salesOrders", href: "/sales/orders", icon: "order", permission: "trade:read", match: ["/orders"], screens: ["SO-01"] },
      { id: "returns", href: "/returns", icon: "order", permission: "trade:read", screens: ["RET-01"] }, // #147
    ],
  },
  {
    id: "buy",
    icon: "po",
    items: [
      { id: "purchaseOrders", href: "/purchasing/orders", icon: "po", permission: "trade:read", screens: ["PO-01"] },
      { id: "openDemand", href: "/purchasing/demand", icon: "po", permission: "trade:read", screens: ["PO-01"] }, // #242
      { id: "goodsReceipts", href: "/purchasing/receipts", icon: "receipt", permission: "trade:read", screens: ["GRN-01"] },
      { id: "jobWork", href: "/purchasing/job-work", icon: "po", permission: "trade:read", screens: ["JW-01"] }, // #148
      { id: "rfqs", href: "/purchasing/rfqs", icon: "rfq", permission: "trade:read", screens: ["RFQ-01"] },
      { id: "stock", href: "/stock", icon: "stock", permission: "trade:read", screens: ["STK-01"] },
    ],
  },
  {
    id: "ship",
    icon: "ship",
    items: [
      { id: "shipments", href: "/shipments", icon: "ship", permission: "trade:read", screens: ["SHP-01"] },
      { id: "documents", href: "/documents", icon: "doc", permission: "trade:read", screens: ["DOC-01"] },
      { id: "customs", href: "/customs", icon: "customs", permission: "trade:read", screens: ["CUS-01"] },
      { id: "lettersOfCredit", href: "/letters-of-credit", icon: "lc", permission: "trade:read", screens: ["LC-01"] },
      { id: "bankSubmissions", href: "/bank-submissions", icon: "bank", permission: "trade:read", screens: ["BNK-01"] },
      { id: "guarantees", href: "/guarantees", icon: "bank", permission: "finance:read", screens: ["GTE-01"] }, // #146
      { id: "compliance", href: "/compliance", icon: "compliance", permission: "trade:read", screens: ["CMP-01"] },
      { id: "screening", href: "/compliance/screening", icon: "compliance", permission: "master:read", screens: ["SCR-01"] },
      { id: "claims", href: "/claims", icon: "claims", permission: "trade:read", screens: ["CLM-01"] },
      { id: "shareLinks", href: "/share-links", icon: "external", permission: "trade:read", screens: ["SHP-21"] },
    ],
  },
  {
    id: "money",
    icon: "cash",
    items: [
      { id: "payments", href: "/payments", icon: "cash", permission: "finance:read", screens: ["PAY-01"] },
      { id: "invoices", href: "/payments/invoices", icon: "invoice", permission: "finance:read", screens: ["INV-01"] },
      { id: "receipts", href: "/payments/receipts", icon: "receiptMoney", permission: "finance:read", screens: ["RCP-01"] },
      { id: "proceeds", href: "/payments/realisation", icon: "proceeds", permission: "finance:read", screens: ["RLS-01"] },
      { id: "incentives", href: "/payments/incentives", icon: "incentive", permission: "finance:read", screens: ["INC-01"] },
      { id: "costs", href: "/payments/costs", icon: "costs", permission: "finance:read", screens: ["CST-01"] },
      { id: "forwards", href: "/payments/forwards", icon: "forwards", permission: "finance:read", screens: ["FX-02"] },
      { id: "commissions", href: "/payments/commissions", icon: "cash", permission: "finance:read", screens: ["AGT-02"] }, // #144
      { id: "licences", href: "/licences", icon: "licence", permission: "finance:read", screens: ["LIC-01"] },
    ],
  },
  {
    id: "masters",
    icon: "parties",
    items: [
      { id: "parties", href: "/parties", icon: "parties", permission: "master:read", screens: ["PTY-01"] },
      { id: "products", href: "/products", icon: "product", permission: "master:read", screens: ["PRD-01"] },
      { id: "priceLists", href: "/price-lists", icon: "price", permission: "master:read", screens: ["PRL-01"] },
    ],
  },
  {
    id: "insights",
    icon: "reports",
    items: [
      { id: "reports", href: "/reports", icon: "reports", screens: ["RPT-01"] },
      { id: "dashboards", href: "/dashboards", icon: "dashboards" },
    ],
  },
  {
    id: "ai",
    icon: "sparkle",
    ai: true,
    items: [
      { id: "purser", href: "/purser", icon: "sparkle", ai: true, screens: ["AI-01"] },
      { id: "approvals", href: "/approvals", icon: "approvals", count: "approvals", urgent: true, screens: ["AI-02", "AI-05"] },
      { id: "desks", href: "/ai/desks", icon: "desks", ai: true },
      { id: "automations", href: "/automations", icon: "automations", ai: true, screens: ["AI-06"] },
      { id: "aiActivity", href: "/ai/activity", icon: "aiActivity", ai: true },
      { id: "aiAccuracy", href: "/ai/accuracy", icon: "pulse", ai: true, screens: ["AI-12"] },
      { id: "aiAutonomy", href: "/ai/autonomy", icon: "rules", ai: true },
      { id: "aiMemory", href: "/ai/memory", icon: "check", ai: true, screens: ["AI-07"] },
      { id: "voiceNotes", href: "/ai/voice-notes", icon: "chat", ai: true, permission: "trade:read", screens: ["AIA-02"] },
      { id: "regulatoryWatch", href: "/ai/regulatory-watch", icon: "globe", ai: true, screens: ["AIA-03"] },
      { id: "recovery", href: "/ai/recovery", icon: "refresh", ai: true, permission: "trade:read", screens: ["AIA-07"] },
    ],
  },
  {
    id: "settings",
    icon: "settings",
    items: [
      { id: "settingsHome", href: "/settings", icon: "settings", screens: ["SET-01"] },
      { id: "profile", href: "/settings/profile", icon: "user", screens: ["SH-07"] },
      { id: "company", href: "/settings/company", icon: "building", permission: "settings:manage", screens: ["SET-02"] },
      { id: "registrations", href: "/settings/registrations", icon: "licence", permission: "settings:manage", screens: ["SET-03"] },
      { id: "bankAccounts", href: "/settings/bank-accounts", icon: "bank", permission: "finance:read", screens: ["SET-04"] },
      { id: "locations", href: "/settings/locations", icon: "building", permission: "settings:manage", screens: ["SET-05"] },
      { id: "users", href: "/settings/users", icon: "parties", permission: "members:manage", screens: ["SET-06"] },
      { id: "outsidePeople", href: "/settings/outside-people", icon: "parties", permission: "members:manage", screens: ["SET-06b"] },
      { id: "roles", href: "/settings/roles", icon: "lock", permission: "members:manage", screens: ["SET-07"] },
      { id: "approvalLimits", href: "/settings/approval-limits", icon: "approvals", permission: "settings:manage", screens: ["SET-08"] },
      { id: "numbering", href: "/settings/numbering", icon: "hash", permission: "settings:manage", screens: ["SET-09"] },
      { id: "templates", href: "/settings/templates", icon: "doc", permission: "settings:manage", screens: ["TPL-01"] },
      { id: "messageTemplates", href: "/settings/message-templates", icon: "mail", permission: "settings:manage", screens: ["MSG-02"] },
      { id: "lists", href: "/settings/lists", icon: "rows", permission: "settings:manage", screens: ["SET-10"] },
      { id: "playbooks", href: "/settings/playbooks", icon: "tasks", permission: "settings:manage", screens: ["TSK-03"] },
      { id: "fxRates", href: "/settings/fx-rates", icon: "forwards", permission: "finance:read", screens: ["FX-01"] },
      { id: "countryPacks", href: "/settings/country-packs", icon: "globe", permission: "settings:manage", screens: ["SET-11"] },
      { id: "rulePacks", href: "/rule-packs", icon: "rules", screens: ["SET-12"] },
      { id: "integrations", href: "/integrations", icon: "plug", screens: ["SET-13", "TLY-01"] },
      { id: "aiFeatures", href: "/settings/ai", icon: "sparkle", screens: ["AIA-06"] },
      { id: "aiSkills", href: "/settings/ai/skills", icon: "rules", screens: ["AIA-05"] },
      { id: "externalSystems", href: "/settings/external-systems", icon: "external", permission: "integrations:manage", screens: ["AIA-04"] },
      { id: "leadSources", href: "/settings/lead-sources", icon: "plug", permission: "settings:manage", screens: ["LEAD-01"] }, // #150
      { id: "bankFacilities", href: "/settings/bank-facilities", icon: "lc", permission: "finance:read", screens: ["BNK-05"] },
      { id: "insurance", href: "/settings/insurance", icon: "customs", permission: "finance:read", screens: ["INS-01"] },
      { id: "data", href: "/settings/data", icon: "download", permission: "workspace:data", screens: ["IMX-01", "IMX-02"] },
      { id: "audit", href: "/settings/audit", icon: "activity", permission: "audit:read", screens: ["SET-14"] },
      { id: "security", href: "/settings/security", icon: "lock", permission: "tenant:manage", screens: ["SET-15"] },
      { id: "billing", href: "/settings/billing", icon: "invoice", permission: "tenant:manage", screens: ["SET-16"] },
    ],
  },
];

/** Phone bottom tabs (SCOPE §6): Home, Tasks, Shipments, Inbox, then More. */
export const MOBILE_TABS: NavItem[] = [
  { id: "tabHome", href: "/", icon: "home" },
  { id: "tabTasks", href: "/tasks", icon: "tasks", count: "tasks" },
  { id: "tabShipments", href: "/shipments", icon: "ship" },
  { id: "tabInbox", href: "/inbox", icon: "inbox", count: "inbox" },
];

export interface NavFilter {
  can: (p: Permission | undefined) => boolean;
  aiEnabled: boolean;
}

/** The groups and items this person sees. */
export function visibleNav(filter: NavFilter): NavGroup[] {
  return NAV.filter((g) => !g.ai || filter.aiEnabled)
    .map((g) => ({ ...g, items: g.items.filter((i) => (!i.ai || filter.aiEnabled) && filter.can(i.permission)) }))
    .filter((g) => g.items.length > 0);
}

export const ALL_ITEMS: (NavItem & { group: NavGroup["id"] })[] = NAV.flatMap((g) => g.items.map((i) => ({ ...i, group: g.id })));

function matches(pathname: string, prefix: string): boolean {
  return prefix === "/" ? pathname === "/" : pathname === prefix || pathname.startsWith(prefix + "/");
}

export function isActive(pathname: string, item: Pick<NavItem, "href" | "match"> | string): boolean {
  const it = typeof item === "string" ? { href: item } : item;
  return matches(pathname, it.href) || (it.match ?? []).some((m) => matches(pathname, m));
}

/** The nav item a path belongs to: the longest matching href wins (/payments/invoices over /payments). */
export function itemForPath(pathname: string): (NavItem & { group: NavGroup["id"] }) | undefined {
  let best: (NavItem & { group: NavGroup["id"] }) | undefined;
  let bestLen = -1;
  for (const item of ALL_ITEMS) {
    if (item.action) continue;
    for (const prefix of [item.href, ...(item.match ?? [])]) {
      if (matches(pathname, prefix) && prefix.length > bestLen) {
        best = item;
        bestLen = prefix.length;
      }
    }
  }
  return best;
}

/** The single item that is "current" in a list (so /payments isn't lit while on /payments/invoices). */
export function currentItemId(pathname: string): string | undefined {
  return itemForPath(pathname)?.id;
}

export interface Crumb {
  /** i18n key (`nav.…`) or literal text when `literal` is set. */
  label: string;
  literal?: boolean;
  href?: string;
  mono?: boolean;
}

/** Group › Item › (record) trail for a path. The record crumb comes from the page (useBreadcrumb). */
export function crumbsForPath(pathname: string): Crumb[] {
  const item = itemForPath(pathname);
  if (!item) return [];
  const trail: Crumb[] = [];
  if (item.group !== "home" || item.href !== "/") trail.push({ label: `nav.group.${item.group}` });
  trail.push({ label: `nav.${item.id}`, href: item.href });
  // Deeper paths: show the remaining segment as a mono reference until the page names it.
  const rest = pathname.slice(item.href === "/" ? 1 : item.href.length).split("/").filter(Boolean);
  if (rest.length) trail.push({ label: decodeURIComponent(rest[0]), literal: true, mono: true, href: `${item.href === "/" ? "" : item.href}/${rest[0]}` });
  return trail;
}

/** Permission a path needs (from the nav). Undefined = anyone signed in. */
export function permissionForPath(pathname: string): Permission | undefined {
  return itemForPath(pathname)?.permission;
}
