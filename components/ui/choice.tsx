"use client";

import { useId, type ReactNode } from "react";
import { Checkbox as RC, RadioGroup as RR, Slider as RS, Switch as RW } from "radix-ui";
import { cn } from "@/lib/cn";
import { useUiT } from "./i18n";

/** Checkbox and radio box; each adds `hit` for its 44 px touch area. */
const box = "peer relative flex shrink-0 items-center justify-center border bg-panel outline-none transition-[background-color,border-color,box-shadow] duration-150 focus-visible:ring-3 focus-visible:ring-action/25 focus-visible:border-action disabled:cursor-not-allowed disabled:opacity-50";

function ChoiceLabel({ htmlFor, label, description, disabled }: { htmlFor: string; label?: ReactNode; description?: ReactNode; disabled?: boolean }) {
  if (!label) return null;
  return (
    <label htmlFor={htmlFor} className={cn("flex min-w-0 flex-col gap-0.5 text-[13.5px] leading-5 text-ink-2", disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer")}>
      <span>{label}</span>
      {description && <span className="text-[12.5px] leading-[18px] text-ink-4">{description}</span>}
    </label>
  );
}

export interface CheckboxProps {
  checked: boolean | "indeterminate";
  onChange: (checked: boolean) => void;
  label?: ReactNode;
  /** Accessible name when there is no visible label (table row selection). */
  ariaLabel?: string;
  /** Id of an element that describes this checkbox (a note beside the row). */
  describedBy?: string;
  description?: ReactNode;
  disabled?: boolean;
  id?: string;
  className?: string;
  invalid?: boolean;
}

/** Checkbox with label and optional description; supports indeterminate (select-all). */
export function Checkbox({ checked, onChange, label, ariaLabel, describedBy, description, disabled, id, className, invalid }: CheckboxProps) {
  const auto = useId();
  const cid = id ?? auto;
  return (
    <span className={cn("inline-flex items-start gap-2.5 touch:min-h-11 max-md:items-center", className)}>
      <span className="flex h-5 items-center">
        <RC.Root
          id={cid}
          checked={checked}
          onCheckedChange={(v) => onChange(v === true)}
          disabled={disabled}
          aria-label={label ? undefined : ariaLabel}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          className={cn(box, "hit size-4 rounded-[5px] border-ink-6 hover:border-ink-5 data-[state=checked]:border-action data-[state=checked]:bg-action data-[state=indeterminate]:border-action data-[state=indeterminate]:bg-action", invalid && "border-block")}
        >
          <RC.Indicator className="text-on-action">
            {checked === "indeterminate" ? (
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" aria-hidden="true">
                <path d="M5 12h14" />
              </svg>
            ) : (
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M20 6 9 17l-5-5" />
              </svg>
            )}
          </RC.Indicator>
        </RC.Root>
      </span>
      <ChoiceLabel htmlFor={cid} label={label} description={description} disabled={disabled} />
    </span>
  );
}

export interface RadioOption<V extends string> {
  value: V;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
}

/** Radio group: arrows move and select (roving focus), RTL-aware. `variant="cards"` for big choices. */
export function RadioGroup<V extends string>({
  value,
  onChange,
  options,
  label,
  orientation = "vertical",
  variant = "plain",
  disabled,
  className,
}: {
  value: V | null;
  onChange: (v: V) => void;
  options: RadioOption<V>[];
  label: string;
  orientation?: "vertical" | "horizontal";
  variant?: "plain" | "cards";
  disabled?: boolean;
  className?: string;
}) {
  const base = useId();
  return (
    <RR.Root
      value={value ?? ""}
      onValueChange={(v) => onChange(v as V)}
      aria-label={label}
      orientation={orientation}
      disabled={disabled}
      className={cn("flex gap-2", orientation === "vertical" ? "flex-col" : "flex-row flex-wrap gap-x-5", variant === "cards" && "grid gap-2 sm:grid-cols-2", className)}
    >
      {options.map((o) => {
        const rid = `${base}-${o.value}`;
        const on = o.value === value;
        const radio = (
          <RR.Item id={rid} value={o.value} disabled={o.disabled} className={cn(box, "hit size-4 rounded-full border-ink-6 hover:border-ink-5 data-[state=checked]:border-action")}>
            <RR.Indicator className="size-2 rounded-full bg-action" />
          </RR.Item>
        );
        if (variant === "cards")
          return (
            <label key={o.value} htmlFor={rid} className={cn("flex cursor-pointer items-start gap-3 rounded-card border bg-panel p-3.5 transition-colors", on ? "border-action ring-3 ring-action/10" : "border-line hover:border-ink-6", o.disabled && "cursor-not-allowed opacity-50")}>
              <span className="flex h-5 items-center">{radio}</span>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-[13.5px] font-medium text-ink">{o.label}</span>
                {o.description && <span className="text-[12.5px] text-ink-4">{o.description}</span>}
              </span>
            </label>
          );
        return (
          <span key={o.value} className="inline-flex items-start gap-2.5 touch:min-h-11 max-md:items-center">
            <span className="flex h-5 items-center">{radio}</span>
            <ChoiceLabel htmlFor={rid} label={o.label} description={o.description} disabled={o.disabled || disabled} />
          </span>
        );
      })}
    </RR.Root>
  );
}

/** On/off setting that applies immediately (use a Checkbox inside forms that save later). */
export function Switch({ checked, onChange, label, ariaLabel, description, disabled, id, className, size = "md" }: Omit<CheckboxProps, "checked" | "invalid"> & { checked: boolean; size?: "sm" | "md" }) {
  const auto = useId();
  const sid = id ?? auto;
  return (
    <span className={cn("inline-flex items-start gap-2.5 touch:min-h-11 max-md:items-center", className)}>
      <span className="flex h-5 items-center touch:h-6">
        <RW.Root
          id={sid}
          checked={checked}
          onCheckedChange={onChange}
          disabled={disabled}
          aria-label={label ? undefined : ariaLabel}
          className={cn(
            "hit inline-flex shrink-0 items-center rounded-full bg-ink-6 outline-none transition-colors duration-200 focus-visible:ring-3 focus-visible:ring-action/30 disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-action",
            // Touch layouts get a 44 × 24 track (target size, WCAG 2.5.8) whatever the desktop size.
            size === "sm" ? "h-4 w-7 touch:h-6 touch:w-11" : "h-5 w-9 touch:h-6 touch:w-11",
          )}
        >
          <RW.Thumb
            className={cn(
              "block rounded-full bg-paper shadow-[0_1px_2px_rgb(0_0_0/0.25)] transition-transform duration-200 [transition-timing-function:var(--ease-out-expo)]",
              size === "sm" ? "size-3 translate-x-0.5 data-[state=checked]:translate-x-3.5 rtl:-translate-x-0.5 rtl:data-[state=checked]:-translate-x-3.5" : "size-4 translate-x-0.5 data-[state=checked]:translate-x-[18px] rtl:-translate-x-0.5 rtl:data-[state=checked]:-translate-x-[18px]",
              "touch:size-5 touch:data-[state=checked]:translate-x-[22px] touch:rtl:data-[state=checked]:-translate-x-[22px]",
            )}
          />
        </RW.Root>
      </span>
      <ChoiceLabel htmlFor={sid} label={label} description={description} disabled={disabled} />
    </span>
  );
}

/** Slider (rare): one value or a [min, max] range. Arrow keys step, PageUp/Down ×10. */
export function Slider({
  value,
  onChange,
  min = 0,
  max = 100,
  step = 1,
  label,
  format = (v) => String(v),
  disabled,
  className,
}: {
  value: number[];
  onChange: (v: number[]) => void;
  min?: number;
  max?: number;
  step?: number;
  label: string;
  format?: (v: number) => string;
  disabled?: boolean;
  className?: string;
}) {
  const t = useUiT();
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <div className="flex items-baseline justify-between text-[13px]">
        <span className="font-medium text-ink-2">{label}</span>
        <span className="tabular-nums text-ink-3">{value.map(format).join(" – ")}</span>
      </div>
      <RS.Root value={value} onValueChange={onChange} min={min} max={max} step={step} disabled={disabled} className="relative flex h-5 w-full touch-none select-none items-center data-disabled:opacity-50 touch:h-11">
        <RS.Track className="relative h-1 grow overflow-hidden rounded-full bg-line">
          <RS.Range className="absolute h-full rounded-full bg-action" />
        </RS.Track>
        {value.map((v, i) => (
          <RS.Thumb key={i} aria-label={value.length > 1 ? t(i === 0 ? "slider.min" : "slider.max", { label }) : label} aria-valuetext={format(v)} className="block size-4 rounded-full border-2 border-action bg-panel shadow-raise outline-none transition-shadow hover:ring-4 hover:ring-action/15 focus-visible:ring-4 focus-visible:ring-action/30" />
        ))}
      </RS.Root>
    </div>
  );
}
