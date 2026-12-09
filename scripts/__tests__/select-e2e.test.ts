import { describe, expect, it } from "vitest";
import { importersOf, importsOf, reverseGraph, routeOf, routesGrep, sectionOf, sectionsOfSpec, select, FULL_SHARDS } from "../ci/select-e2e.mjs";

/** A small synthetic app: two domains, a shared barrel, the shell layout, and specs that visit them. */
const SOURCES: Record<string, string> = {
  "app/(app)/layout.tsx": `import { Shell } from "@/components/shell/shell";\nexport default Shell;`,
  "app/(app)/shipments/page.tsx": `import { ShipmentsScreen } from "@/components/shipments/shipments-screen";`,
  "app/(app)/shipments/[id]/page.tsx": `import { ShipmentScreen } from "@/components/shipments/shipment-screen";`,
  "app/(app)/payments/page.tsx": `import { PaymentsScreen } from "@/components/money/payments-screen";`,
  "app/(app)/settings/users/page.tsx": `import { UsersScreen } from "@/components/settings/users-screen";`,
  "app/(app)/settings/billing/page.tsx": `import { BillingScreen } from "@/components/settings/billing-screen";`,
  "components/shell/shell.tsx": `import { useBell } from "@/lib/api/notifications";`,
  "components/shipments/shipments-screen.tsx": `import { ListPage } from "@/components/patterns";\nimport { useShipments } from "@/lib/api/shipments";\nconst t = useT("shipments");`,
  "components/shipments/shipment-screen.tsx": `import { RecordPage } from "@/components/patterns";\nimport { useShipments } from "@/lib/api/shipments";\nexport function ShipmentScreen() { return "<div className='max-md:hidden' />"; }`,
  "components/money/payments-screen.tsx": `import { RecordPage } from "@/components/patterns";\nconst t = useT("money");`,
  "components/settings/users-screen.tsx": `export function UsersScreen() {}`,
  "components/settings/billing-screen.tsx": `export function BillingScreen() {}`,
  "components/patterns/index.ts": `export { ListPage } from "./list/list-page";\nexport { RecordPage } from "./record/record-page";`,
  "components/patterns/list/list-page.tsx": `export function ListPage() {}`,
  "components/patterns/record/record-page.tsx": `export function RecordPage() {}`,
  "lib/api/shipments/index.ts": `export * from "./hooks";`,
  "lib/api/shipments/hooks.ts": `export function useShipments() {}`,
  "lib/api/notifications/index.ts": `export function useBell() {}`,
  "lib/i18n/config.ts": `export const NAMESPACES = [];`,
  "lib/print/samples.ts": `export const samplesOf = () => [];`,
  "messages/en/shipments.json": `{}`,
  "messages/es/shipments.json": `{}`,
  "messages/de/shipments.json": `{}`,
  "tests/e2e/shipments.spec.ts": `await page.goto("/shipments");\nawait page.goto(\`/shipments/\${id}\`);`,
  "tests/e2e/money.spec.ts": `await page.goto("/payments");`,
  "tests/e2e/users.spec.ts": `await page.goto("/settings/users");`,
  "tests/e2e/settings.spec.ts": `await page.goto("/settings");`,
  "tests/e2e/print.spec.ts": `import { samplesOf } from "../../lib/print/samples";\nawait page.goto("/print/x");`,
  "tests/e2e/routes.spec.ts": `// every route`,
  "tests/e2e/global.spec.ts": `await page.goto("/shipments");`,
  "tests/e2e/shell.spec.ts": `await page.goto("/payments");`,
  "tests/e2e/i18n-es.spec.ts": `await page.goto("/shipments");`,
  "tests/e2e/a.spec.ts": `await page.goto("/a");`,
  "tests/e2e/b.spec.ts": `await page.goto("/b");`,
  "tests/e2e/c.spec.ts": `await page.goto("/c");`,
};

const run = (files: (string | { file: string; diff?: string[]; deleted?: boolean })[], full = false) =>
  select({ changed: files.map((f) => (typeof f === "string" ? { file: f, diff: [] } : f)), sources: SOURCES, full });
const names = (specs: string[]) => specs.map((s) => s.replace("tests/e2e/", "").replace(".spec.ts", ""));

describe("select-e2e helpers", () => {
  it("maps page files to routes like routes.spec does", () => {
    expect(routeOf("app/(app)/shipments/[id]/page.tsx")).toBe("/shipments/[id]");
    expect(routeOf("app/(app)/page.tsx")).toBe("/");
    expect(routeOf("app/(app)/_parts/page.tsx")).toBeNull();
  });

  it("reads named, default, namespace, side-effect and re-export imports", () => {
    const imps = importsOf(
      `import A, { b, type C as D } from "./x";\nimport * as ns from "./y";\nimport "./z.css";\nexport { e as f } from "./w";\nexport * from "./v";\nconst m = await import("./u");`,
    );
    type Imp = { spec: string; names: Set<string> | "*"; reexport: Map<string, string> | "*" | null };
    const all = imps as Imp[];
    const of = (spec: string) => all.find((i) => i.spec === spec)!;
    expect(all.map((i) => i.spec).sort()).toEqual(["./u", "./v", "./w", "./x", "./y", "./z.css"]);
    expect([...(of("./x").names as Set<string>)].sort()).toEqual(["C", "b", "default"]);
    expect(of("./y").names).toBe("*");
    expect([...(of("./w").reexport as Map<string, string>)]).toEqual([["e", "f"]]);
    expect(of("./v").reexport).toBe("*");
  });

  it("follows a barrel only to the modules that import the changed module's names", () => {
    const rev = reverseGraph(SOURCES);
    const hit = importersOf("components/patterns/list/list-page.tsx", rev);
    expect(hit).toContain("components/shipments/shipments-screen.tsx");
    expect(hit).not.toContain("components/money/payments-screen.tsx");
    expect(hit).not.toContain("components/shipments/shipment-screen.tsx");
    // export * passes every name through.
    expect(importersOf("lib/api/shipments/hooks.ts", rev)).toContain("app/(app)/shipments/[id]/page.tsx");
  });

  it("splits settings and AI by their second segment", () => {
    expect(sectionOf("/settings/users")).toBe("settings/users");
    expect(sectionOf("/shipments/[id]")).toBe("shipments");
    expect(sectionOf("/")).toBe("");
    expect([...sectionsOfSpec(`goto("/settings"); goto("/settings/users?x=1"); expect(page).toHaveURL(/\\/shipments\\//)`)].sort()).toEqual(
      ["settings", "settings/users", "shipments"],
    );
  });

  it("builds a grep that keeps other specs whole and narrows routes.spec to the touched routes", () => {
    const re = new RegExp(routesGrep(["/shipments/[id]", "/payments"]));
    expect(re.test(" desktop routes.spec.ts renders /shipments/EXP-0418")).toBe(true);
    expect(re.test(" desktop routes.spec.ts renders /payments")).toBe(true);
    expect(re.test(" desktop routes.spec.ts renders /payments/invoices")).toBe(false);
    expect(re.test(" desktop routes.spec.ts renders /shipments")).toBe(false);
    expect(re.test(" desktop sales.spec.ts quotation > sends")).toBe(true);
  });
});

describe("select-e2e decisions", () => {
  it("skips everything for docs", () => {
    const d = run(["docs/AGENT_BRIEF.md", "README.md"]);
    expect(d).toMatchObject({ mode: "none", vitest: "none", e2e: false });
  });

  it("runs the full suite on pushes, merge queue, nightly and ci:full", () => {
    expect(run([], true)).toMatchObject({ mode: "full", vitest: "full", e2e: true, projects: ["desktop", "phone"], shards: FULL_SHARDS });
  });

  it("a screen change in one domain runs that domain's specs and its routes, desktop only", () => {
    const d = run(["components/money/payments-screen.tsx"]);
    expect(d.mode).toBe("selective");
    expect(d.vitest).toBe("changed");
    expect(names(d.specs)).toEqual(["money", "routes"]);
    expect(d.projects).toEqual(["desktop"]);
    expect(d.grep).toContain("renders (?:/payments)$");
    expect(d.shards).toBe(1);
  });

  it("a responsive class change adds the phone project", () => {
    const d = run([{ file: "components/shipments/shipment-screen.tsx", diff: ['+  <div className="max-md:hidden">'] }]);
    expect(names(d.specs)).toEqual(["routes", "shipments"]);
    expect(d.projects).toEqual(["desktop", "phone"]);
  });

  it("a bare /settings visit covers every settings page; a deep one only its own", () => {
    expect(names(run(["components/settings/billing-screen.tsx"]).specs)).toEqual(["routes", "settings"]);
    expect(names(run(["components/settings/users-screen.tsx"]).specs)).toEqual(["routes", "settings", "users"]);
  });

  it("components/ui, the shell, the API core and the Playwright config run everything", () => {
    for (const f of [".github/workflows/ci.yml", ".github/actions/setup/action.yml", "scripts/ci/select-e2e.mjs", "components/ui/button.tsx", "components/shell/sidebar.tsx", "lib/api/core/request.ts", "playwright.config.ts", "pnpm-lock.yaml"]) {
      expect(run([f]).mode, f).toBe("full");
    }
    expect(run(["components/ui/button.tsx"]).projects).toEqual(["desktop", "phone"]);
  });

  it("a unit test next to a primitive runs no e2e", () => {
    expect(run(["components/ui/__tests__/button.test.tsx"])).toMatchObject({ mode: "selective", e2e: false });
  });

  it("a module only the shell imports runs the sweeps, not every page", () => {
    const d = run(["lib/api/notifications/index.ts"]);
    expect(names(d.specs)).toEqual(["global", "i18n-es", "routes", "shell"]);
    expect(d.grep).toBe("");
  });

  it("i18n plumbing runs the sweeps and every unit test", () => {
    const d = run(["lib/i18n/config.ts"]);
    expect(d.vitest).toBe("full");
    expect(names(d.specs)).toEqual(["global", "i18n-es", "routes", "shell"]);
  });

  it("an English catalogue reaches the screens that use its namespace; other locales only their own spec", () => {
    expect(names(run(["messages/en/shipments.json"]).specs)).toEqual(["routes", "shipments"]);
    expect(names(run(["messages/es/shipments.json"]).specs)).toEqual(["i18n-es"]);
    expect(run(["messages/de/shipments.json"]).e2e).toBe(false);
  });

  it("a changed spec runs itself; a spec importing a changed module runs", () => {
    expect(names(run(["tests/e2e/money.spec.ts"]).specs)).toEqual(["money"]);
    expect(names(run(["lib/print/samples.ts"]).specs)).toEqual(["print"]);
  });

  it("samples or known issues run all of routes.spec", () => {
    const d = run(["tests/e2e/samples/shipments.json"]);
    expect(names(d.specs)).toEqual(["routes"]);
    expect(d.grep).toBe("");
  });

  it("unrecognised files run everything", () => {
    expect(run(["something/new.txt"]).mode).toBe("full");
  });

  it("scripts, contracts and other workflows run no e2e; vitest config runs every unit test", () => {
    expect(run(["scripts/check-wording.mjs", "contracts/openapi.json", ".github/workflows/agent-gate.yml"])).toMatchObject({ e2e: false, vitest: "changed" });
    expect(run(["vitest.config.mts"])).toMatchObject({ e2e: false, vitest: "full" });
  });

  it("a selection of most specs runs all of them, still desktop only", () => {
    const d = select({
      changed: [{ file: "lib/print/samples.ts", diff: [] }],
      sources: { ...SOURCES, "tests/e2e/a.spec.ts": `import "../../lib/print/samples"`, "tests/e2e/b.spec.ts": `import "../../lib/print/samples"`, "tests/e2e/c.spec.ts": `import "../../lib/print/samples"`, "tests/e2e/money.spec.ts": `import "../../lib/print/samples"`, "tests/e2e/users.spec.ts": `import "../../lib/print/samples"`, "tests/e2e/settings.spec.ts": `import "../../lib/print/samples"`, "tests/e2e/shipments.spec.ts": `import "../../lib/print/samples"`, "tests/e2e/global.spec.ts": `import "../../lib/print/samples"` },
    });
    expect(d).toMatchObject({ mode: "full", specs: [], projects: ["desktop"] });
  });
});
