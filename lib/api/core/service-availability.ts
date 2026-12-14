import { OPERATIONS } from "../operations.gen";
import { getApiMode } from "./config";

// The portal and external-system mock adapters implement some proposed routes.
// Never report an empty queue or no grants when the deployed contract lacks the list operation.
const listPaths = new Set<string>(Object.values(OPERATIONS).filter(([method]) => method === "GET").map(([, path]) => path));

export function supportsServiceList(path: string): boolean {
  return getApiMode() === "mock" || listPaths.has(path);
}
