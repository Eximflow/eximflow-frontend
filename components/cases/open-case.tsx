"use client";

// CAS-03 "Open a case" in an inbox conversation (category, priority, subject), and the case link once it exists.
import Link from "next/link";
import { useState } from "react";
import { useErrorText } from "@/lib/i18n/errors";
import { usePermission } from "@/lib/permissions";
import { Button, Dialog, Select, TextInput, Tooltip, useToast } from "@/components/ui";
import { IconInbox } from "@/components/ui/icons";
import { CASE_CATEGORIES, CASE_PRIORITIES, type CaseCategory, type CasePriority } from "@/lib/api/cases";
import { useCaseForThread, useCreateCaseFromThread } from "@/lib/api/cases/hooks";
import { ApiError } from "@/lib/api/core";
import { caseHref, useCasesT } from "./shared";

export interface ThreadForCase {
  id: string;
  subject: string | null;
  party_id: string | null;
}

/**
 * The thread's case: a link "Case CASE-26-0001" when one exists, otherwise an "Open a case" button for people who
 * can write. Opening a second time (409 `thread_already_has_case`) shows the existing case.
 */
export function ThreadCaseAction({ thread }: { thread: ThreadForCase }) {
  const { c } = useCasesT();
  const canWrite = usePermission("trade:write");
  const canRead = usePermission("trade:read");
  const existing = useCaseForThread(thread.id, thread.party_id, { enabled: canRead });
  const [open, setOpen] = useState(false);
  if (!canRead || (existing.isPending && existing.fetchStatus !== "idle")) return null;
  const found = existing.data;
  if (found) {
    return (
      <Link
        href={caseHref(found)}
        aria-label={c("open.chipLabel", { ref: found.ref })}
        className="mono inline-flex h-7 items-center gap-1.5 rounded-[6px] border border-line bg-subtle px-2 text-[12px] text-action hover:text-action-hover max-md:h-11 pointer-coarse:h-11"
      >
        <IconInbox size={12} />
        {c("open.chip", { ref: found.ref })}
      </Link>
    );
  }
  if (!canWrite) return null;
  const blocked = !thread.party_id;
  return (
    <>
      <Tooltip content={blocked ? c("open.blocked") : null}>
        <span className="inline-flex">
          <Button size="sm" variant="secondary" icon={<IconInbox size={13} />} onClick={() => setOpen(true)} disabled={blocked}>
            {c("open.action")}
          </Button>
        </span>
      </Tooltip>
      {open && <OpenCaseDialog thread={thread} onClose={() => setOpen(false)} />}
    </>
  );
}

export function OpenCaseDialog({ thread, onClose }: { thread: ThreadForCase; onClose: () => void }) {
  const { t, c } = useCasesT();
  const toast = useToast();
  const errorText = useErrorText();
  const create = useCreateCaseFromThread();
  const [category, setCategory] = useState<CaseCategory>("documents");
  const [priority, setPriority] = useState<CasePriority>("normal");
  const [subject, setSubject] = useState(thread.subject ?? "");
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    setError(null);
    create.mutate(
      { threadId: thread.id, body: { category, priority, subject: subject.trim() || null } },
      {
        onSuccess: (made) => {
          toast(c("open.done", { ref: made.ref }), { tone: "ok" });
          onClose();
        },
        onError: (err) => {
          if (err instanceof ApiError && err.code === "thread_already_has_case") {
            // One case per conversation: the thread now shows the existing one.
            toast(c("open.existsGeneric"), { tone: "info" });
            onClose();
            return;
          }
          setError(errorText(err));
        },
      },
    );
  };

  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={c("open.title")}
      description={c("open.description")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={submit} loading={create.isPending}>
            {c("open.submit")}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4 px-5 py-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="grid grid-cols-2 gap-3">
          <Select label={c("open.category")} value={category} onChange={(v) => setCategory(v as CaseCategory)} options={CASE_CATEGORIES.map((k) => ({ value: k, label: c(`category.${k}`) }))} />
          <Select label={c("open.priority")} value={priority} onChange={(v) => setPriority(v as CasePriority)} options={CASE_PRIORITIES.map((k) => ({ value: k, label: c(`priority.${k}`) }))} />
        </div>
        <TextInput label={c("open.subject")} value={subject} onChange={setSubject} hint={c("open.subjectHint")} maxLength={200} />
        {error && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}
