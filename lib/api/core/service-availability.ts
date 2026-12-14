import { OPERATIONS } from "../operations.gen";
import { getApiMode } from "./config";

// The portal and external-system mock adapters implement some proposed routes.
// Only enable reads declared in the HTTP contract, including record details.
const readPaths = new Set<string>(Object.values(OPERATIONS).filter(([method]) => method === "GET").map(([, path]) => path));

export function supportsServiceRead(path: string): boolean {
  return getApiMode() === "mock" || readPaths.has(path);
}
