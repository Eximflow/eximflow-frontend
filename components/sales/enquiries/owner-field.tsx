"use client";

// The enquiry owner (the member who handles it): a member picker with "Unassigned", used by the New enquiry
// dialog (ENQ-02) and the record (ENQ-03). Read-only it shows the name as plain text.
import { useMemo } from "react";
import { Select } from "@/components/ui";
import { useMe } from "@/lib/api/me";
import { useMembers } from "@/lib/api/reference";
import { ownerState } from "@/lib/api/enquiries";
import { useSalesT } from "../shared";

export function OwnerField({
  value,
  currentName,
  onChange,
  readOnly,
  disabled,
  loading,
  error,
  hint,
  className,
}: {
  /** The owner's user id; null = Unassigned. */
  value: string | null;
  /** The name the API sent for the current owner (null once they left the workspace). */
  currentName?: string | null;
  onChange: (userId: string | null) => void;
  readOnly?: boolean;
  disabled?: boolean;
  /** Still finding out who "me" is: show the common loading text and disable the field instead of claiming Unassigned. */
  loading?: boolean;
  error?: string | null;
  hint?: string;
  className?: string;
}) {
  const t = useSalesT();
  const members = useMembers();
  const me = useMe().data;
  const options = useMemo(() => {
    const active = (members.data ?? []).filter((m) => m.status === "active").map((m) => ({ value: m.user_id, label: m.full_name }));
    const known = !value || active.some((o) => o.value === value);
    // Not in the list (still loading, or the person left): the name we were given, or the signed-in person's own.
    const name = currentName ?? (value && value === me?.user_id ? me.full_name : null) ?? t("enquiry.owner.former");
    return [{ value: "", label: t("enquiry.owner.unassigned") }, ...active, ...(known ? [] : [{ value: value as string, label: name }])];
  }, [members.data, value, currentName, me, t]);

  if (readOnly) {
    const s = ownerState({ owner_user_id: value, owner_name: currentName });
    return (
      <div className={className}>
        <div className="text-[12.5px] font-medium text-ink-3">{t("enquiry.owner.label")}</div>
        <div className={s.kind === "member" ? "text-[13.5px] text-ink" : "text-[13.5px] text-ink-4"}>{s.kind === "member" ? s.name : s.kind === "former" ? t("enquiry.owner.former") : t("enquiry.owner.unassigned")}</div>
      </div>
    );
  }
  return <Select className={className} label={t("enquiry.owner.label")} value={loading ? "" : (value ?? "")} onChange={(v) => onChange(v || null)} options={loading ? [] : options} placeholder={loading ? t("common.loading") : undefined} disabled={disabled || loading} error={error} hint={hint} />;
}
