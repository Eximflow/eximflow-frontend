/** Security (SET-15): data-region labels and session helpers. */
import type { SessionInfo } from "./api";

export const REGION_LABELS: Record<string, string> = { "in-west-1": "India (Mumbai)", "ap-south-1": "India (Mumbai)", "eu-central-1": "European Union (Frankfurt)", "me-central-1": "UAE (Dubai)", "us-east-1": "United States (Virginia)", "sa-east-1": "Brazil (São Paulo)" };

export function regionLabel(cell: string): string {
  return REGION_LABELS[cell] ?? cell;
}

export function otherSessions(s: readonly SessionInfo[]): SessionInfo[] {
  return s.filter((x) => !x.current);
}
