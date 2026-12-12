"use client";

// SET-02 Signatories: who signs documents, one default.
import { useState } from "react";
import type { SignatoryIn, Tenant } from "@/lib/api/workspace";
import { useMembers } from "@/lib/api/members/hooks";
import { Button, Drawer, Select, TextInput } from "@/components/ui";
import { IconPlus, IconTrash } from "@/components/ui/icons";
import { useErrorText } from "@/lib/i18n/errors";
import { cn } from "@/lib/cn";
import { DrawerBody, useSettingsT } from "../kit";
import { SigningCertificateSection } from "./signing-certificate";

export function SignatoriesDrawer({ open, onClose, tenant, onSave }: { open: boolean; onClose: () => void; tenant: Tenant; onSave: (list: SignatoryIn[]) => Promise<unknown> }) {
  const { t } = useSettingsT();
  return (
    <Drawer open={open} onClose={onClose} title={t("company.editSignatories")} description={t("company.signatoriesMeta")} size="md">
      {open && (
        <DrawerBody>
          <Editor tenant={tenant} onSave={onSave} onClose={onClose} />
        </DrawerBody>
      )}
    </Drawer>
  );
}

function Editor({ tenant, onSave, onClose }: { tenant: Tenant; onSave: (list: SignatoryIn[]) => Promise<unknown>; onClose: () => void }) {
  const { t } = useSettingsT();
  const members = useMembers();
  const errorText = useErrorText();
  const [rows, setRows] = useState<SignatoryIn[]>(() =>
    (tenant.signatories ?? []).map((s) => ({
      id: s.id,
      name: s.name,
      designation: s.designation,
      is_default: s.is_default,
      membership_id: s.membership_id ?? null,
    })),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);

  const set = (i: number, patch: Partial<SignatoryIn>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : patch.is_default ? { ...x, is_default: false } : x)));
  const add = () =>
    setRows((r) => [
      ...r,
      {
        name: "",
        designation: "",
        is_default: r.length === 0,
        membership_id: null,
      },
    ]);
  const remove = (i: number) =>
    setRows((r) => {
      const next = r.filter((_, j) => j !== i);
      if (next.length && !next.some((x) => x.is_default)) next[0] = { ...next[0], is_default: true };
      return next;
    });

  const problem = rows.some((r) => !r.name.trim() || !r.designation.trim())
    ? t("company.errors.signatoryFields")
    : rows.length && rows.filter((r) => r.is_default).length !== 1
      ? t("company.errors.signatoryDefault")
      : null;
  const memberOptions = [{ value: "", label: t("company.notLinked") }, ...(members.data ?? []).filter((m) => m.status === "active").map((m) => ({ value: m.membership_id, label: m.full_name }))];

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setTried(true);
        if (problem) return;
        setBusy(true);
        setError(null);
        try {
          await onSave(
            rows.map((r) => ({
              ...r,
              name: r.name.trim(),
              designation: r.designation.trim(),
            })),
          );
          onClose();
        } catch (err) {
          setError(errorText(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <p className="m-0 text-[13px] leading-5 text-ink-3">{t("company.signatoriesHelp")}</p>
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {rows.map((r, i) => (
          <li key={r.id ?? `new-${i}`} className={cn("rounded-card border bg-panel p-3", r.is_default ? "border-action/40" : "border-hairline")}>
            <div className="grid gap-3 sm:grid-cols-2">
              <TextInput
                label={t("company.fields.signatoryName")}
                value={r.name}
                onChange={(v) => set(i, { name: v })}
                error={
                  tried && !r.name.trim()
                    ? t("company.errors.required", {
                        field: t("company.fields.signatoryName"),
                      })
                    : null
                }
                autoComplete="name"
              />
              <TextInput
                label={t("company.fields.designation")}
                value={r.designation}
                onChange={(v) => set(i, { designation: v })}
                error={
                  tried && !r.designation.trim()
                    ? t("company.errors.required", {
                        field: t("company.fields.designation"),
                      })
                    : null
                }
                placeholder={t("company.designationPlaceholder")}
              />
              <Select
                label={t("company.fields.linkedMember")}
                value={r.membership_id ?? ""}
                onChange={(v) => set(i, { membership_id: v || null })}
                options={memberOptions}
                hint={t("company.help.linkedMember")}
              />
              <div className="flex items-end justify-between gap-2">
                <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-[13px] text-ink-2 md:min-h-9">
                  <input type="radio" name="default-signatory" checked={r.is_default} onChange={() => set(i, { is_default: true })} className="size-4 accent-[var(--color-action)]" />
                  {t("company.defaultSignatory")}
                </label>
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<IconTrash size={13} />}
                  onClick={() => remove(i)}
                  aria-label={t("company.removeSignatory", {
                    name: r.name || t("company.thisSignatory"),
                  })}
                >
                  {t("common.remove")}
                </Button>
              </div>
            </div>
            <div className="mt-3">
              <SigningCertificateSection signatoryId={r.id} name={r.name || t("company.thisSignatory")} />
            </div>
          </li>
        ))}
      </ul>
      <Button variant="dashed" icon={<IconPlus size={13} />} onClick={add} className="self-start">
        {t("company.addSignatory")}
      </Button>
      {(tried && problem) || error ? (
        <p role="alert" className="m-0 text-[12.5px] text-block-ink">
          {error ?? problem}
        </p>
      ) : null}
      <div className="sticky bottom-0 -mx-1 flex justify-end gap-2 bg-panel/90 px-1 py-3 backdrop-blur">
        <Button variant="secondary" onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" variant="primary" loading={busy}>
          {t("company.saveSignatories")}
        </Button>
      </div>
    </form>
  );
}
