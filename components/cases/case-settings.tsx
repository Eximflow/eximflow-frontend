"use client";

// Case settings (response targets per priority, in hours) for Settings → Lists → Cases. `settings:manage` edits;
// everyone else reads.
import { useMemo, useState } from "react";
import { ErrorPanel, FormSkeleton, NoAccess } from "@/components/patterns";
import { Panel, PanelHead, ReadOnlyNote } from "@/components/settings/kit";
import { Button, NumberInput, useToast } from "@/components/ui";
import { useErrorText } from "@/lib/i18n/errors";
import { usePermission, usePermissions } from "@/lib/permissions";
import { CASE_PRIORITIES, DEFAULT_RESPONSE_HOURS, hoursProblem, MAX_RESPONSE_HOURS, type CasePriority, type CaseSettings } from "@/lib/api/cases";
import { useCaseSettings, useUpdateCaseSettings } from "@/lib/api/cases/hooks";
import { useCasesT } from "./shared";

export function CaseResponseTargets() {
  const { ready } = usePermissions();
  const canRead = usePermission("trade:read");
  const settings = useCaseSettings();
  if (ready && !canRead) return <NoAccess permission="trade:read" compact />;
  if (settings.isPending) return <FormSkeleton />;
  if (settings.isError) return <ErrorPanel error={settings.error} onRetry={() => void settings.refetch()} />;
  return <TargetsForm key={settings.data.version} settings={settings.data} />;
}

function TargetsForm({ settings }: { settings: CaseSettings }) {
  const { c } = useCasesT();
  const toast = useToast();
  const errorText = useErrorText();
  const canManage = usePermission("settings:manage");
  const update = useUpdateCaseSettings();
  const initial = useMemo(() => Object.fromEntries(CASE_PRIORITIES.map((p) => [p, String(settings.response_hours[p] ?? DEFAULT_RESPONSE_HOURS[p])])) as Record<CasePriority, string>, [settings]);
  const [values, setValues] = useState(initial);
  const [tried, setTried] = useState(false);
  const problems = Object.fromEntries(CASE_PRIORITIES.map((p) => [p, hoursProblem(values[p])])) as Record<CasePriority, ReturnType<typeof hoursProblem>>;
  const invalid = CASE_PRIORITIES.some((p) => problems[p]);

  const save = async () => {
    setTried(true);
    if (invalid) return;
    try {
      // The form remounts when the new version arrives, so the toasts are sent from here, not from mutate callbacks.
      await update.mutateAsync({ version: settings.version, body: { response_hours: Object.fromEntries(CASE_PRIORITIES.map((p) => [p, Number(values[p])])) as Record<CasePriority, number> } });
      toast(c("settings.saved"), { tone: "ok" });
    } catch (err) {
      toast(errorText(err), { tone: "block" });
    }
  };

  return (
    <>
      {!canManage && <ReadOnlyNote>{c("settings.readOnly")}</ReadOnlyNote>}
      <Panel as="section">
        <PanelHead title={c("settings.title")} meta={c("settings.description")} />
        <form
          className="flex flex-col gap-4 px-4 py-4"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {CASE_PRIORITIES.map((p) => (
              <NumberInput
                key={p}
                label={c(`priority.${p}`)}
                aria-label={c("settings.hoursFor", { priority: c(`priority.${p}`) })}
                value={values[p]}
                onChange={(v) => setValues((x) => ({ ...x, [p]: v }))}
                scale={0}
                min="1"
                max={String(MAX_RESPONSE_HOURS)}
                suffix={c("settings.hours")}
                disabled={!canManage}
                error={tried && problems[p] ? c(problems[p] === "required" ? "settings.required" : "settings.range") : undefined}
              />
            ))}
          </div>
          <p className="m-0 text-[12.5px] text-ink-4">{c("settings.hint")}</p>
          {canManage && (
            <div className="flex justify-end">
              <Button type="submit" variant="primary" loading={update.isPending}>
                {c("settings.save")}
              </Button>
            </div>
          )}
        </form>
      </Panel>
    </>
  );
}
