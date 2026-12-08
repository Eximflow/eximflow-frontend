import { useId, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { tUi } from "@/components/ui/t";

/** Confidence below this reads warn and says "Check this" (plan §6.1). */
export const LOW_CONFIDENCE = 0.9;

/** The AI gradient mark (cyan → blue → coral). Marks AI-produced content only, never decoration. */
export function AiMark({ size = 16, className, title }: { size?: number; className?: string; title?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg data-ai-mark="" width={size} height={size} viewBox="0 0 16 16" className={cn("shrink-0", className)} role={title ? "img" : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      <defs>
        <linearGradient id={`ai-${id}`} x1="1" y1="15" x2="15" y2="1" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="var(--color-ai-cyan)" />
          <stop offset="0.55" stopColor="var(--color-ai-blue)" />
          <stop offset="1" stopColor="var(--color-ai-coral)" />
        </linearGradient>
      </defs>
      <rect width="16" height="16" rx="4.5" fill={`url(#ai-${id})`} />
      <path d="M8 3.2c.35 2.45 1.35 3.45 3.8 3.8-2.45.35-3.45 1.35-3.8 3.8C7.65 8.35 6.65 7.35 4.2 7 6.65 6.65 7.65 5.65 8 3.2Z" fill="white" transform="translate(0 1)" />
    </svg>
  );
}

/** Small "AI" label with the mark: "Suggested by AI", "Read by AI". */
export function AiLabel({ children, className, size = "sm" }: { children?: ReactNode; className?: string; size?: "xs" | "sm" }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 font-medium text-ink-3", size === "xs" ? "text-[11px]" : "text-[11.5px]", className)}>
      <AiMark size={size === "xs" ? 11 : 12} />
      {children ?? tUi("ai.label")}
    </span>
  );
}

/** "97% confident"; below the threshold it reads warn with "Check this". `value` is 0–1. */
export function Confidence({ value, className, threshold = LOW_CONFIDENCE, bar }: { value: number; className?: string; threshold?: number; bar?: boolean }) {
  const pct = Math.round(value * 100);
  const low = value < threshold;
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-[12px] tabular-nums", low ? "text-warn-ink" : "text-ink-4", className)}>
      {bar && (
        <span aria-hidden="true" className="relative h-1 w-8 overflow-hidden rounded-full bg-line">
          <span className={cn("absolute inset-y-0 start-0 rounded-full", low ? "bg-warn" : "bg-ok")} style={{ width: `${pct}%` }} />
        </span>
      )}
      <span>{tUi("ai.confident", { pct })}</span>
      {low && <span className="font-medium">· {tUi("ai.checkThis")}</span>}
    </span>
  );
}
