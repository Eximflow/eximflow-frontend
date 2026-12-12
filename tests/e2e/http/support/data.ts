/** Synthetic test data for the http e2e project. */

let last = 0;

/**
 * A unique synthetic name for this run: `<label> E2E <timestamp36>`, so a test never collides with seed data, an
 * earlier run or another test. Two calls in the same millisecond still differ.
 */
export function uniq(label: string, now: () => number = Date.now): string {
  const t = Math.max(now(), last + 1);
  last = t;
  return `${label} E2E ${t.toString(36)}`;
}
