"use client";

// SET-06 (Users) × SET-18: which legal entities a member works in. Used by the Users screen's "Entities" column
// and row action; everything about the control lives here so users-screen.tsx only wires it in.
import { useState, type ReactNode } from "react";
import { useEntities, useMemberEntities, usePutMemberEntities } from "@/lib/api/entities/hooks";
import { scopeCodes } from "@/lib/api/entities";
import type { Member } from "@/lib/api/members";
import { Button, Checkbox, Dialog, DialogFooter, RadioGroup } from "@/components/ui";
import type { TableColumn } from "@/components/patterns";
import { useHas, useRun } from "../kit";
import { useEntitiesT } from "./t";

type Scope = "all" | "some";

// One get_member_entities call per row: the API has no batch read, and react-query caches each by member.
function Scoped({ member }: { member: Member }) {
  const { t } = useEntitiesT();
  const entities = useEntities();
  const scope = useMemberEntities(member.membership_id);
  if (member.role === "owner") return <span className="text-ink-3">{t("member.all")}</span>;
  if (scope.isPending || entities.isPending) return <span className="text-ink-5">…</span>;
  if (scope.error) return <span className="text-ink-4">—</span>;
  const codes = scopeCodes(scope.data, entities.data?.items ?? []);
  return codes ? <span className="mono text-[12.5px] text-ink-2">{codes.join(", ")}</span> : <span className="text-ink-3">{t("member.all")}</span>;
}

/** The column, the row-action entry and the dialog for the Users screen. `shown` is false for a single-entity group. */
export function useMemberEntitiesBlock(canManage: boolean) {
  const { t } = useEntitiesT();
  const has = useHas();
  const list = useEntities();
  const [member, setMember] = useState<Member | null>(null);
  const shown = has("tenant:read") && (list.data?.items.length ?? 0) > 1;
  const column: TableColumn<Member> = {
    id: "entities",
    header: t("member.col"),
    value: (m) => m.full_name,
    width: 200,
    cell: (m) => <Scoped member={m} />,
  };
  const action = (m: Member) => (shown && canManage && m.role !== "owner" && m.status !== "disabled" ? [{ id: "entities", label: t("member.set"), hidden: false, onSelect: () => setMember(m) }] : []);
  const dialog: ReactNode = shown && canManage ? <MemberEntitiesDialog key={member?.membership_id ?? "none"} member={member} onClose={() => setMember(null)} /> : null;
  return { shown, column, action, dialog };
}

function MemberEntitiesDialog({ member, onClose }: { member: Member | null; onClose: () => void }) {
  const { t } = useEntitiesT();
  const list = useEntities();
  const scope = useMemberEntities(member?.membership_id);
  const put = usePutMemberEntities();
  const run = useRun();
  // What the person changed so far; until then the saved scope shows.
  const [edit, setEdit] = useState<{ mode: Scope; picked: string[] } | null>(null);
  const entities = list.data?.items ?? [];
  const loaded = scope.data;
  const mode: Scope = edit?.mode ?? (loaded?.restricted ? "some" : "all");
  const picked = edit?.picked ?? loaded?.entity_ids ?? [];
  const setMode = (m: Scope) => setEdit({ mode: m, picked });
  const toggle = (id: string, on: boolean) => setEdit({ mode, picked: on ? [...picked, id] : picked.filter((x) => x !== id) });
  const empty = mode === "some" && !picked.some((id) => entities.some((e) => e.id === id));
  const name = member?.full_name ?? "";
  return (
    <Dialog
      open={!!member}
      onClose={onClose}
      title={t("member.title", { name })}
      description={t("member.body")}
      footer={
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            {t("member.cancel")}
          </Button>
          <Button
            variant="primary"
            disabled={empty || !loaded}
            loading={put.isPending}
            onClick={async () => {
              const ok = await run(() => put.mutateAsync({ path: { member_id: member!.membership_id }, body: { entity_ids: mode === "all" ? [] : picked.filter((id) => entities.some((e) => e.id === id)) } }), { success: t("member.saved", { name }) });
              if (ok) onClose();
            }}
          >
            {t("member.save")}
          </Button>
        </DialogFooter>
      }
    >
      <div className="flex flex-col gap-3 px-5 py-4">
        <RadioGroup<Scope>
          label={t("member.scope")}
          value={mode}
          onChange={setMode}
          options={[
            { value: "all", label: t("member.optAll"), description: t("member.optAllHelp") },
            { value: "some", label: t("member.optSome"), description: t("member.optSomeHelp") },
          ]}
        />
        {mode === "some" && (
          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
            <legend className="sr-only">{t("member.pick")}</legend>
            {entities.map((e) => (
              <Checkbox key={e.id} checked={picked.includes(e.id)} onChange={(on) => toggle(e.id, on)} label={<span><span className="mono">{e.code}</span> <span className="text-ink-3">{e.legal_name}</span></span>} />
            ))}
            {empty && <p className="m-0 text-[12.5px] text-warn-ink">{t("member.pickOne")}</p>}
          </fieldset>
        )}
      </div>
    </Dialog>
  );
}
