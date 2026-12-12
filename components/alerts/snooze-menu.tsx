"use client";

import { useState } from "react";
import { SNOOZE_PRESETS, SNOOZE_MAX_DAYS, checkSnoozeDay, type AlertItem } from "@/lib/api/alerts";
import { addDays, dayKey, workspaceZone } from "@/lib/dates";
import { Button, DateInput, Dialog, DialogBody, DropdownMenu, IconClock, type MenuEntry } from "@/components/ui";
import type { AlertsT } from "./use-alerts-t";
import { useAlertActions } from "./use-alert-actions";

/** The snooze choices as menu entries: "1 day", "3 days", "1 week", "Until…". */
export function snoozeEntries(t: AlertsT, item: Pick<AlertItem, "key">, run: ReturnType<typeof useAlertActions>["snooze"], openUntil: () => void): MenuEntry[] {
  return [
    ...SNOOZE_PRESETS.map((p): MenuEntry => ({ key: `snooze-${p.id}`, label: t(`snooze.${p.id}`), onSelect: () => void run(item, { days: p.days }) })),
    { key: "snooze-until", label: t("snooze.until"), onSelect: openUntil },
  ];
}

/** "Snooze" with its menu (desktop). The date picker for "Until…" opens in a dialog the row renders. */
export function SnoozeMenu({ item, t, onUntil, busy }: { item: Pick<AlertItem, "key">; t: AlertsT; onUntil: () => void; busy?: boolean }) {
  const actions = useAlertActions();
  return (
    <DropdownMenu
      label={t("actions.snooze")}
      align="end"
      trigger={
        <Button variant="secondary" size="sm" icon={<IconClock size={13} />} loading={busy}>
          {t("actions.snooze")}
        </Button>
      }
      items={snoozeEntries(t, item, actions.snooze, onUntil)}
    />
  );
}

/**
 * "Until…": pick a day; the alert comes back at 09:00 that day in the workspace's time zone. The day must be at
 * least an hour away and at most 90 days (checked here before anything is sent); the server's `snooze_range`
 * message shows inline.
 */
export function UntilDialog({ item, t, onClose }: { item: Pick<AlertItem, "key" | "title">; t: AlertsT; onClose: () => void }) {
  const actions = useAlertActions();
  const zone = workspaceZone();
  const [today] = useState(() => dayKey(Date.now(), zone));
  const [day, setDay] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    const check = checkSnoozeDay(day, zone);
    if (!check.ok) {
      setError(t(`snooze.${check.reason}`));
      return;
    }
    setError(null);
    const res = await actions.snooze(item, { until: check.until });
    if (res.ok) onClose();
    else if (res.inline) setError(res.inline);
    else onClose();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={t("snooze.untilTitle")}
      description={item.title}
      size="sm"
      dismissible={!actions.busy}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={actions.busy}>
            {t("cancel")}
          </Button>
          <Button variant="primary" onClick={() => void confirm()} loading={actions.busy}>
            {t("snooze.confirm")}
          </Button>
        </>
      }
    >
      <DialogBody>
        <DateInput
          label={t("snooze.untilDate")}
          hint={t("snooze.untilHint")}
          value={day}
          onChange={(v) => {
            setDay(v);
            setError(null);
          }}
          min={today}
          max={addDays(today, SNOOZE_MAX_DAYS)}
          error={error}
        />
      </DialogBody>
    </Dialog>
  );
}
