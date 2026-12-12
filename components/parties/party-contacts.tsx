"use client";

// PTY-03b Contacts — the people at this party and how to reach them (one primary), and PTY-04 Contact (add/edit).
import { useMemo, useState } from "react";
import { Avatar, Button, DropdownMenu, EmptyState, IconButton, PhoneInput, Skeleton, useToast } from "@/components/ui";
import { IconMail, IconMore, IconPhone, IconChat, IconPlus } from "@/components/ui/icons";
import { ErrorPanel, type FieldSpec, type FormValues } from "@/components/patterns";
import { useErrorText } from "@/lib/i18n/errors";
import { usePermission } from "@/lib/permissions";
import { useAddContact, useArchiveContact, useContacts, useRestoreContact, useUpdateContact, type Channel, type Contact, type ContactCreate, type PartyDetail } from "@/lib/api/parties";
import { sortContacts, validateContact } from "@/lib/api/parties/logic";
import { FormDraftButton } from "@/components/ai";
import { useDraftOutcome } from "@/lib/api/ai-drafts/form-drafts";
import { applyContactDraft } from "./draft-adapters";
import { FormDrawer, issuesToErrors, languageName, languageOptions, orNull, Section, usePartiesT } from "./shared";

const CHANNELS: Channel[] = ["email", "whatsapp", "phone", "portal"];

export function PartyContacts({ party, readOnly }: { party: PartyDetail; readOnly: boolean }) {
  const t = usePartiesT();
  const toast = useToast();
  const errorText = useErrorText();
  const contacts = useContacts(party.id);
  const update = useUpdateContact(party.id);
  const archive = useArchiveContact(party.id);
  const restore = useRestoreContact(party.id);
  const canRestore = usePermission("records:archived");
  const [editing, setEditing] = useState<Contact | "new" | null>(null);
  const list = useMemo(() => sortContacts(contacts.data ?? []), [contacts.data]);

  const makePrimary = (c: Contact) =>
    update.mutate(
      { contactId: c.id, patch: { is_primary: true } },
      { onSuccess: () => toast(t("contacts.madePrimary", { name: c.name }), { tone: "ok" }), onError: (e) => toast(errorText(e), { tone: "block" }) },
    );
  const remove = (c: Contact) =>
    archive.mutate(c.id, {
      onSuccess: () =>
        toast(t("contacts.archived", { name: c.name }), {
          undo: canRestore ? () => restore.mutate(c.id, { onError: (e) => toast(errorText(e), { tone: "block" }) }) : undefined,
        }),
      onError: (e) => toast(errorText(e), { tone: "block" }),
    });

  return (
    <Section
      title={t("tabs.contacts")}
      count={list.length || null}
      description={t("contacts.description")}
      actions={
        !readOnly && (
          <Button size="sm" variant="secondary" icon={<IconPlus size={14} />} onClick={() => setEditing("new")}>
            {t("contacts.add")}
          </Button>
        )
      }
    >
      {contacts.isLoading ? (
        <div className="grid gap-3 p-4 md:grid-cols-2 md:p-5">
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
      ) : contacts.error ? (
        <div className="p-4">
          <ErrorPanel error={contacts.error} onRetry={() => void contacts.refetch()} compact />
        </div>
      ) : list.length === 0 ? (
        <EmptyState compact drawing="people" title={t("contacts.emptyTitle")} action={!readOnly ? <Button size="sm" onClick={() => setEditing("new")}>{t("contacts.add")}</Button> : undefined}>
          {t("contacts.emptyBody")}
        </EmptyState>
      ) : (
        <ul className="m-0 grid list-none gap-3 p-4 md:grid-cols-2 md:p-5 2xl:grid-cols-3" aria-label={t("tabs.contacts")}>
          {list.map((c) => (
            <li key={c.id} className="flex min-w-0 flex-col gap-3 rounded-card border border-hairline bg-panel p-3.5 transition-shadow hover:shadow-raise" aria-label={c.name}>
              <div className="flex items-start gap-3">
                <Avatar name={c.name} size="md" outside />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-[14px] font-medium text-ink" dir="auto">
                      {c.name}
                    </span>
                    {c.is_primary && <span className="shrink-0 rounded-full border border-action-line bg-action-tint px-2 py-px text-[11px] font-semibold text-ink-2">{t("contacts.primary")}</span>}
                  </span>
                  <span className="truncate text-[12.5px] text-ink-4">{[c.title, c.language ? languageName(c.language) : null].filter(Boolean).join(" · ") || t("contacts.noTitle")}</span>
                </div>
                {!readOnly && (
                  <DropdownMenu
                    label={t("contacts.actionsFor", { name: c.name })}
                    trigger={<IconButton label={t("contacts.actionsFor", { name: c.name })} icon={<IconMore size={16} />} size="sm" noTooltip className="max-md:size-11" />}
                    items={[
                      { key: "edit", label: t("actions.edit"), onSelect: () => setEditing(c) },
                      { key: "primary", label: t("contacts.makePrimary"), onSelect: () => makePrimary(c), disabled: c.is_primary },
                      { kind: "separator", key: "s" },
                      { key: "archive", label: t("contacts.archive"), tone: "danger", onSelect: () => remove(c) },
                    ]}
                  />
                )}
              </div>
              <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[13px]">
                {c.email && (
                  <ChannelLine icon={<IconMail size={14} />} preferred={c.preferred_channel === "email"} label={t("channels.email")}>
                    <a href={`mailto:${c.email}`} className="block min-h-6 truncate leading-6 text-action hover:underline max-md:py-2.5">
                      {c.email}
                    </a>
                  </ChannelLine>
                )}
                {c.phone && (
                  <ChannelLine icon={<IconPhone size={14} />} preferred={c.preferred_channel === "phone"} label={t("channels.phone")}>
                    <a href={`tel:${c.phone}`} className="mono inline-flex min-h-6 items-center text-ink-2 max-md:min-h-11" dir="ltr">
                      {c.phone}
                    </a>
                  </ChannelLine>
                )}
                {c.whatsapp && (
                  <ChannelLine icon={<IconChat size={14} />} preferred={c.preferred_channel === "whatsapp"} label={t("channels.whatsapp")}>
                    <span className="mono inline-flex min-h-6 items-center text-ink-2" dir="ltr">
                      {c.whatsapp}
                    </span>
                  </ChannelLine>
                )}
              </ul>
            </li>
          ))}
        </ul>
      )}
      <ContactDrawer party={party} contact={editing === "new" ? null : editing} open={editing !== null} onClose={() => setEditing(null)} />
    </Section>
  );
}

function ChannelLine({ icon, preferred, label, children }: { icon: React.ReactNode; preferred: boolean; label: string; children: React.ReactNode }) {
  const t = usePartiesT();
  return (
    <li className="flex min-w-0 items-center gap-2">
      <span className="shrink-0 text-ink-4" aria-label={label} role="img">
        {icon}
      </span>
      <span className="flex min-w-0 flex-1 items-center gap-2">{children}</span>
      {preferred && <span className="shrink-0 text-[11.5px] font-medium text-ok-ink">{t("contacts.preferred")}</span>}
    </li>
  );
}

/** PTY-04 Contact — add or edit; E.164 phones with the party's country as the default code. */
export function ContactDrawer({ party, contact, open, onClose }: { party: PartyDetail; contact: Contact | null; open: boolean; onClose: () => void }) {
  const t = usePartiesT();
  const toast = useToast();
  const add = useAddContact(party.id);
  const update = useUpdateContact(party.id);
  const outcome = useDraftOutcome();
  const fields = useMemo<FieldSpec[]>(
    () => [
      { name: "name", label: t("contacts.fields.name"), type: "text", required: true, autoComplete: "name", maxLength: 200 },
      { name: "title", label: t("contacts.fields.title"), type: "text", maxLength: 120, placeholder: t("contacts.fields.titleHint") },
      { name: "email", label: t("contacts.fields.email"), type: "email", autoComplete: "email", span: 2 },
      { name: "phone", label: t("contacts.fields.phone"), type: "custom", render: (p) => <PhoneInput id={p.id} value={p.value} invalid={p.invalid} disabled={p.disabled} defaultCountry={party.country} onChange={p.onChange} /> },
      { name: "whatsapp", label: t("contacts.fields.whatsapp"), type: "custom", render: (p) => <PhoneInput id={p.id} value={p.value} invalid={p.invalid} disabled={p.disabled} defaultCountry={party.country} onChange={p.onChange} /> },
      { name: "preferred_channel", label: t("contacts.fields.channel"), type: "select", options: CHANNELS.map((c) => ({ value: c, label: t(`channels.${c}`) })) },
      { name: "language", label: t("contacts.fields.language"), type: "select", options: languageOptions(contact?.language ?? party.language) },
      { name: "notes", label: t("contacts.fields.notes"), type: "textarea", span: 2, maxLength: 1000 },
      { name: "is_primary", label: t("contacts.fields.primary"), type: "checkbox", span: 2 },
    ],
    [t, party.country, party.language, contact?.language],
  );
  const initial = useMemo<FormValues>(
    () =>
      contact
        ? { name: contact.name, title: contact.title ?? "", email: contact.email ?? "", phone: contact.phone ?? "", whatsapp: contact.whatsapp ?? "", preferred_channel: contact.preferred_channel ?? "", language: contact.language ?? "", notes: contact.notes ?? "", is_primary: contact.is_primary }
        : { language: party.language ?? "", is_primary: party.contacts.length === 0 },
    [contact, party.language, party.contacts.length],
  );
  const body = (v: FormValues): ContactCreate => ({
    name: String(v.name ?? ""),
    title: orNull(v.title),
    email: orNull(v.email),
    phone: orNull(v.phone),
    whatsapp: orNull(v.whatsapp),
    preferred_channel: orNull(v.preferred_channel) as Channel | null,
    language: orNull(v.language),
    notes: orNull(v.notes),
    is_primary: v.is_primary === true,
  });
  return (
    <FormDrawer
      open={open}
      onClose={() => {
        outcome.discarded();
        onClose();
      }}
      screen="PTY-04"
      title={contact ? t("contacts.editTitle", { name: contact.name }) : t("contacts.addTitle")}
      description={t("contacts.drawerDescription", { party: party.display_name ?? party.legal_name })}
      fields={fields}
      initial={initial}
      submitLabel={contact ? t("form.saveChanges") : t("contacts.add")}
      anotherLabel={contact ? undefined : t("contacts.addAnother")}
      intro={(form) => (
        <div className="flex justify-end">
          <FormDraftButton kind="contact" size="sm" subject={{ type: "party", id: party.id }} outcome={outcome} current={() => ({ ...body(form.values) })} apply={(picked) => applyContactDraft(form, picked)} />
        </div>
      )}
      check={(v) => {
        const r = validateContact(body(v));
        return issuesToErrors(r.issues, (i) => t(`contacts.issues.${i.code}`));
      }}
      onSubmit={async (v) => {
        const r = validateContact(body(v));
        if (contact) {
          await update.mutateAsync({ contactId: contact.id, patch: r.value });
          outcome.saved(r.value);
          toast(t("contacts.saved", { name: r.value.name }), { tone: "ok" });
        } else {
          await add.mutateAsync(r.value);
          outcome.saved(r.value);
          toast(t("contacts.added", { name: r.value.name }), { tone: "ok" });
        }
      }}
    />
  );
}
