"use client";

// LEAD-01: add a lead source (drawer) or edit one (If-Match; 412 -> reload). Auth mode "Signed" is the default;
// "Token in the URL" shows the weaker-security warning. The field-mapping editor is one row per lead field, with
// presets that fill it. The server has the last word (unique name, default owner a member) and its text is shown.
import { useState } from "react";
import { AUTH_MODES, emptyForm, formOf, LEAD_FIELDS, MARKETPLACE_EXAMPLE, MAX_KEY_LENGTH, MAX_MARKETPLACE_LENGTH, MAX_NAME_LENGTH, PRESETS, presetFieldMap, SOURCE_KINDS, updateOf, validateForm, createBodyOf, type IssuedSecret, type LeadFieldMapPreset, type LeadSource, type SourceForm } from "@/lib/api/lead-sources/logic";
import { useCreateLeadSource, useRotateLeadSecret, useUpdateLeadSource } from "@/lib/api/lead-sources/hooks";
import { isConflictError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { Button, Callout, Drawer, Select, Switch, TextInput, useToast } from "@/components/ui";
import { OwnerField } from "@/components/sales/enquiries/owner-field";
import { DrawerBody } from "../kit";
import { useLeadT } from "./shared";

type Props = { mode: "create"; onClose: () => void; onSecret: (issued: IssuedSecret) => void } | { mode: "edit"; source: LeadSource; onClose: () => void; onReload: () => void; onSecret: (issued: IssuedSecret) => void };

export function SourceFormDrawer(props: Props) {
  const { t } = useLeadT();
  const toast = useToast();
  const errorText = useErrorText();
  const editing = props.mode === "edit" ? props.source : null;
  const create = useCreateLeadSource(props.mode === "create" ? props.onSecret : noop);
  const update = useUpdateLeadSource();
  const rotate = useRotateLeadSecret(props.onSecret ?? noop);
  const [form, setForm] = useState<SourceForm>(editing ? formOf(editing) : emptyForm());
  const [preset, setPreset] = useState<LeadFieldMapPreset | "">(editing ? "" : "generic");
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const busy = create.isPending || update.isPending || rotate.isPending;
  const set = <K extends keyof SourceForm>(k: K, v: SourceForm[K]) => setForm((f) => ({ ...f, [k]: v }));

  const issues = validateForm(form);
  const shown = submitted ? issues : {};
  const issueText = (code: string | undefined) => (code ? t(`issues.${code}`, { max: code === "name_long" ? MAX_NAME_LENGTH : code === "marketplace_format" ? MAX_MARKETPLACE_LENGTH : MAX_KEY_LENGTH }) : undefined);

  const applyPreset = (p: LeadFieldMapPreset | "") => {
    setPreset(p);
    if (!p) return;
    // IndiaMART does not sign its pushes: that preset is a marketplace source checked by the token in the URL.
    setForm((f) => ({ ...f, map: presetFieldMap(p), ...(p === "indiamart" ? { kind: "marketplace" as const, marketplace: f.marketplace || "indiamart", auth_mode: "token" as const } : {}) }));
  };

  const submit = async () => {
    setSubmitted(true);
    setError(null);
    if (Object.keys(issues).length) return;
    try {
      if (!editing) {
        // The secret goes straight to the screen's one-time dialog (onSecret); this form never sees it.
        await create.mutateAsync(createBodyOf(form));
      } else {
        const patch = updateOf(editing, form);
        if (patch) {
          const saved = await update.save(editing, patch);
          toast(t("toast.saved"), { tone: "ok" });
          // Token -> signed: the source now has a secret nobody has seen. Make a fresh one and show it once.
          if (editing.auth_mode === "token" && saved.auth_mode === "hmac") await rotate.mutateAsync(saved);
        }
      }
      props.onClose();
    } catch (err) {
      if (isConflictError(err)) setConflict(true);
      else setError(errorText(err));
    }
  };

  return (
    <Drawer
      open
      onClose={props.onClose}
      title={editing ? t("form.editTitle") : t("form.createTitle")}
      description={editing ? <bdi>{editing.name}</bdi> : t("form.createBody")}
      size="md"
      autoFocusField
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={props.onClose} disabled={busy}>
            {t("form.cancel")}
          </Button>
          <Button variant="primary" type="submit" form="lead-source-form" loading={busy}>
            {editing ? t("form.save") : t("form.submitCreate")}
          </Button>
        </div>
      }
    >
      <DrawerBody>
        <form
          id="lead-source-form"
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
          <TextInput label={t("form.name")} value={form.name} onChange={(v) => set("name", v)} placeholder={t("form.namePlaceholder")} maxLength={MAX_NAME_LENGTH} required error={issueText(shown.name)} />
          <Select label={t("form.kind")} value={form.kind} onChange={(v) => set("kind", v as SourceForm["kind"])} options={SOURCE_KINDS.map((k) => ({ value: k, label: t(`kind.${k}`) }))} />
          {form.kind === "marketplace" && <TextInput label={t("form.marketplace")} value={form.marketplace} onChange={(v) => set("marketplace", v)} placeholder={MARKETPLACE_EXAMPLE} hint={shown.marketplace ? undefined : t("form.marketplaceHelp")} error={issueText(shown.marketplace)} optional />}
          <Select label={t("form.authMode")} value={form.auth_mode} onChange={(v) => set("auth_mode", v as SourceForm["auth_mode"])} options={AUTH_MODES.map((m) => ({ value: m, label: t(`form.auth.${m}`) }))} hint={t("form.authHelp")} />
          {form.auth_mode === "token" && <Callout tone="warn">{t("form.tokenWarning")}</Callout>}
          <Select label={t("form.preset")} value={preset} onChange={(v) => applyPreset(v as LeadFieldMapPreset | "")} options={[{ value: "", label: "—" }, ...PRESETS.map((p) => ({ value: p, label: t(`form.presets.${p}`) }))]} hint={t("form.presetHelp")} />
          <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0" aria-describedby="lead-map-help">
            <legend className="mb-1 p-0 text-[13px] font-medium text-ink-2">{t("form.mapTitle")}</legend>
            <p id="lead-map-help" className="m-0 text-[12.5px] text-ink-4">
              {t("form.mapHelp")}
            </p>
            <div className="flex flex-col gap-2">
              {LEAD_FIELDS.map((f) => (
                <div key={f} className="grid grid-cols-[minmax(0,140px)_minmax(0,1fr)] items-center gap-3 max-md:grid-cols-1 max-md:gap-1">
                  <span className="text-[13px] text-ink-2">{t(`field.${f}`)}</span>
                  <TextInput
                    label={`${t("form.theirKey")}: ${t(`field.${f}`)}`}
                    labelHidden
                    mono
                    value={form.map[f]}
                    onChange={(v) => {
                      setPreset("");
                      setForm((cur) => ({ ...cur, map: { ...cur.map, [f]: v } }));
                    }}
                    placeholder={t("form.keyPlaceholder")}
                  />
                </div>
              ))}
            </div>
            {shown.map && (
              <p role="alert" className="m-0 text-[12.5px] text-block-ink">
                {issueText(shown.map)}
              </p>
            )}
          </fieldset>
          <OwnerField value={form.default_owner_id} onChange={(id) => set("default_owner_id", id)} hint={t("form.ownerHelp")} />
          <Switch checked={form.enabled} onChange={(v) => set("enabled", v)} label={t("form.enabled")} />
          {error && (
            <p role="alert" className="m-0 text-[12.5px] text-block-ink">
              {error}
            </p>
          )}
        </form>
      </DrawerBody>
    </Drawer>
  );
}

function noop() {}
