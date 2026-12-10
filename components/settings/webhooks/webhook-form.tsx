"use client";

// SET-20: add a webhook (URL, events from `list_webhook_events` with their samples, the role it acts as, description)
// or edit one (If-Match; 412 → reload). Events the chosen role can't read are unavailable; the server has the last word
// (role within your access, events readable) and its 403/422 text is shown.
import { useMemo, useState } from "react";
import { DEFAULT_ROLE, eventAllowed, MAX_DESCRIPTION_LENGTH, MAX_URL_LENGTH, payloadText, roleFieldsOf, roleValueOf, updateOf, urlProblem, type IssuedSecret, type Webhook, type WebhookCreate } from "@/lib/api/webhooks";
import { useCreateWebhook, useUpdateWebhook, useWebhookEvents } from "@/lib/api/webhooks/hooks";
import { isConflictError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { Button, Callout, Checkbox, Dialog, DialogBody, Select, Textarea, TextInput, useToast } from "@/components/ui";
import { useSettingsT } from "../kit";
import { useRoleChoices, useWebhooksT } from "./shared";

type Props = { mode: "create"; onClose: () => void; onSecret: (issued: IssuedSecret) => void } | { mode: "edit"; webhook: Webhook; onClose: () => void; onReload: () => void };

export function WebhookFormDialog(props: Props) {
  const { t } = useWebhooksT();
  const { tx: stx } = useSettingsT();
  const toast = useToast();
  const errorText = useErrorText();
  const events = useWebhookEvents();
  const roles = useRoleChoices();
  const editing = props.mode === "edit" ? props.webhook : null;
  const create = useCreateWebhook(props.mode === "create" ? props.onSecret : noop);
  const update = useUpdateWebhook();
  const [url, setUrl] = useState(editing?.url ?? "");
  const [description, setDescription] = useState(editing?.description ?? "");
  const [roleValue, setRoleValue] = useState(editing ? roleValueOf(editing.acts_as) : `role:${DEFAULT_ROLE}`);
  const [picked, setPicked] = useState<string[]>(editing?.event_types ?? []);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);

  const permissions = roles.choices.find((c) => c.value === roleValue)?.permissions ?? null;
  const allowed = useMemo(() => new Set((events.data ?? []).filter((e) => eventAllowed(e, permissions)).map((e) => e.key)), [events.data, permissions]);
  const roleOptions = useMemo(() => {
    // Keep the current role selectable even before the roles list loads (or when it isn't listed).
    if (roles.options.some((o) => o.value === roleValue)) return roles.options;
    return [{ value: roleValue, label: editing?.acts_as.label || roleValue.replace(/^role:|^custom:/, "") }, ...roles.options];
  }, [roles.options, roleValue, editing]);

  const problemOfUrl = urlProblem(url);
  const urlError = submitted && problemOfUrl ? { required: t("form.urlRequired"), https: t("form.urlHttps"), credentials: t("form.urlCredentials"), too_long: t("form.urlTooLong", { max: MAX_URL_LENGTH }) }[problemOfUrl] : undefined;
  const eventsError = submitted && !picked.length ? t("form.eventsRequired") : undefined;
  const busy = create.isPending || update.isPending;
  const toggle = (key: string, on: boolean) => setPicked((p) => (on ? [...p, key] : p.filter((x) => x !== key)));
  const changeRole = (value: string) => {
    setRoleValue(value);
    const perms = roles.choices.find((c) => c.value === value)?.permissions ?? null;
    // Drop events the new role can't read (they'd be refused).
    setPicked((p) => p.filter((key) => { const e = events.data?.find((x) => x.key === key); return !e || eventAllowed(e, perms); }));
  };

  const submit = async () => {
    setSubmitted(true);
    setError(null);
    if (problemOfUrl || !picked.length) return;
    try {
      if (!editing) {
        const body: WebhookCreate = { url: url.trim(), event_types: [...picked].sort(), ...roleFieldsOf(roleValue) };
        if (description.trim()) body.description = description.trim();
        // The secret goes straight to the screen's one-time dialog (onSecret); this form never sees it.
        await create.mutateAsync(body);
      } else {
        const patch = updateOf(editing, { url, description, event_types: picked, roleValue });
        if (patch) {
          await update.save(editing, patch);
          toast(t("toast.saved"), { tone: "ok" });
        }
      }
      props.onClose();
    } catch (err) {
      if (isConflictError(err)) setConflict(true);
      else setError(errorText(err));
    }
  };

  return (
    <Dialog
      open
      onClose={props.onClose}
      dismissible={!busy}
      size="lg"
      title={editing ? t("form.editTitle") : t("form.createTitle")}
      description={editing ? <bdi className="mono break-all">{editing.url}</bdi> : t("form.createBody")}
      footer={
        <>
          <Button variant="secondary" onClick={props.onClose} disabled={busy}>
            {t("form.cancel")}
          </Button>
          <Button variant="primary" type="submit" form="webhook-form" loading={busy}>
            {editing ? t("form.save") : t("form.submitCreate")}
          </Button>
        </>
      }
    >
      <DialogBody>
        <form
          id="webhook-form"
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {conflict && props.mode === "edit" && (
            <Callout
              tone="block"
              action={
                <Button size="sm" onClick={props.onReload}>
                  {t("form.reload")}
                </Button>
              }
            >
              {t("form.conflict")}
            </Callout>
          )}
          <TextInput label={t("form.url")} value={url} onChange={setUrl} type="url" inputMode="url" placeholder={t("form.urlPlaceholder")} maxLength={MAX_URL_LENGTH} required hint={urlError ? undefined : t("form.urlHelp")} error={urlError} />
          <Textarea label={t("form.description")} value={description} onChange={setDescription} rows={2} maxLength={MAX_DESCRIPTION_LENGTH} placeholder={t("form.descriptionPlaceholder")} optional />
          <Select label={t("form.role")} value={roleValue} onChange={changeRole} options={roleOptions} hint={t("form.roleHelp")} />
          <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0" aria-describedby="webhook-events-help">
            <legend className="mb-1 p-0 text-[13px] font-medium text-ink-2">{t("form.events")}</legend>
            <p id="webhook-events-help" className="m-0 text-[12.5px] text-ink-4">
              {t("form.eventsHelp")}
            </p>
            {events.isPending ? (
              <p aria-busy="true" className="m-0 text-[12.5px] text-ink-4">
                {t("form.eventsLoading")}
              </p>
            ) : (
              <ul className="m-0 flex min-w-0 list-none flex-col gap-3 p-0">
                {(events.data ?? []).map((e) => {
                  const can = allowed.has(e.key);
                  return (
                    <li key={e.key} className="flex min-w-0 flex-col gap-1">
                      <Checkbox
                        checked={picked.includes(e.key)}
                        onChange={(on) => toggle(e.key, on)}
                        disabled={!can && !picked.includes(e.key)}
                        label={e.label}
                        description={
                          <>
                            <span className="mono">{e.key}</span>
                            {!can && <span className="ms-2">{t("form.eventNeeds", { permission: stx(`perm.${e.requires.replace(":", "_")}`) })}</span>}
                          </>
                        }
                      />
                      <details className="ms-7 min-w-0 text-[12.5px]">
                        <summary className="cursor-pointer text-action">{t("form.sampleShort")}</summary>
                        <pre aria-label={t("form.sample", { event: e.key })} className="mono mt-1 max-h-48 min-w-0 overflow-auto whitespace-pre rounded-control border border-hairline bg-subtle p-2 text-[12px] text-ink-2">
                          {payloadText(e.sample)}
                        </pre>
                      </details>
                    </li>
                  );
                })}
              </ul>
            )}
            {eventsError && (
              <p role="alert" className="m-0 text-[12.5px] text-block-ink">
                {eventsError}
              </p>
            )}
          </fieldset>
          {error && (
            <p role="alert" className="m-0 text-[12.5px] text-block-ink">
              {error}
            </p>
          )}
        </form>
      </DialogBody>
    </Dialog>
  );
}

function noop() {}
