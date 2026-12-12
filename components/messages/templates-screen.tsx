// MSG-02 Message templates (/settings/message-templates): list by purpose, editor with merge fields and live preview.
"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n";
import { formatRelative } from "@/lib/format";
import { usePermission } from "@/lib/permissions";
import { useErrorText } from "@/lib/i18n/errors";
import type { ApiError, SubjectType } from "@/lib/api/core";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { Button, ConfirmDialog, Drawer, DropdownMenu, EmptyState, ErrorState, IconButton, MultiSelect, RecordPicker, Segmented, Select, Switch, TextInput, Textarea, useToast, type MenuEntry } from "@/components/ui";
import { IconArchive, IconChat, IconMail, IconMore, IconPlus } from "@/components/ui/icons";
import { MERGE_CATALOGUE, SUBJECT_GROUPS, renderTemplate, templateIssues, type MergeValues, type MessageChannel, type MessagePurpose, type MessageTemplate, type TemplateIssue } from "@/lib/api/messages";
import { useArchiveMessageTemplate, useCreateMessageTemplate, useMergeFields, useMessageTemplates, useRenderedTemplate, useUpdateMessageTemplate } from "@/lib/api/messages/hooks";

const PURPOSES: MessagePurpose[] = ["quote_cover", "si_to_forwarder", "shipment_advice", "payment_reminder", "document_cover", "general"];
const RECORD_KINDS: SubjectType[] = ["shipment", "sales_order", "quotation", "invoice", "party", "letter_of_credit", "document", "message_thread"];

/** Synthetic example values for the live preview (one complete record, one with gaps). */
const SAMPLE_FULL: MergeValues = {
  today: "2026-12-02",
  company: { name: "Demo Exports", country: "India" },
  sender: { name: "Asha Mehta", email: "asha@demo-exports.example" },
  contact: { name: "Jonas Becker" },
  party: { name: "Demo Chemie Handel GmbH", country: "Germany" },
  shipment: { ref: "EXP-0418", customer: "Demo Chemie Handel GmbH", incoterm: "CIF", incoterm_place: "Hamburg", pol: "INNSA", pod: "DEHAM", booking_number: "HLCUBOM2611087", vessel: "Hapag Antwerp Express", voyage: "048W", etd: "2026-12-12", eta: "2027-01-04", containers: "2 × 40HC", bl_number: "HLCUBOM261108712" },
  sales_order: { ref: "SO-26-0231", pi_number: "PI-26-0231", customer_po: "4500-2231", currency: "EUR", total: "48,260.00" },
  quotation: { ref: "QT-26-114", currency: "EUR", total: "51,900.00", valid_until: "2026-12-20" },
  invoice: { ref: "INV-26-0362", currency: "USD", total: "64,200.00", outstanding: "21,400.00", due_date: "2026-11-29" },
  letter_of_credit: { number: "LC-BR-77120", currency: "USD", amount: "186,000.00", expiry_date: "2027-01-31", latest_shipment_date: "2026-12-31" },
  document: { name: "Commercial invoice", number: "CI-26-0418", date: "2026-12-01" },
};
const SAMPLE_GAPS: MergeValues = { ...SAMPLE_FULL, shipment: { ref: "EXP-0421", customer: "Demo Textile Co.", pol: "INMAA", pod: "KRPUS" } };

interface Draft {
  name: string;
  purpose: MessagePurpose;
  channel: MessageChannel;
  locale: string;
  subject_type: SubjectType | "";
  description: string;
  subject_template: string;
  body_template: string;
  whatsapp_template_name: string;
  whatsapp_language: string;
  whatsapp_parameters: string[];
}

const draftOf = (x: MessageTemplate | null): Draft =>
  x
    ? { name: x.name, purpose: x.purpose, channel: x.channel, locale: x.locale, subject_type: x.subject_type ?? "", description: x.description ?? "", subject_template: x.subject_template ?? "", body_template: x.body_template, whatsapp_template_name: x.whatsapp_template_name ?? "", whatsapp_language: x.whatsapp_language ?? "", whatsapp_parameters: x.whatsapp_parameters }
    : { name: "", purpose: "general", channel: "email", locale: "en", subject_type: "", description: "", subject_template: "", body_template: "", whatsapp_template_name: "", whatsapp_language: "", whatsapp_parameters: [] };

export function TemplatesScreen() {
  const t = useT("inbox");
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const toast = useToast();
  const errorText = useErrorText();
  const canManage = usePermission("settings:manage");
  const canArchived = usePermission("records:archived");
  const [archived, setArchived] = useState(false);
  const [channel, setChannel] = useState<"all" | MessageChannel>("all");
  const [purpose, setPurpose] = useState<string>("");
  const list = useMessageTemplates(archived ? { include_archived: true } : {});
  const archive = useArchiveMessageTemplate();
  const [archiving, setArchiving] = useState<MessageTemplate | null>(null);
  const editing = params.get("template");
  const set = (v: string | null) => {
    const next = new URLSearchParams(params.toString());
    if (v === null) next.delete("template");
    else next.set("template", v);
    const qs = next.toString();
    router.replace(`${pathname}${qs ? `?${qs}` : ""}`, { scroll: false });
  };

  const rows = list.items.filter((x) => (channel === "all" || x.channel === channel) && (!purpose || x.purpose === purpose));
  const groups = PURPOSES.map((p) => ({ purpose: p, label: rows.find((x) => x.purpose === p)?.purpose_label ?? t(`templates.purposes.${p}`), items: rows.filter((x) => x.purpose === p).sort((a, b) => a.name.localeCompare(b.name)) })).filter((g) => g.items.length);
  const current = editing && editing !== "new" ? (list.items.find((x) => x.id === editing) ?? null) : null;

  return (
    <div data-screen="MSG-02" className="flex min-w-0 flex-col">
      <PageHeader
        title={t("templates.title")}
        crumbs={[{ label: t("templates.settings"), href: "/settings" }, { label: t("templates.title") }]}
        meta={t("templates.meta")}
        actions={
          canManage ? (
            <Button variant="primary" icon={<IconPlus size={14} />} onClick={() => set("new")}>
              {t("templates.new")}
            </Button>
          ) : null
        }
      />
      <PageBody width="narrow">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            size="sm"
            label={t("channels.label")}
            value={channel}
            onChange={setChannel}
            items={[
              { key: "all", label: t("channels.all") },
              { key: "email", label: t("channels.email") },
              { key: "whatsapp", label: t("channels.whatsapp") },
            ]}
          />
          <Select label={t("templates.purpose")} labelHidden size="sm" value={purpose} onChange={setPurpose} options={[{ value: "", label: t("templates.allPurposes") }, ...PURPOSES.map((p) => ({ value: p, label: t(`templates.purposes.${p}`) }))]} className="w-48" />
          {canArchived && <Switch checked={archived} onChange={setArchived} label={t("templates.showArchived")} size="sm" className="ms-auto" />}
        </div>
        {list.query.isLoading ? (
          <div className="flex flex-col gap-2" aria-hidden="true">
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className="skeleton h-14 w-full rounded-card" />
            ))}
          </div>
        ) : list.query.isError ? (
          <ErrorState error={list.query.error} onRetry={() => list.query.refetch()} />
        ) : groups.length === 0 ? (
          <div className="rounded-card border border-hairline bg-panel shadow-raise">
            <EmptyState drawing="doc" title={t("templates.empty")} action={canManage ? <Button variant="primary" onClick={() => set("new")}>{t("templates.new")}</Button> : undefined}>
              {t("templates.emptyBody")}
            </EmptyState>
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            {groups.map((g) => (
              <section key={g.purpose} aria-labelledby={`p-${g.purpose}`} className="flex flex-col gap-1.5">
                <h2 id={`p-${g.purpose}`} className="eyebrow m-0">
                  {g.label} <span className="font-normal normal-case tracking-normal text-ink-5">{g.items.length}</span>
                </h2>
                <ul className="m-0 flex list-none flex-col overflow-hidden rounded-card border border-hairline bg-panel p-0 shadow-raise">
                  {g.items.map((x) => {
                    const Icon = x.channel === "whatsapp" ? IconChat : IconMail;
                    const menu: MenuEntry[] = canManage && !x.archived_at ? [{ key: "archive", label: t("templates.archive"), icon: <IconArchive size={14} />, tone: "danger", onSelect: () => setArchiving(x) }] : [];
                    return (
                      <li key={x.id} className={cn("flex items-center gap-3 border-b border-line-soft px-4 py-3 last:border-b-0 hover:bg-subtle", x.archived_at && "opacity-60")}>
                        <Icon size={15} className="shrink-0 text-ink-4" />
                        <button type="button" onClick={() => set(x.id)} className="flex min-w-0 flex-1 flex-col items-start gap-0.5 text-start touch:min-h-11">
                          <span className="text-[13.5px] font-medium text-ink">{x.name}</span>
                          <span className="flex flex-wrap gap-x-2.5 text-[12px] text-ink-4">
                            <span className="mono">{x.locale}</span>
                            <span>{x.subject_type ? t(`templates.kinds.${x.subject_type as "shipment"}`) : t("templates.anyRecord")}</span>
                            {x.whatsapp_template_name && <span>{t("templates.approvedWa")}</span>}
                            <span suppressHydrationWarning>{t("templates.updated", { when: formatRelative(x.updated_at) })}</span>
                            {x.archived_at && <span>{t("templates.archived")}</span>}
                          </span>
                        </button>
                        {menu.length > 0 && <DropdownMenu label={t("templates.actions", { name: x.name })} items={menu} trigger={<IconButton label={t("templates.actions", { name: x.name })} icon={<IconMore size={16} />} />} />}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}
      </PageBody>
      {editing && (editing === "new" || current) && (
        <TemplateEditor key={editing} template={current} readOnly={!canManage || !!current?.archived_at} takenNames={list.items.filter((x) => x.id !== current?.id && !x.archived_at).map((x) => x.name)} onClose={() => set(null)} />
      )}
      <ConfirmDialog
        open={!!archiving}
        onClose={() => setArchiving(null)}
        title={t("templates.archiveTitle", { name: archiving?.name ?? "" })}
        confirmLabel={t("templates.archiveConfirm")}
        tone="danger"
        busy={archive.isPending}
        onConfirm={() => {
          if (!archiving) return;
          archive.mutate(
            { id: archiving.id, version: archiving.version },
            {
              onSuccess: () => {
                toast(t("templates.archivedToast", { name: archiving.name }), { tone: "ok" });
                setArchiving(null);
              },
              onError: (e) => toast(errorText(e), { tone: "block" }),
            },
          );
        }}
      >
        {t("templates.archiveBody")}
      </ConfirmDialog>
    </div>
  );
}

function TemplateEditor({ template, readOnly, takenNames, onClose }: { template: MessageTemplate | null; readOnly: boolean; takenNames: string[]; onClose: () => void }) {
  const t = useT("inbox");
  const toast = useToast();
  const errorText = useErrorText();
  const create = useCreateMessageTemplate();
  const update = useUpdateMessageTemplate();
  const merge = useMergeFields();
  const [d, setD] = useState<Draft>(() => draftOf(template));
  const [tried, setTried] = useState(false);
  const [server, setServer] = useState<{ field?: string; text: string } | null>(null);
  const [sample, setSample] = useState<"full" | "gaps">("full");
  // Saved templates can also be filled from a real record of their kind (server render, nothing is sent).
  const [record, setRecord] = useState("");
  const [recordType, recordId] = record.split(":");
  const real = useRenderedTemplate(template && recordId ? template.id : null, recordId ? { subject_type: recordType as SubjectType, subject_id: recordId } : null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const upd = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));

  const issues = templateIssues(
    { name: d.name, channel: d.channel, body_template: d.body_template, subject_template: d.channel === "email" ? d.subject_template || null : d.subject_template || null, whatsapp_template_name: d.whatsapp_template_name || null, whatsapp_language: d.whatsapp_language || null, whatsapp_parameters: d.whatsapp_parameters },
    takenNames,
  );
  const localeBad = !/^[a-z]{2}(-[A-Z]{2})?$/.test(d.locale);
  const issueFor = (field: TemplateIssue["field"]) => {
    const i = issues.find((x) => x.field === field);
    if (!i || !tried) return undefined;
    switch (i.code) {
      case "required":
        return t(`templates.errors.required.${i.field}`);
      case "name_taken":
        return t("templates.errors.nameTaken");
      case "email_only_subject":
        return t("templates.errors.emailOnlySubject");
      case "whatsapp_needs_language":
        return t("templates.errors.waLanguage");
      case "syntax":
        return t("templates.errors.syntax", { reason: i.reason });
      case "unknown_fields":
        return t("templates.errors.unknown", { fields: i.fields.join(", ") });
    }
  };
  const unknownLive = issues.find((x) => x.code === "unknown_fields" && x.field === "body_template");
  const syntaxLive = issues.find((x) => x.code === "syntax");

  // Groups this record kind fills (any record: every group).
  const groups = useMemo(() => {
    const all = merge.data?.length ? merge.data.map((g) => ({ group: g.group, fields: g.fields })) : Object.entries(MERGE_CATALOGUE).map(([group, fields]) => ({ group, fields: [...fields] }));
    if (!d.subject_type) return all;
    const allowed = new Set(["company", "sender", "contact", ...(SUBJECT_GROUPS[d.subject_type] ?? [])]);
    return all.filter((g) => allowed.has(g.group));
  }, [merge.data, d.subject_type]);

  const insert = (token: string) => {
    if (readOnly) return;
    const el = bodyRef.current?.querySelector("textarea");
    const s = el?.selectionStart ?? d.body_template.length;
    const e = el?.selectionEnd ?? d.body_template.length;
    const next = d.body_template.slice(0, s) + token + d.body_template.slice(e);
    upd({ body_template: next });
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(s + token.length, s + token.length);
    });
  };

  const values = sample === "full" ? SAMPLE_FULL : SAMPLE_GAPS;
  const previewSubject = d.channel === "email" && d.subject_template ? renderTemplate(d.subject_template, values) : null;
  const previewBody = d.body_template ? renderTemplate(d.body_template, values) : null;

  const save = () => {
    setTried(true);
    setServer(null);
    if (issues.length || localeBad) return;
    const common = {
      name: d.name.trim(),
      locale: d.locale,
      subject_type: (d.subject_type || null) as SubjectType | null,
      description: d.description.trim() || null,
      subject_template: d.channel === "email" ? d.subject_template || null : null,
      body_template: d.body_template,
      whatsapp_template_name: d.whatsapp_template_name.trim() || null,
      whatsapp_language: d.whatsapp_language.trim() || null,
      whatsapp_parameters: d.whatsapp_parameters,
    };
    const ok = () => {
      toast(template ? t("templates.saved", { name: common.name }) : t("templates.created", { name: common.name }), { tone: "ok" });
      onClose();
    };
    const fail = (e: unknown) => {
      const err = e as ApiError;
      const fe = err.fieldErrors ?? {};
      const field = Object.keys(fe)[0];
      setServer({ field, text: err.code === "name_taken" ? t("templates.errors.nameTaken") : field ? fe[field] : errorText(e) });
    };
    if (template) update.mutate({ id: template.id, version: template.version, body: common }, { onSuccess: ok, onError: fail });
    else create.mutate({ ...common, channel: d.channel, purpose: d.purpose }, { onSuccess: ok, onError: fail });
  };

  return (
    <Drawer
      open
      onClose={onClose}
      size="lg"
      title={template ? template.name : t("templates.new")}
      description={template ? t("templates.editHint") : t("templates.newHint")}
      footer={
        readOnly ? undefined : (
          <div className="flex w-full items-center justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button variant="primary" onClick={save} loading={create.isPending || update.isPending}>
              {template ? t("templates.save") : t("templates.create")}
            </Button>
          </div>
        )
      }
    >
      <div className="grid min-h-full grid-cols-1 lg:grid-cols-[1fr_380px]">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              save();
            }
          }}
          className="flex flex-col gap-4 px-5 py-4"
        >
          {server && !server.field && (
            <p role="alert" className="m-0 rounded-control border border-block-line bg-block-tint px-3 py-2 text-[13px] text-block-ink">
              {server.text}
            </p>
          )}
          <TextInput label={t("templates.name")} required value={d.name} onChange={(v) => upd({ name: v })} error={issueFor("name") ?? (server?.field === "name" ? server.text : undefined)} disabled={readOnly} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select label={t("templates.purpose")} value={d.purpose} onChange={(v) => upd({ purpose: v as MessagePurpose })} options={PURPOSES.map((p) => ({ value: p, label: t(`templates.purposes.${p}`) }))} disabled={readOnly || !!template} hint={template ? t("templates.fixedAfterCreate") : undefined} />
            <Select label={t("templates.channel")} value={d.channel} onChange={(v) => upd({ channel: v as MessageChannel, subject_template: v === "whatsapp" ? "" : d.subject_template })} options={[{ value: "email", label: t("channels.email") }, { value: "whatsapp", label: t("channels.whatsapp") }]} disabled={readOnly || !!template} hint={template ? t("templates.fixedAfterCreate") : undefined} />
            <TextInput label={t("templates.locale")} value={d.locale} onChange={(v) => upd({ locale: v })} mono error={tried && localeBad ? t("templates.errors.locale") : undefined} hint={t("templates.localeHint")} disabled={readOnly} />
            <Select label={t("templates.recordKind")} value={d.subject_type} onChange={(v) => upd({ subject_type: v as SubjectType | "" })} options={[{ value: "", label: t("templates.anyRecord") }, ...RECORD_KINDS.map((k) => ({ value: k, label: t(`templates.kinds.${k as "shipment"}`) }))]} disabled={readOnly} />
          </div>
          <TextInput label={t("templates.description")} optional value={d.description} onChange={(v) => upd({ description: v })} disabled={readOnly} />
          {d.channel === "email" && <TextInput label={t("templates.subject")} value={d.subject_template} onChange={(v) => upd({ subject_template: v })} error={issueFor("subject_template")} disabled={readOnly} mono />}
          <div ref={bodyRef} className="flex flex-col gap-2">
            <Textarea label={t("templates.body")} required value={d.body_template} onChange={(v) => upd({ body_template: v })} rows={10} maxRows={24} error={issueFor("body_template") ?? (server?.field === "body_template" ? server.text : undefined)} disabled={readOnly} className="[&_textarea]:mono" dir="auto" />
            {!tried && (unknownLive || syntaxLive) && (
              <p className="m-0 text-[12px] text-warn-ink">
                {unknownLive && unknownLive.code === "unknown_fields" ? t("templates.errors.unknown", { fields: unknownLive.fields.join(", ") }) : syntaxLive && syntaxLive.code === "syntax" ? t("templates.errors.syntax", { reason: syntaxLive.reason }) : null}
              </p>
            )}
          </div>
          {!readOnly && (
            <section aria-labelledby="mf-h" className="flex flex-col gap-2 rounded-card border border-hairline bg-subtle/60 p-3">
              <div className="flex items-center justify-between gap-2">
                <h3 id="mf-h" className="m-0 text-[12.5px] font-semibold">
                  {t("templates.mergeFields")}
                </h3>
                <div className="flex gap-1">
                  <Button size="sm" variant="ghost" onClick={() => insert("{% if shipment.vessel %}…{% else %}…{% endif %}")}>
                    {t("templates.insertIf")}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => insert("{{ today }}")}>
                    {"{{ today }}"}
                  </Button>
                </div>
              </div>
              <div className="flex max-h-48 flex-col gap-2 overflow-y-auto">
                {groups.map((g) => (
                  <div key={g.group} className="flex flex-wrap items-center gap-1">
                    <span className="w-24 shrink-0 text-[11.5px] font-medium text-ink-4">{g.group}</span>
                    {g.fields.map((f) => (
                      <button key={f} type="button" onClick={() => insert(`{{ ${g.group}.${f} }}`)} className="mono h-6 rounded-chip border border-line bg-panel px-1.5 text-[11px] text-ink-2 hover:border-action hover:text-action max-md:h-9">
                        {f}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </section>
          )}
          {d.channel === "whatsapp" && (
            <section className="flex flex-col gap-3 rounded-card border border-hairline p-3">
              <h3 className="m-0 text-[12.5px] font-semibold">{t("templates.waTitle")}</h3>
              <p className="m-0 text-[12px] text-ink-4">{t("templates.waHint")}</p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <TextInput label={t("templates.waName")} optional value={d.whatsapp_template_name} onChange={(v) => upd({ whatsapp_template_name: v })} mono disabled={readOnly} />
                <TextInput label={t("templates.waLanguage")} value={d.whatsapp_language} onChange={(v) => upd({ whatsapp_language: v })} mono error={issueFor("whatsapp_language")} disabled={readOnly} />
              </div>
              <MultiSelect
                label={t("templates.waParams")}
                value={d.whatsapp_parameters}
                onChange={(v) => upd({ whatsapp_parameters: v })}
                options={groups.flatMap((g) => g.fields.map((f) => ({ value: `${g.group}.${f}`, label: `${g.group}.${f}` })))}
                error={issueFor("whatsapp_parameters")}
                disabled={readOnly}
              />
            </section>
          )}
        </form>
        <aside aria-label={t("templates.preview")} className="flex flex-col gap-3 border-line-soft bg-subtle/50 px-5 py-4 lg:border-s">
          <div className="flex items-center justify-between gap-2">
            <h3 className="eyebrow m-0">{t("templates.preview")}</h3>
            <Segmented
              size="sm"
              label={t("templates.sample")}
              value={sample}
              onChange={setSample}
              items={[
                { key: "full", label: t("templates.sampleFull") },
                { key: "gaps", label: t("templates.sampleGaps") },
              ]}
            />
          </div>
          <div className="rounded-card border border-hairline bg-panel p-4 shadow-raise">
            {previewSubject && (
              <p className="m-0 mb-3 border-b border-line-soft pb-2 text-[13.5px] font-semibold" dir="auto">
                <Marked text={previewSubject.text} />
              </p>
            )}
            {previewBody ? (
              <p className="m-0 whitespace-pre-wrap text-[13px] leading-5 text-ink-2" dir="auto">
                <Marked text={previewBody.text} />
              </p>
            ) : (
              <p className="m-0 text-[13px] text-ink-4">{t("templates.previewEmpty")}</p>
            )}
          </div>
          {previewBody && previewBody.missing.length > 0 && (
            <p className="m-0 text-[12px] text-warn-ink">{t("templates.previewMissing", { fields: previewBody.missing.join(", ") })}</p>
          )}
          <p className="m-0 text-[11.5px] text-ink-4">{t("templates.previewNote")}</p>
          {template && (
            <div className="flex flex-col gap-2 rounded-card border border-hairline bg-panel p-3">
              <RecordPicker label={t("templates.realRecord")} value={record} onChange={setRecord} types={template.subject_type ? [template.subject_type] : undefined} hint={t("templates.realRecordHint")} />
              {real.data && (
                <div className="rounded-control bg-subtle p-3" dir="auto">
                  {real.data.subject && (
                    <p className="m-0 mb-1 text-[13px] font-semibold text-ink">
                      <Marked text={real.data.subject} />
                    </p>
                  )}
                  <p className="m-0 whitespace-pre-wrap text-[13px] leading-5 text-ink-2">
                    <Marked text={real.data.body} />
                  </p>
                </div>
              )}
              {real.error ? <p className="m-0 text-[12.5px] text-block-ink">{errorText(real.error)}</p> : null}
            </div>
          )}
        </aside>
      </div>
    </Drawer>
  );
}

/** Rendered text with `[missing: …]` markers highlighted. */
function Marked({ text }: { text: string }) {
  const parts = text.split(/(\[missing: [a-z_.]+\])/g);
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith("[missing:") ? (
          <mark key={i} className="mono rounded-[3px] bg-warn-tint px-1 text-[12px] text-warn-ink">
            {p}
          </mark>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}
