/**
 * Where this build is going (#6). `NEXT_PUBLIC_DEPLOY_TARGET=production` is a customer-facing build: real API
 * only, Clerk sign-in only, no dev catalogue. Anything else (unset, `demo`) keeps the demo behaviour that local
 * development, CI and the Playwright suite rely on (mock data, demo sign-in, optional catalogue).
 *
 * Pure and dependency-free: imported by next.config.ts (Node), proxy.ts (edge) and client code. Read
 * `process.env.NEXT_PUBLIC_*` literally so Next inlines the value at build time.
 */
export type DeployTarget = "production" | "demo";

/** `"production"` only for the exact value; everything else is a demo build (next.config refuses typos). */
export function resolveDeployTarget(value: string | undefined): DeployTarget {
  return value === "production" ? "production" : "demo";
}

export const deployTarget: DeployTarget = resolveDeployTarget(process.env.NEXT_PUBLIC_DEPLOY_TARGET);

export const isProductionDeploy: boolean = deployTarget === "production";

/** The env a build reads. A plain record so tests and next.config.ts can pass `process.env` or a literal. */
export type BuildEnv = Record<string, string | undefined>;

const KNOWN_TARGETS = ["production", "demo"];

/**
 * Every rule a production build breaks (empty list = OK). Not production → no rules, except that an unknown
 * target value is refused so a typo (`prod`) can never silently produce a demo build.
 */
export function productionBuildProblems(env: BuildEnv): string[] {
  const target = env.NEXT_PUBLIC_DEPLOY_TARGET;
  if (target !== undefined && target !== "" && !KNOWN_TARGETS.includes(target)) {
    return [`NEXT_PUBLIC_DEPLOY_TARGET must be "production" or "demo" (got "${target}")`];
  }
  if (target !== "production") return [];

  const problems: string[] = [];
  const mode = env.NEXT_PUBLIC_API_MODE;
  if (mode !== "http") problems.push(`NEXT_PUBLIC_API_MODE must be "http" (got ${mode ? `"${mode}"` : "nothing"})`);
  if (!env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.startsWith("pk_live_")) {
    problems.push("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY must be a live key (pk_live_…)");
  }
  if (!env.NEXT_PUBLIC_API_URL) problems.push("NEXT_PUBLIC_API_URL must be set to the backend's /api/v1 URL");
  if (env.NEXT_PUBLIC_SHOW_CATALOGUE === "1") problems.push("NEXT_PUBLIC_SHOW_CATALOGUE must not be 1 (the dev catalogue never ships)");
  if (env.NEXT_PUBLIC_DEV_CATALOGUE === "1") problems.push("NEXT_PUBLIC_DEV_CATALOGUE must not be 1 (the dev catalogue never ships)");
  return problems;
}

/** Throws `Production build refused: …` listing every failed rule (next.config.ts calls it at config load). */
export function assertProductionBuildConfig(env: BuildEnv): void {
  const problems = productionBuildProblems(env);
  if (problems.length) throw new Error(`Production build refused:\n${problems.map((p) => ` - ${p}`).join("\n")}`);
}
