"use client";

// ONB-01…07 Set up the workspace: a focus-layout wizard; the step is in the URL and each step is done when its data exists.
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { canFinish, currentStep, MISSING_CODES, pageOfStep, pageStatus, pageSteps, progressPct, STEPS, type BackendStep, type Onboarding, type StepKey } from "@/lib/api/onboarding";
import { useCompleteSteps, useOnboarding, useSetChecklistDismissed, useSkipStep } from "@/lib/api/onboarding/hooks";
import { resetMockOnboardingToNew } from "@/lib/api/onboarding/mock";
import { useWorkspace } from "@/lib/api/workspace/hooks";
import { getApiMode } from "@/lib/api/core/config";
import { usePreloadNamespaces, useT } from "@/lib/i18n";
import { FocusBar } from "@/components/shell/focus-shell";
import { ErrorPanel, FormSkeleton } from "@/components/patterns";
import { Button, Callout } from "@/components/ui";
import { IconCheck, IconMinus, IconArrowRight } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import { usePermissions } from "@/lib/permissions";
import { useRun, type Tx, StatusLabel } from "@/components/settings/kit";
import { BankStep, CompanyStep, ConnectStep, ImportStep, LanesStep, TeamStep } from "./steps";

type Step = StepKey | "ready";
const ORDER: Step[] = [...STEPS.map((s) => s.key), "ready"];

export function useOnbT() {
  const t = useT("onboarding");
  return { t, tx: t as unknown as Tx };
}

const STEP_NAMESPACES = ["onboarding", "settings"] as const;

/**
 * useOnbT for the wizard and its steps: their validation (lib/api/onboarding/logic.ts → tSetup) reads the `settings`
 * catalogue, so they load it with `onboarding`, in parallel (#133). The home checklist uses plain useOnbT.
 */
export function useOnbStepT() {
  usePreloadNamespaces(STEP_NAMESPACES);
  const out = useOnbT();
  useT("settings");
  return out;
}

export function OnboardingScreen() {
  const { t, tx } = useOnbStepT();
  const params = useSearchParams();
  const router = useRouter();
  const client = useQueryClient();
  const ws = useWorkspace();
  const fresh = params.get("fresh") === "1";
  const [resetDone, setResetDone] = useState(false);
  if (fresh && !resetDone && getApiMode() === "mock") {
    // Demo: walk the wizard as a new workspace (progress only; data stays).
    resetMockOnboardingToNew();
    setResetDone(true);
  }
  const q = useOnboarding();
  const s = q.data;
  const stepParam = params.get("step") as Step | null;
  const step: Step = stepParam && ORDER.includes(stepParam) ? stepParam : s ? currentStep(s) : "company";
  const go = (next: Step) => {
    const sp = new URLSearchParams(params.toString());
    sp.set("step", next);
    sp.delete("fresh");
    router.push(`/onboarding?${sp}`, { scroll: false });
  };
  useEffect(() => {
    // Back from a provider's consent page or the import wizard: refresh what the steps derive from.
    const onFocus = () => client.invalidateQueries({ queryKey: ["onboarding"] });
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [client]);

  const idx = ORDER.indexOf(step);
  const def = STEPS.find((x) => x.key === step);
  const steps = s && def ? pageSteps(s, def.key) : [];
  const primary = steps[0];
  const hints = steps.flatMap((x) => x.missing ?? []);
  return (
    <div data-screen={def?.id ?? "ONB-07"} className="flex min-h-dvh flex-col bg-canvas">
      <FocusBar title={t("title", { name: ws.data?.name ?? "" })} subtitle={t("subtitle")} doneHref="/" doneLabel={t("finishLater")} />
      {q.error ? (
        <div className="p-6">
          <ErrorPanel error={q.error} onRetry={() => q.refetch()} />
        </div>
      ) : !s ? (
        <div className="mx-auto w-full max-w-[880px] p-6">
          <FormSkeleton fields={8} />
        </div>
      ) : (
        <div className="mx-auto grid w-full max-w-[1240px] flex-1 gap-8 px-4 pb-32 pt-6 md:px-8 shell:grid-cols-[232px_minmax(0,1fr)] shell:pt-10">
          <StepRail data={s} step={step} onGo={go} />
          <main className="min-w-0">
            <div className="mb-5 shell:hidden">
              <div className="mb-1.5 flex items-baseline justify-between text-[12.5px] text-ink-3">
                <span>{t("stepOf", { n: Math.min(idx + 1, STEPS.length), total: STEPS.length })}</span>
                <span>{t("percent", { pct: progressPct(s) })}</span>
              </div>
              <div className="h-1 overflow-hidden rounded-full bg-line">
                <div className="h-full rounded-full bg-action transition-[width] duration-300" style={{ width: `${progressPct(s)}%` }} />
              </div>
            </div>
            <header className="mb-6">
              <div className="eyebrow text-ink-3">{def ? (primary?.required ? t("required") : t("optional")) : t("lastStep")}</div>
              <h2 className="m-0 mt-1 text-[22px] font-semibold tracking-[-0.01em] text-ink md:text-[26px]">{tx(`steps.${step}.title`)}</h2>
              <p className="m-0 mt-1.5 max-w-[64ch] text-[14px] leading-[22px] text-ink-3">{tx(`steps.${step}.body`)}</p>
            </header>
            {hints.length > 0 && (
              <Callout tone="info" className="mb-5">
                <ul className="m-0 list-disc ps-4">
                  {hints.map((h) => (
                    <li key={h.code}>{MISSING_CODES.includes(h.code) ? tx(`missing.${h.code}`) : h.message}</li>
                  ))}
                </ul>
              </Callout>
            )}
            <div key={step} className="animate-up">
              {step === "company" && <CompanyStep />}
              {step === "bank" && <BankStep />}
              {step === "team" && <TeamStep />}
              {step === "import" && <ImportStep />}
              {step === "connect" && <ConnectStep />}
              {step === "lanes" && <LanesStep />}
              {step === "ready" && <Ready data={s} onGo={go} />}
            </div>
          </main>
          <Footer data={s} step={step} onGo={go} />
        </div>
      )}
    </div>
  );
}

function StepRail({ data, step, onGo }: { data: Onboarding; step: Step; onGo: (s: Step) => void }) {
  const { t, tx } = useOnbT();
  return (
    <nav aria-label={t("stepsLabel")} className="sticky top-20 hidden self-start shell:block">
      <ol className="m-0 flex list-none flex-col gap-0.5 p-0">
        {ORDER.map((k, i) => {
          const status = k === "ready" ? (data.finished ? "done" : "todo") : pageStatus(data, k);
          const active = k === step;
          return (
            <li key={k}>
              <button
                type="button"
                onClick={() => onGo(k)}
                aria-current={active ? "step" : undefined}
                className={cn("flex w-full items-center gap-3 rounded-control px-2.5 py-2 text-start text-[13.5px] transition-colors hover:bg-subtle pointer-coarse:min-h-11", active ? "bg-panel font-medium text-ink shadow-raise" : "text-ink-3")}
              >
                <span
                  className={cn(
                    "flex size-6 shrink-0 items-center justify-center rounded-full border text-[11.5px] font-semibold",
                    status === "done" ? "border-ok bg-ok text-on-status" : status === "skipped" ? "border-line bg-subtle text-ink-3" : active ? "border-action text-action" : "border-line text-ink-3",
                  )}
                  aria-hidden="true"
                >
                  {status === "done" ? <IconCheck size={12} /> : status === "skipped" ? <IconMinus size={12} /> : i + 1}
                </span>
                <span className="min-w-0 flex-1 truncate">{tx(`steps.${k}.short`)}</span>
                <span className="sr-only">{tx(`status.${status}`)}</span>
              </button>
            </li>
          );
        })}
      </ol>
      <p className="m-0 mt-4 px-2.5 text-[12px] leading-[18px] text-ink-3">{t("help")}</p>
    </nav>
  );
}

function Footer({ data, step, onGo }: { data: Onboarding; step: Step; onGo: (s: Step) => void }) {
  const { t, tx } = useOnbT();
  const complete = useCompleteSteps();
  const skip = useSkipStep();
  const run = useRun();
  const { permissions } = usePermissions();
  const canManage = permissions.includes("settings:manage");
  const idx = ORDER.indexOf(step);
  const def = STEPS.find((x) => x.key === step);
  const next = ORDER[idx + 1];
  if (step === "ready" || !def) return null;
  const steps = pageSteps(data, def.key);
  const primary = steps[0];
  const status = pageStatus(data, def.key);
  const blocked = !!primary?.required && primary.state !== "done";
  const ready = steps.filter((x) => x.data_ready && x.mark !== "completed").map((x) => x.key);
  const onContinue = async () => {
    if (canManage && ready.length) {
      const ok = await run(async () => (await complete.mutateAsync(ready), true));
      if (!ok) return;
    }
    onGo(next);
  };
  const onSkip = async () => {
    if (!primary) return;
    if ((await run(async () => (await skip.mutateAsync(primary.key), true))) ) onGo(next);
  };
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-panel/90 backdrop-blur-xl backdrop-saturate-150 pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto flex max-w-[1240px] items-center gap-2 px-4 py-3 md:px-8">
        {idx > 0 && (
          <Button variant="ghost" onClick={() => onGo(ORDER[idx - 1])}>
            {t("back")}
          </Button>
        )}
        <span className="flex-1" />
        {status === "done" && <StatusLabel tone="ok" className="max-sm:hidden">{t("stepDone")}</StatusLabel>}
        {primary && !primary.required && primary.state === "pending" && canManage && (
          <Button variant="secondary" loading={skip.isPending} onClick={onSkip}>
            {t("skip")}
          </Button>
        )}
        <Button variant="primary" iconEnd={<IconArrowRight size={13} className="rtl:-scale-x-100" />} loading={complete.isPending} disabled={blocked} onClick={onContinue} title={blocked ? tx(`steps.${step}.needed`) : undefined}>
          {t("continue")}
        </Button>
      </div>
    </div>
  );
}

function Ready({ data, onGo }: { data: Onboarding; onGo: (s: Step) => void }) {
  const { t, tx } = useOnbT();
  const setDismissed = useSetChecklistDismissed();
  const run = useRun();
  const router = useRouter();
  const rowName = (key: BackendStep) => (key === "registrations" ? tx("steps.registrations.short") : tx(`steps.${pageOfStep(key)}.short`));
  return (
    <div className="flex flex-col gap-6">
      <ul className="m-0 flex list-none flex-col divide-y divide-hairline overflow-hidden rounded-card border border-hairline bg-panel p-0 shadow-raise">
        {data.steps.map((s) => {
          const st = s.state === "pending" ? "todo" : s.state;
          return (
            <li key={s.key} className="flex items-center gap-3 px-4 py-3">
              <StatusLabel tone={st === "done" ? "ok" : st === "skipped" ? "neutral" : "warn"} className="w-[110px] shrink-0">
                {tx(`status.${st}`)}
              </StatusLabel>
              <span className="min-w-0 flex-1 text-[13.5px] text-ink">{rowName(s.key)}</span>
              {st !== "done" && (
                <Button size="sm" variant="link" onClick={() => onGo(pageOfStep(s.key))}>
                  {t("finishStep")}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      <div>
        <div className="eyebrow mb-2 text-ink-3">{t("checklistTitle")}</div>
        <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2">
          {data.checklist.items.map((c) => (
            <li key={c.key} className="flex items-center gap-2 rounded-control border border-hairline bg-panel px-3 py-2.5 text-[13px] text-ink-2">
              <span className={cn("flex size-5 items-center justify-center rounded-full border", c.done ? "border-ok bg-ok text-on-status" : "border-line")}>{c.done && <IconCheck size={11} />}</span>
              {tx(`checklist.${c.key}`)}
            </li>
          ))}
        </ul>
        {data.checklist.dismissed && (
          <Button size="sm" variant="link" className="mt-2" loading={setDismissed.isPending} onClick={() => run(() => setDismissed.mutateAsync(false), { success: t("checklist.restored") })}>
            {t("checklist.showAgain")}
          </Button>
        )}
      </div>
      {!canFinish(data) && <Callout tone="warn">{t("requiredCompany")}</Callout>}
      <div>
        <Button variant="primary" size="lg" disabled={!canFinish(data)} onClick={() => router.push("/")} iconEnd={<IconArrowRight size={14} className="rtl:-scale-x-100" />}>
          {t("open")}
        </Button>
      </div>
    </div>
  );
}

/** Card wrapper used by the steps. */
export function StepCard({ title, meta, children, aside }: { title?: ReactNode; meta?: ReactNode; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="rounded-card border border-hairline bg-panel shadow-raise">
      {(title || aside) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-soft px-4 py-3">
          <div>
            {title && <h3 className="m-0 text-[14px] font-semibold text-ink">{title}</h3>}
            {meta && <p className="m-0 mt-0.5 text-[12.5px] text-ink-3">{meta}</p>}
          </div>
          {aside}
        </div>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function OnboardingFallback() {
  return (
    <div className="mx-auto w-full max-w-[880px] p-6">
      <FormSkeleton fields={8} />
    </div>
  );
}
