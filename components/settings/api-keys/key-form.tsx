"use client";

// SET-19: create a key (name, scopes, member, expiry, IP allow-list, rate limit) or edit one (If-Match).
import { useState } from "react";
import { endOfDayIso, ipListProblem, MAX_NAME_LENGTH, MAX_RATE_LIMIT, parseIpList, updateOf, type ApiKey, type ApiKeyCreate, type ApiScope, type IssuedSecret } from "@/lib/api/api-keys";
import { useApiScopes, useCreateApiKey, useUpdateApiKey } from "@/lib/api/api-keys/hooks";
import { useMembers } from "@/lib/api/members/hooks";
import { isConflictError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { Button, Callout, Checkbox, DateInput, Dialog, DialogBody, NumberInput, Select, Textarea, TextInput, useToast } from "@/components/ui";
import { useApiKeysT } from "./shared";

type Props = { mode: "create"; onClose: () => void; onSecret: (issued: IssuedSecret) => void } | { mode: "edit"; apiKey: ApiKey; onClose: () => void; onReload: () => void };

export function KeyFormDialog(props: Props) {
  const { t } = useApiKeysT();
  const toast = useToast();
  const errorText = useErrorText();
  const scopes = useApiScopes();
  const members = useMembers();
  const editing = props.mode === "edit" ? props.apiKey : null;
  const create = useCreateApiKey(props.mode === "create" ? props.onSecret : noop);
  const update = useUpdateApiKey();
  const [name, setName] = useState(editing?.name ?? "");
  const [picked, setPicked] = useState<ApiScope[]>(editing?.scopes ?? []);
  const [memberId, setMemberId] = useState("");
  const [expires, setExpires] = useState<string | null>(null);
  const [ips, setIps] = useState((editing?.ip_allowlist ?? []).join("\n"));
  const [rate, setRate] = useState(editing ? String(editing.rate_limit_per_minute) : "");
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);

  const ipList = parseIpList(ips);
  const ipProblem = ipListProblem(ipList);
  const nameError = submitted && !name.trim() ? t("form.nameRequired") : undefined;
  const scopesError = submitted && !picked.length ? t("form.scopesRequired") : undefined;
  const ipError = ipProblem ? (ipProblem.kind === "too_many" ? t("form.ipTooMany", { max: ipProblem.max }) : t("form.ipInvalid", { value: ipProblem.value })) : undefined;
  const busy = create.isPending || update.isPending;
  const toggle = (key: ApiScope, on: boolean) => setPicked((p) => (on ? [...p, key] : p.filter((x) => x !== key)));
  const rateValue = rate ? Number(rate) : null;
  // On edit the API can't clear the limit (null keeps the old value), so an empty box is a mistake to point out.
  const rateError = submitted && editing && !rate ? t("form.rateRequired", { max: MAX_RATE_LIMIT }) : undefined;

  const submit = async () => {
    setSubmitted(true);
    setError(null);
    if (!name.trim() || !picked.length || ipProblem || (editing && !rate)) return;
    try {
      if (!editing) {
        const body: ApiKeyCreate = { name: name.trim(), scopes: picked, ip_allowlist: ipList };
        if (memberId) body.member_id = memberId;
        if (expires) body.expires_at = endOfDayIso(expires);
        if (rateValue !== null) body.rate_limit_per_minute = rateValue;
        // The token goes straight to the screen's one-time dialog (onSecret); this form never sees it.
        await create.mutateAsync(body);
      } else {
        const patch = updateOf(editing, { name, scopes: picked, ip_allowlist: ipList, rate_limit_per_minute: rateValue });
        if (patch) {
          await update.save(editing, patch);
          toast(t("form.saved"), { tone: "ok" });
        }
      }
      props.onClose();
    } catch (err) {
      if (isConflictError(err)) setConflict(true);
      else setError(errorText(err));
    }
  };

  const memberOptions = [{ value: "", label: t("form.memberYou") }, ...(members.data ?? []).filter((m) => m.status === "active").map((m) => ({ value: m.membership_id, label: m.full_name }))];
  return (
    <Dialog
      open
      onClose={props.onClose}
      dismissible={!busy}
      size="lg"
      title={editing ? t("form.editTitle", { name: editing.name }) : t("form.createTitle")}
      description={editing ? undefined : t("form.createBody")}
      footer={
        <>
          <Button variant="secondary" onClick={props.onClose} disabled={busy}>
            {t("form.cancel")}
          </Button>
          <Button variant="primary" type="submit" form="api-key-form" loading={busy}>
            {editing ? t("form.save") : t("form.submitCreate")}
          </Button>
        </>
      }
    >
      <DialogBody>
        <form
          id="api-key-form"
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {conflict && (
            <Callout
              tone="block"
              action={
                <Button size="sm" onClick={editing && props.mode === "edit" ? props.onReload : props.onClose}>
                  {t("form.reload")}
                </Button>
              }
            >
              {t("form.conflict")}
            </Callout>
          )}
          <TextInput label={t("form.name")} value={name} onChange={setName} placeholder={t("form.namePlaceholder")} maxLength={MAX_NAME_LENGTH} required error={nameError} />
          <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0" aria-describedby="api-key-scopes-help">
            <legend className="mb-1 p-0 text-[13px] font-medium text-ink-2">{t("form.scopes")}</legend>
            <p id="api-key-scopes-help" className="m-0 text-[12.5px] text-ink-4">
              {t("form.scopesHelp")}
            </p>
            <div className="grid min-w-0 gap-x-4 gap-y-2 sm:grid-cols-2">
              {(scopes.data ?? []).map((s) => (
                <Checkbox key={s.key} checked={picked.includes(s.key)} onChange={(on) => toggle(s.key, on)} label={s.label} description={<span className="mono">{s.key}</span>} />
              ))}
            </div>
            {scopesError && (
              <p role="alert" className="m-0 text-[12.5px] text-block-ink">
                {scopesError}
              </p>
            )}
          </fieldset>
          {!editing && (
            <div className="grid min-w-0 gap-4 sm:grid-cols-2">
              <Select label={t("form.member")} value={memberId} onChange={setMemberId} options={memberOptions} hint={t("form.memberHelp")} />
              <DateInput label={t("form.expires")} value={expires} onChange={setExpires} hint={t("form.expiresHelp")} optional />
            </div>
          )}
          <Textarea label={t("form.ipAllowlist")} value={ips} onChange={setIps} rows={3} hint={ipError ? undefined : t("form.ipHelp")} error={ipError} optional />
          <NumberInput label={t("form.rateLimit")} value={rate} onChange={setRate} min="1" max={String(MAX_RATE_LIMIT)} scale={0} hint={rateError || editing ? undefined : t("form.rateHelp")} error={rateError} optional={!editing} />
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
