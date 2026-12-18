"use client";

/**
 * Report header actions: export (XLSX / CSV / PDF as a job, "Columns as shown, filters applied", disabled with
 * the reason when a PDF can't hold it) and saved report views (open, save, save changes, save as, rename, delete
 * with the schedules and dashboards that still use it).
 */
import { useState } from "react";
import { useShortcut } from "@/components/shell/shortcuts";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DropdownMenu,
  ConfirmDialog,
  type MenuEntry,
} from "@/components/ui/overlay";
import { RadioGroup } from "@/components/ui/choice";
import { TextInput } from "@/components/ui/text-input";
import { useToast } from "@/components/ui/toast";
import {
  IconBookmark,
  IconChevronDown,
  IconDownload,
  IconEdit,
  IconTrash,
} from "@/components/ui/icons";
import { DependentsList } from "@/components/patterns";
import { ApiError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { downloadExport } from "@/components/patterns";
import {
  exportFileName,
  exportGuard,
  type ReportDefinition,
  type ReportExportFormat,
  type ReportQuery,
  type ReportView,
  type ReportViewState,
} from "@/lib/api/reports";
import {
  useCreateReportView,
  useDeleteReportView,
  useReportExport,
  useUpdateReportView,
} from "@/lib/api/reports/hooks";
import { useDialogFocus, useReportsT } from "./context";

/* ------------------------------------------------------------------ export */

export function ExportMenu({
  def,
  query,
  columns,
  rowCount,
  viewId,
  asOf,
  title,
  triggerRef,
  className,
  size = "md",
}: {
  def: ReportDefinition;
  query: Omit<ReportQuery, "cursor" | "limit">;
  columns: string[];
  rowCount: number | null;
  viewId: string | null;
  asOf: string | null;
  title: string;
  triggerRef?: React.Ref<HTMLButtonElement>;
  className?: string;
  size?: "sm" | "md";
}) {
  const { tl } = useReportsT();
  const toast = useToast();
  const start = useReportExport();
  const [busy, setBusy] = useState(false);
  const run = (format: ReportExportFormat) => {
    setBusy(true);
    void start(
      { report: def.key, format, query, columns, saved_view_id: viewId },
      {
        onQueued: () =>
          // Short-lived: the "ready" toast with the download follows.
          toast(tl("export.preparing", { name: title }), {
            tone: "info",
            duration: 2500,
          }),
        onReady: (job) => {
          setBusy(false);
          const file = {
            ...job,
            file_name:
              job.file_name ??
              exportFileName(
                def.key,
                format,
                asOf ?? new Date().toISOString().slice(0, 10),
              ),
          };
          toast(tl("export.ready", { name: title }), {
            tone: "ok",
            action: {
              label: tl("export.download"),
              onClick: () => void downloadExport(file as never).catch(() => toast(tl("export.failed"), { tone: "block" })),
            },
            duration: 12_000,
          });
        },
        onFailed: (msg) => {
          setBusy(false);
          toast(msg || tl("export.failed"), {
            tone: "block",
            action: {
              label: tl("viewer.tryAgain"),
              onClick: () => run(format),
            },
          });
        },
      },
    );
  };
  const items: MenuEntry[] = [
    { kind: "label", key: "scope", label: tl("export.scope") },
    ...(["xlsx", "csv", "pdf"] as const).map((f): MenuEntry => {
      const g = exportGuard(def, f, rowCount ?? 0, columns.length);
      return {
        key: f,
        label: tl(`export.format.${f}`),
        disabled: !g.ok,
        hint: g.ok ? f.toUpperCase() : tl(`export.short.${g.reason}`),
        onSelect: () => run(f),
      };
    }),
  ];
  const reasons = (["xlsx", "csv", "pdf"] as const)
    .map((f) => ({ f, g: exportGuard(def, f, rowCount ?? 0, columns.length) }))
    .filter((x) => !x.g.ok && def.formats.includes(x.f));
  return (
    <DropdownMenu
      label={tl("export.action")}
      items={[
        ...items,
        ...(reasons.length
          ? [
              { kind: "separator", key: "sep" } as MenuEntry,
              ...reasons.map((r): MenuEntry => ({
                kind: "label",
                key: `why-${r.f}`,
                label: (
                  <span className="block max-w-[260px] whitespace-normal font-normal normal-case tracking-normal text-ink-4">
                    {!r.g.ok ? tl(`export.errors.${r.g.reason}`) : ""}
                  </span>
                ),
              })),
            ]
          : []),
      ]}
      trigger={
        <Button
          ref={triggerRef}
          variant="primary"
          size={size}
          icon={<IconDownload size={14} />}
          iconEnd={<IconChevronDown size={12} />}
          loading={busy}
          className={className}
          aria-keyshortcuts="e"
        >
          {tl("export.action")}
        </Button>
      }
    />
  );
}

/* ------------------------------------------------------------------ saved views */

function SaveViewDialog({
  open,
  onClose,
  initialName,
  mode,
  onSave,
  busy,
  error,
}: {
  open: boolean;
  onClose: () => void;
  initialName: string;
  mode: "create" | "rename";
  onSave: (name: string, scope: "user" | "team") => void;
  busy: boolean;
  error: string | null;
}) {
  const { tl } = useReportsT();
  const [name, setName] = useState(initialName);
  const [scope, setScope] = useState<"user" | "team">("user");
  const [touched, setTouched] = useState(false);
  const focusRef = useDialogFocus<HTMLFormElement>(open);
  const [seen, setSeen] = useState(open);
  if (seen !== open) {
    setSeen(open);
    if (open) {
      setName(initialName);
      setTouched(false);
    }
  }
  const nameError = touched && !name.trim() ? tl("views.nameRequired") : null;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      dismissible={!busy}
      size="sm"
      title={mode === "create" ? tl("views.saveTitle") : tl("views.rename")}
      description={mode === "create" ? tl("views.saveHelp") : undefined}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            {tl("views.cancel")}
          </Button>
          <Button
            variant="primary"
            loading={busy}
            onClick={() => {
              setTouched(true);
              if (name.trim()) onSave(name.trim(), scope);
            }}
          >
            {mode === "create" ? tl("views.save") : tl("views.rename")}
          </Button>
        </>
      }
    >
      <form
        ref={focusRef}
        noValidate
        className="flex flex-col gap-4 px-5 py-4"
        onSubmit={(e) => {
          e.preventDefault();
          setTouched(true);
          if (name.trim()) onSave(name.trim(), scope);
        }}
      >
        <TextInput
          label={tl("views.name")}
          value={name}
          onChange={setName}
          required
          autoFocus
          maxLength={80}
          error={nameError ?? error ?? undefined}
        />
        {mode === "create" && (
          <div className="flex flex-col gap-2">
            <span className="text-[13px] font-medium text-ink-2">
              {tl("views.who")}
            </span>
            <RadioGroup
              label={tl("views.who")}
              value={scope}
              onChange={(v) => setScope(v)}
              options={[
                { value: "user", label: tl("views.scope.user") },
                { value: "team", label: tl("views.scope.team") },
              ]}
            />
          </div>
        )}
      </form>
    </Dialog>
  );
}

export interface ViewsMenuProps {
  def: ReportDefinition;
  views: ReportView[];
  current: ReportView | null;
  state: ReportViewState;
  dirty: boolean;
  onOpen: (view: ReportView | null) => void;
  onSaved: (view: ReportView) => void;
  userId: string | null;
  canManageTeam: boolean;
}

export function ViewsMenu({
  def,
  views,
  current,
  state,
  dirty,
  onOpen,
  onSaved,
  userId,
  canManageTeam,
}: ViewsMenuProps) {
  const { tl } = useReportsT();
  const toast = useToast();
  const errorText = useErrorText();
  /** A team view is checked against the least-privileged role: amount and cost columns are refused. */
  const viewSaveError = (e: unknown, scope: string) =>
    scope === "team" && e instanceof ApiError && e.status === 422 && (e.code === "unknown_sort" || e.code === "unknown_column")
      ? tl("views.teamRestricted")
      : errorText(e);
  const create = useCreateReportView(def.key);
  const update = useUpdateReportView(def.key);
  const remove = useDeleteReportView(def.key);
  const [dialog, setDialog] = useState<"create" | "rename" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<ReportView | null>(null);
  const [blocked, setBlocked] = useState<ApiError | null>(null);

  // "S": save changes to the open view, or save a new one.
  useShortcut({
    id: "reports-save",
    keys: "s",
    group: "lists",
    label: tl("shortcuts.save"),
    run: (e) => {
      e.preventDefault();
      if (current && dirty && canEdit(current)) saveChanges();
      else setDialog("create");
    },
  });

  function canEdit(v: ReportView) {
    return v.scope === "user"
      ? true
      : canManageTeam || v.owner_user_id === userId;
  }

  function saveChanges() {
    if (!current) return;
    update.mutate(
      { view: current, state },
      {
        onSuccess: (v) => {
          toast(tl("views.saved"), { tone: "ok" });
          onSaved(v);
        },
        onError: (e) => toast(viewSaveError(e, current.scope), { tone: "block" }),
      },
    );
  }

  const items: MenuEntry[] = [
    { kind: "label", key: "l", label: tl("views.title") },
    {
      key: "__default",
      label: tl("views.default"),
      onSelect: () => onOpen(null),
      hint: !current ? "✓" : undefined,
    },
    ...views.map((v): MenuEntry => ({
      key: v.id,
      label: v.name,
      hint:
        v.id === current?.id
          ? "✓"
          : v.scope === "team"
            ? tl("views.teamShort")
            : undefined,
      onSelect: () => onOpen(v),
    })),
    { kind: "separator", key: "s1" },
    ...(current && dirty && canEdit(current)
      ? [
          {
            key: "save-changes",
            label: tl("views.saveChanges"),
            onSelect: saveChanges,
            shortcut: "s",
          } as MenuEntry,
        ]
      : []),
    {
      key: "save-as",
      label: current ? tl("views.saveAs") : tl("views.save"),
      icon: <IconBookmark size={14} />,
      onSelect: () => setDialog("create"),
      shortcut: current && dirty ? undefined : "s",
    },
    ...(current && canEdit(current)
      ? [
          {
            key: "rename",
            label: tl("views.rename"),
            icon: <IconEdit size={14} />,
            onSelect: () => setDialog("rename"),
          } as MenuEntry,
          {
            key: "delete",
            label: tl("views.delete"),
            icon: <IconTrash size={14} />,
            tone: "danger",
            onSelect: () => setDeleting(current),
          } as MenuEntry,
        ]
      : []),
  ];

  return (
    <>
      <DropdownMenu
        label={tl("views.title")}
        items={items}
        align="start"
        trigger={
          <Button
            size="sm"
            variant="ghost"
            iconEnd={<IconChevronDown size={12} />}
            className="max-w-[260px]"
            aria-label={tl("views.menuLabel", {
              name: current?.name ?? tl("views.default"),
            })}
          >
            <IconBookmark size={14} />
            <span className="truncate">
              {current?.name ?? tl("views.default")}
            </span>
            {dirty && current && (
              <span className="text-[11.5px] font-normal text-warn-ink">
                · {tl("views.unsaved")}
              </span>
            )}
          </Button>
        }
      />
      <SaveViewDialog
        open={dialog !== null}
        mode={dialog ?? "create"}
        initialName={dialog === "rename" ? (current?.name ?? "") : ""}
        busy={create.isPending || update.isPending}
        error={error}
        onClose={() => {
          setDialog(null);
          setError(null);
        }}
        onSave={(name, scope) => {
          setError(null);
          if (dialog === "rename" && current) {
            update.mutate(
              { view: current, name },
              {
                onSuccess: (v) => {
                  setDialog(null);
                  onSaved(v);
                },
                onError: (e) => setError(viewSaveError(e, current.scope)),
              },
            );
            return;
          }
          create.mutate(
            { name, scope: scope === "team" ? "team" : "user", state },
            {
              onSuccess: (v) => {
                setDialog(null);
                toast(tl("views.saved"), { tone: "ok" });
                onSaved(v);
              },
              onError: (e) =>
                setError(
                  e instanceof ApiError && e.fieldErrors.name
                    ? e.fieldErrors.name
                    : viewSaveError(e, scope === "team" ? "team" : "user"),
                ),
            },
          );
        }}
      />
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title={tl("views.deleteConfirm", { name: deleting?.name ?? "" })}
        confirmLabel={tl("views.delete")}
        tone="danger"
        busy={remove.isPending}
        onConfirm={() => {
          const v = deleting!;
          remove.mutate(v.id, {
            onSuccess: () => {
              setDeleting(null);
              toast(tl("views.deleted"), { tone: "ok" });
              onOpen(null);
            },
            onError: (e) => {
              setDeleting(null);
              if (e instanceof ApiError && e.kind === "has_dependents")
                setBlocked(e);
              else toast(errorText(e), { tone: "block" });
            },
          });
        }}
      >
        {tl("views.deleteHelp")}
      </ConfirmDialog>
      <Dialog
        open={!!blocked}
        onClose={() => setBlocked(null)}
        size="sm"
        title={tl("views.inUseTitle")}
        description={tl("views.inUse")}
        footer={
          <Button variant="primary" onClick={() => setBlocked(null)}>
            {tl("views.gotIt")}
          </Button>
        }
      >
        {blocked && (
          <div className="px-5 py-4">
            <DependentsList
              dependents={blocked.dependents}
              hrefOf={(d) =>
                d.subject_type === "report_schedule"
                  ? "/reports/schedules"
                  : d.subject_type === "dashboard"
                    ? "/dashboards"
                    : undefined
              }
            />
          </div>
        )}
      </Dialog>
    </>
  );
}
