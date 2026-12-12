import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { isProductionDeploy } from "@/lib/deploy";

/**
 * Internal routes (component catalogue, pattern demos). Not routed in production unless the build opts in with
 * NEXT_PUBLIC_SHOW_CATALOGUE=1 (NEXT_PUBLIC_DEV_CATALOGUE=1 is accepted too). Never in a production deploy (#6).
 */
export default function DevLayout({ children }: { children: ReactNode }) {
  if (isProductionDeploy) notFound();
  const enabled = process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_SHOW_CATALOGUE === "1" || process.env.NEXT_PUBLIC_DEV_CATALOGUE === "1";
  if (!enabled) notFound();
  return children;
}
