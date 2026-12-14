/** Conditional items stay visible on the checklist but cannot complete a mandatory slot. */
export function requiredProgress(items: readonly { level: string; status: string }[]) {
  const mandatory = items.filter((item) => item.level === "mandatory");
  const done = mandatory.filter(({ status }) => status === "approved" || status === "waived").length;
  const total = mandatory.length;
  return { done, total, pct: total ? Math.floor((done * 100) / total) : 0 };
}
