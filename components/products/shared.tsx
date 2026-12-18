"use client";

/**
 * Helpers shared by the products, price-list, purchasing and stock screens (one owner: fe/products).
 * Issue codes from the pure logic and the API render through the owning namespace's `errors.<code>`.
 */
import { useEffect, useMemo, useState } from "react";
import { isApiError } from "@/lib/api/core/errors";
import { dayKey } from "@/lib/dates";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { usePermissions } from "@/lib/permissions";
import { cn } from "@/lib/cn";
import type { ReactNode } from "react";

export type Ns = "products" | "purchasing";

/** A translator that accepts computed keys (issue codes, enum values). Type-checked keys use `useT` directly. */
export type LooseT = ((key: string, params?: Record<string, unknown>) => string) & { has: (key: string) => boolean };

export function useLooseT(ns: Ns): LooseT {
  const t = useT(ns);
  return useMemo(() => {
    const raw = t as unknown as { (k: string, p?: Record<string, unknown>): string; has?: (k: string) => boolean };
    const has = (k: string) => (typeof raw.has === "function" ? raw.has(k) : true);
    return Object.assign((k: string, p?: Record<string, unknown>) => raw(k, p), { has }) as LooseT;
  }, [t]);
}

export interface IssueLike {
  code: string;
  field?: string | null;
  params?: Record<string, unknown> | null;
}

/** Text for an issue code: the namespace's `errors.<code>`, else the code humanised. */
export function useIssueText(ns: Ns): (issue: IssueLike) => string {
  const t = useLooseT(ns);
  return useMemo(() => (i: IssueLike) => {
    // The same two required-field prompts are already translated for job work.
    if (ns === "purchasing" && (i.code === "product_required" || i.code === "unit_required") && !t.has(`errors.${i.code}`)) {
      return t(`jobWork.errors.${i.code}`);
    }
    return t(`errors.${i.code}`, (i.params ?? {}) as Record<string, unknown>);
  }, [ns, t]);
}

/** `{ field: text }` from issues (first issue per field wins). */
export function issuesByField(issues: readonly IssueLike[], text: (i: IssueLike) => string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of issues) {
    const k = i.field ?? "_";
    if (!(k in out)) out[k] = text(i);
  }
  return out;
}

/**
 * Text for a failed request: the namespace's copy for the server's stable code when there is one, else the
 * shared error copy. Field errors (422) come back separately for the form.
 */
export function useApiErrorText(ns: Ns): (err: unknown) => string {
  const t = useLooseT(ns);
  const generic = useErrorText();
  return useMemo(
    () => (err: unknown) => {
      if (isApiError(err) && err.code && t.has(`errors.${err.code}`)) return t(`errors.${err.code}`, (err.problem.details ?? {}) as Record<string, unknown>);
      return generic(err);
    },
    [t, generic],
  );
}

/** 422 field errors from a failed request, keyed like the form's fields. */
export function apiFieldErrors(err: unknown): Record<string, string> {
  return isApiError(err) ? err.fieldErrors : {};
}

/** 422 field errors with messages that are issue codes (the mock adapters' and the API's stable codes) translated. */
export function useApiFieldErrors(ns: Ns): (err: unknown) => Record<string, string> {
  const t = useLooseT(ns);
  return useMemo(
    () => (err: unknown) => {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(apiFieldErrors(err))) out[k] = /^[a-z_0-9]+$/.test(v) && t.has(`errors.${v}`) ? t(`errors.${v}`) : v;
      return out;
    },
    [t],
  );
}

/** Today as a workspace calendar day (YYYY-MM-DD). */
export function useToday(): string {
  const [today, setToday] = useState(() => dayKey(Date.now()));
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      clearTimeout(timer);
      const now = Date.now();
      setToday(dayKey(now));
      // Align to minute boundaries so a form opened at :59 changes day at :00.
      timer = setTimeout(refresh, 60_000 - (now % 60_000));
    };
    refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return today;
}

/** The signed-in person's permissions as a set, plus whether /me has loaded. */
export function usePermSet(): { perms: ReadonlySet<string>; ready: boolean } {
  const { permissions, ready } = usePermissions();
  return useMemo(() => ({ perms: new Set<string>(permissions), ready }), [permissions, ready]);
}

/** A titled panel section (hairline card) used across record tabs. */
export function Section({ title, actions, children, className, description, id }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; description?: ReactNode; id?: string }) {
  return (
    <section aria-labelledby={id} className={cn("min-w-0 rounded-card border border-hairline bg-panel", className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line-soft px-4 py-3 md:px-5">
          <div className="flex min-w-0 flex-col gap-0.5">
            {title && (
              <h2 id={id} className="m-0 text-[14px] font-semibold tracking-[-0.005em] text-ink">
                {title}
              </h2>
            )}
            {description && <p className="m-0 text-[12.5px] text-ink-4">{description}</p>}
          </div>
          {actions && <div className="flex max-w-full shrink-0 flex-wrap items-center gap-1.5">{actions}</div>}
        </header>
      )}
      <div className="min-w-0">{children}</div>
    </section>
  );
}

/** Label / value pair for compact fact grids inside sections. */
export function Fact({ label, children, mono }: { label: ReactNode; children: ReactNode; mono?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-[12px] text-ink-4">{label}</dt>
      <dd className={cn("m-0 min-w-0 truncate text-[13.5px] text-ink", mono && "mono tabular")}>{children}</dd>
    </div>
  );
}

/** Small "Derived" tag next to a computed figure. */
export function DerivedTag({ children }: { children: ReactNode }) {
  return <span className="ms-1.5 rounded-chip bg-subtle px-1.5 py-px text-[11px] font-medium text-ink-4">{children}</span>;
}
