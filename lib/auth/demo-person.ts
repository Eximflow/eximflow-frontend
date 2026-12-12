/**
 * "Who is me" for mock adapters and fixtures (non-React code). Mock mode answers as the demo session's person
 * (`currentDemo()`); before anyone signs in (unit tests, first render) it is the demo owner.
 * Real code paths never use this: they read the signed-in person from `useCurrentPerson()` (`GET /me`).
 */
import { DEMO_IDENTITIES, DEMO_WORKSPACES, currentDemo, type DemoIdentity } from "./demo";

export interface DemoPerson {
  id: string;
  name: string;
  initials: string;
  email: string;
  role: DemoIdentity["role"];
  timeZone: string;
}

/** Initials from a full name: first letter of the first and last words ("Ana Souza" → "AS"). */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "";
  const first = words[0]!;
  const last = words.length > 1 ? words[words.length - 1]! : "";
  return `${[...first][0] ?? ""}${[...last][0] ?? ""}`.toUpperCase();
}

/** The demo session's person (the demo owner when nobody is signed in). */
export function demoPerson(): DemoPerson {
  const cur = currentDemo();
  const identity = cur?.identity ?? DEMO_IDENTITIES.demo_owner;
  const ws = DEMO_WORKSPACES.find((w) => w.org === cur?.org) ?? DEMO_WORKSPACES[0];
  return { id: identity.userId, name: identity.name, initials: initialsOf(identity.name), email: identity.email, role: identity.role, timeZone: ws.timezone };
}
