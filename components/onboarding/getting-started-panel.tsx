"use client";

// ONB-08 Getting-started checklist: a panel Home places; links to each first step; dismissible.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CHECKLIST, showChecklist } from "@/lib/api/onboarding";
import { useOnboarding, useSetChecklistDismissed } from "@/lib/api/onboarding/hooks";
import { Button, IconButton } from "@/components/ui";
import { IconCheck, IconClose, IconChevronRight } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import { useRun } from "@/components/settings/use-run";
import { useOnbT } from "./use-onb-t";

export function GettingStartedPanel({ className, force }: { className?: string; force?: boolean }) {
  const { t, tx } = useOnbT();
  const q = useOnboarding();
  const setDismissed = useSetChecklistDismissed();
  const run = useRun();
  const router = useRouter();
  const s = q.data;
  // Reserve the panel's slot while the checklist loads, so the tiles below it do not move when it arrives (#425).
  if (q.isPending) return <div aria-hidden="true" className="min-h-tile-panel rounded-card border border-hairline bg-panel shadow-raise" />;
  if (!s || (!force && !showChecklist(s))) return null;
  const { done, total } = s.checklist;
  return (
    <section data-screen="ONB-08" aria-labelledby="gs-h" className={cn("min-h-tile-panel rounded-card border border-hairline bg-panel shadow-raise", className)}>
      <div className="flex items-start justify-between gap-3 px-4 pt-4">
        <div>
          <h2 id="gs-h" className="m-0 text-[14.5px] font-semibold text-ink">
            {t("checklist.title")}
          </h2>
          <p className="m-0 mt-0.5 text-[12.5px] text-ink-4">{t("checklist.progress", { done, total })}</p>
        </div>
        <IconButton label={t("checklist.dismiss")} icon={<IconClose size={13} />} variant="ghost" size="sm" onClick={() => run(() => setDismissed.mutateAsync(true))} />
      </div>
      <div className="mx-4 mt-3 h-1 overflow-hidden rounded-full bg-line" aria-hidden="true">
        <div className="h-full rounded-full bg-ok transition-[width] duration-300" style={{ width: `${Math.round((done / Math.max(total, 1)) * 100)}%` }} />
      </div>
      <ul className="m-0 list-none p-2">
        {s.checklist.items.map((item) => {
          const ok = item.done;
          const c = { key: item.key, href: CHECKLIST.find((x) => x.key === item.key)?.href ?? "/" };
          return (
            <li key={c.key}>
              <Link href={c.href} className="group flex items-center gap-3 rounded-control px-2 py-2 text-[13px] hover:bg-subtle max-md:min-h-11 pointer-coarse:min-h-11">
                <span className={cn("flex size-5 shrink-0 items-center justify-center rounded-full border", ok ? "border-ok bg-ok text-on-status" : "border-line")}>{ok && <IconCheck size={11} />}</span>
                <span className={cn("min-w-0 flex-1", ok ? "text-ink-4 line-through" : "text-ink-2")}>{tx(`checklist.${c.key}`)}</span>
                {!ok && <IconChevronRight size={13} className="text-ink-5 transition-transform group-hover:translate-x-0.5 rtl:-scale-x-100" />}
              </Link>
            </li>
          );
        })}
      </ul>
      {!s.finished && (
        <div className="border-t border-line-soft px-4 py-3">
          <Button size="sm" variant="secondary" onClick={() => router.push("/onboarding")}>
            {t("checklist.resume")}
          </Button>
        </div>
      )}
    </section>
  );
}
