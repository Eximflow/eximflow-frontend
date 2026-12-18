"use client";

// W-01 List page (plan §5.1): header (title, count, view tabs, primary action, more menu Import / Export /
// Archived), filter bar, saved views, and the body for the current view with loading / empty / error states.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { isTyping } from "../hooks";
import type { QueryValue } from "@/lib/api/core/config";
import { cn } from "@/lib/cn";
import { IconPlus } from "@/components/ui/icons";
import { ViewTabs, type ViewKey } from "@/components/views";
import type { ExportResource } from "@/lib/api/exports";
import { Menu, type MenuItem } from "../_adapters/menu";
import { ExportDialog, type ExportColumn } from "../export/export-dialog";
import { usePatternsT } from "../i18n";
import { IconArchive, IconDownload, IconMore } from "@/components/ui/icons";
import { useWorkspacePacks } from "../packs";
import { ErrorPanel, ListEmpty, ListPageSkeleton, type ActionLink } from "../states/states";
import { IconUpload } from "@/components/ui/icons";
import { clauseText, FilterBar, type GroupOption, type SortOption } from "./filter-bar";
import { SavedViewsMenu, useRememberedView } from "./saved-views";
import type { FilterField } from "./filters";
import type { ListState, ListView } from "./url-state";

export interface PrimaryAction {
  label: string;
  href?: string;
  onClick?: () => void;
  /** Keyboard shortcut shown in the tooltip ("C"). The page wires the key itself. */
  shortcut?: string;
  disabledReason?: string | null;
}

export interface ListPageProps<Row> {
  list: ListState<Row>;
  /** Screen id for traceability ("SHP-01"); rendered as `data-screen`. */
  screen?: string;
  title: string;
  /** Total matching records (from the API when it says; else loaded rows). */
  count?: number | null;
  /** Under the title: "38 active · 4 blocked". */
  meta?: ReactNode;
  /** Plural noun for copy ("shipments"). */
  noun: string;
  views?: ListView[];
  primaryAction?: PrimaryAction | null;
  /** Extra items at the top of the more menu. */
  moreActions?: MenuItem[];
  /** Import route or handler (more menu + empty state). */
  importAction?: { href?: string; onClick?: () => void } | null;
  /** Export resource: adds "Export" to the more menu with the dialog. */
  exportResource?: ExportResource | null;
  /** Columns as shown, for the export ("columns as shown"). */
  exportColumns?: ExportColumn[];
  /** Offer "Show archived" (default true). */
  archivable?: boolean;
  groupOptions?: GroupOption[];
  sortOptions?: SortOption[];
  searchPlaceholder?: string;
  savedViews?: boolean;
  canManageTeamViews?: boolean;
  /** Remember the layout per person via /me/view-preferences (default true for known pages). */
  rememberView?: boolean;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  /** No rows loaded (after loading). */
  isEmpty?: boolean;
  empty?: { title: string; body?: string; primary?: ActionLink | null };
  /** Content for the current view. */
  children: ReactNode | ((view: ListView) => ReactNode);
  /** Right side of the filter bar (e.g. a view-specific control). */
  toolbarExtra?: ReactNode;
  className?: string;
}

export function ListPage<Row>(p: ListPageProps<Row>) {
  const { list, title, count, noun, views = ["list"], primaryAction, moreActions = [], importAction, exportResource, exportColumns, archivable = true, groupOptions, sortOptions, savedViews = true, loading, error, onRetry, isEmpty, empty } = p;
  const t = usePatternsT();
  const packs = useWorkspacePacks();
  const [exporting, setExporting] = useState(false);
  const router = useRouter();
  useRememberedView(list, p.rememberView ?? true);

  // The primary action's one-key shortcut ("C" for New…), outside text fields and dialogs.
  useEffect(() => {
    const a = primaryAction;
    if (!a?.shortcut || a.disabledReason) return;
    const key = a.shortcut.toLowerCase();
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey || e.key.toLowerCase() !== key) return;
      if (document.querySelector("dialog[open], [role=dialog], [role=menu]")) return;
      e.preventDefault();
      if (a.href) router.push(a.href);
      else a.onClick?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [primaryAction, router]);

  const viewLabels = useMemo(
    () => ({ list: t("views.table"), split: t("views.split"), board: t("views.board"), timeline: t("views.timeline"), calendar: t("views.calendar"), map: t("views.map") }),
    [t],
  );

  const filterSummary = useMemo(
    () =>
      list.clauses.map((c) => {
        const f = list.fields.find((x) => x.id === c.field) as FilterField<unknown> | undefined;
        if (!f) return c.field;
        const s = clauseText(t, c, f, packs);
        return `${s.field} ${s.op} ${s.value}`.trim();
      }),
    [list.clauses, list.fields, t, packs],
  );

  const menu: MenuItem[] = [
    ...moreActions,
    importAction && { id: "import", label: t("list.import"), icon: <IconUpload size={14} />, href: importAction.href, onSelect: importAction.onClick, separator: moreActions.length > 0 },
    exportResource && { id: "export", label: t("list.export"), icon: <IconDownload size={14} />, onSelect: () => setExporting(true), separator: moreActions.length > 0 && !importAction },
    archivable && {
      id: "archived",
      label: t("list.showArchived"),
      icon: <IconArchive size={14} />,
      checked: list.archived,
      separator: true,
      onSelect: () => list.set({ archived: !list.archived }),
    },
  ].filter(Boolean) as MenuItem[];

  const primary = primaryAction ? (
    primaryAction.href && !primaryAction.disabledReason ? (
      <Link
        href={primaryAction.href}
        title={primaryAction.shortcut ? t("list.shortcutHint", { key: primaryAction.shortcut }) : undefined}
        className="press relative inline-flex h-8 items-center gap-1.5 rounded-control bg-ink px-3 text-[13px] font-medium text-on-ink hover:bg-ink-2 hover:text-on-ink touch:h-11 max-md:w-11 max-md:justify-center max-md:px-0"
      >
        <IconPlus size={14} />
        <span className="max-md:sr-only">{primaryAction.label}</span>
      </Link>
    ) : (
      <button
        type="button"
        onClick={primaryAction.onClick}
        disabled={!!primaryAction.disabledReason}
        title={primaryAction.disabledReason ?? (primaryAction.shortcut ? t("list.shortcutHint", { key: primaryAction.shortcut }) : undefined)}
        className="press relative inline-flex h-8 items-center gap-1.5 rounded-control bg-ink px-3 text-[13px] font-medium text-on-ink hover:bg-ink-2 disabled:opacity-50 touch:h-11 max-md:w-11 max-md:justify-center max-md:px-0"
      >
        <IconPlus size={14} />
        <span className="max-md:sr-only">{primaryAction.label}</span>
      </button>
    )
  ) : null;

  const body = typeof p.children === "function" ? p.children(list.view) : p.children;
  const showSkeleton = loading && isEmpty !== false;
  const filtered = list.isFiltered;

  let content: ReactNode;
  if (error && isEmpty !== false) content = <ErrorPanel error={error} onRetry={onRetry} />;
  else if (showSkeleton && list.view === "list") content = <ListPageSkeleton />;
  else if (!loading && isEmpty && list.view === "list" && empty)
    content = (
      <div className="rounded-card border border-hairline bg-panel">
        <ListEmpty
          title={empty.title}
          body={empty.body}
          primary={empty.primary ?? (primaryAction ? { label: primaryAction.label, href: primaryAction.href, onClick: primaryAction.onClick } : undefined)}
          importAction={importAction ? { label: t("list.importExcel"), href: importAction.href, onClick: importAction.onClick } : undefined}
          filtered={filtered}
          onClearFilters={list.reset}
        />
      </div>
    );
  else content = body;

  return (
    <section data-screen={p.screen ?? "W-01"} aria-labelledby={`${list.page}-title`} className={cn("flex min-w-0 flex-col", p.className)}>
      <header className="flex flex-col gap-3 border-b border-line-soft px-4 pb-3 pt-3.5 md:px-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-1.5">
            <h1 id={`${list.page}-title`} className="m-0 truncate text-[18px] font-semibold tracking-[-0.01em] md:text-[20px]">
              {title}
            </h1>
            {count !== undefined && count !== null && (
              <span className="mono rounded-full bg-canvas px-2 py-0.5 text-[12px] text-ink-3" aria-label={t("list.countLabel", { count })}>
                {count}
              </span>
            )}
            {savedViews && (
              <>
                <span aria-hidden="true" className="mx-1 h-4 w-px bg-line max-md:hidden" />
                <SavedViewsMenu list={list} allLabel={t("views.all", { noun })} canManageTeam={p.canManageTeamViews} className="max-md:hidden" />
              </>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {menu.length > 0 && (
              <Menu
                label={t("list.more")}
                items={menu}
                trigger={(tp) => (
                  <button {...tp} type="button" aria-label={t("list.more")} className="press flex size-8 items-center justify-center rounded-control border border-control bg-panel text-ink-3 hover:bg-subtle hover:text-ink touch:size-11">
                    <IconMore size={16} />
                  </button>
                )}
              />
            )}
            {primary}
          </div>
        </div>
        {p.meta && <div className="-mt-1.5 text-[13px] text-ink-4">{p.meta}</div>}
        {(views.length > 1 || savedViews) && (
          <div className="relative flex items-center gap-2 max-md:-mx-4 max-md:overflow-x-auto max-md:px-4 max-md:[scrollbar-width:none]">
            {savedViews && <SavedViewsMenu list={list} allLabel={t("views.all", { noun })} canManageTeam={p.canManageTeamViews} className="md:hidden" />}
            {views.length > 1 && <ViewTabs views={views as ViewKey[]} value={list.view as ViewKey} onChange={(v) => list.set({ view: v })} label={t("views.label")} labels={viewLabels} />}
          </div>
        )}
        <FilterBar list={list} searchPlaceholder={p.searchPlaceholder ?? t("list.searchNoun", { noun })} groupOptions={list.view === "list" || list.view === "board" ? groupOptions : []} sortOptions={list.view === "list" ? sortOptions : []} density={list.view === "list"} extra={p.toolbarExtra} />
      </header>
      {list.archived && (
        <div className="flex items-center justify-between gap-2 border-b border-line-soft bg-subtle px-4 py-2 text-[12.5px] text-ink-3 md:px-6">
          <span className="inline-flex items-center gap-1.5">
            <IconArchive size={13} />
            {t("list.includingArchived", { noun })}
          </span>
          <button type="button" onClick={() => list.set({ archived: false })} className="h-7 rounded-control px-2 text-ink-3 hover:bg-hover hover:text-ink touch:h-11">
            {t("list.hideArchived")}
          </button>
        </div>
      )}
      <div className="min-w-0 px-4 py-4 md:px-6">{content}</div>
      {exportResource && exporting && (
        <ExportDialog open onClose={() => setExporting(false)} resource={exportResource} noun={noun} columns={exportColumns} query={list.apiQuery as Record<string, QueryValue>} filterSummary={filterSummary} partyClauses={exportResource === "parties" ? list.clauses : undefined} />
      )}
    </section>
  );
}
