"use client";

// TPL-01 Document templates
// One row per document type with the template each language prints with (the default per language), the buyer
// variants, and when it last changed. Types without a template of the workspace's use the EximFlow standard ones
// (copy to customise). Archived templates can be restored.
import Link from "next/link";
import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { formatRelative } from "@/lib/format";
import { usePermission } from "@/lib/permissions";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { DataTable, ErrorPanel, ListPageSkeleton, NotStated, type TableColumn } from "@/components/patterns";
import { Button, Switch } from "@/components/ui";
import { IconArchive, IconRestore } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { useArchivedTemplates, useBuiltinTemplates, useRestoreTemplate, useTemplateVariants, useTemplates, type ComposeDocType, type DocumentTemplate } from "@/lib/api/documents";
import { COMPOSE_TYPES, baseLanguage, offeredTypes } from "@/lib/api/documents/logic";
import { useWorkspace } from "@/lib/api/workspace/hooks"; // new document types
import { useLanguageName } from "./generate-dialog";
import { useDocT, useErrorCopy, useTypeNames } from "./shared";

interface Row {
  type: ComposeDocType;
  name: string;
  templates: DocumentTemplate[];
  builtinLocales: string[];
  updated: string | null;
}

export function TemplatesScreen() {
  const t = useDocT();
  const typeName = useTypeNames();
  const templates = useTemplates(null, { limit: 200 });
  const builtins = useBuiltinTemplates();
  const country = useWorkspace().data?.country; // new document types: the pack documents follow the home country
  const [showArchived, setShowArchived] = useState(false);
  const canSeeArchived = usePermission("records:archived");
  const archived = useArchivedTemplates(showArchived && canSeeArchived);

  const rows = useMemo<Row[]>(
    () =>
      offeredTypes(COMPOSE_TYPES, builtins.data, country).map(({ type }) => {
        const mine = templates.items.filter((x) => x.document_type_code === type && !x.archived_at);
        return {
          type,
          name: typeName(type),
          templates: mine,
          builtinLocales: [...new Set((builtins.data ?? []).filter((b) => b.document_type_code === type).map((b) => baseLanguage(b.locale)))].sort(),
          updated: mine.map((x) => x.updated_at).sort().pop() ?? null,
        };
      }),
    [templates.items, builtins.data, typeName, country],
  );

  const columns = useMemo<TableColumn<Row>[]>(
    () => [
      { id: "type", header: t("templates.cols.type"), hideable: false, width: 320, minWidth: 200, value: (r) => r.name, cell: (r) => <span className="font-medium text-ink">{r.name}</span>, card: "title" },
      { id: "languages", header: t("templates.cols.languages"), width: 300, minWidth: 260, value: (r) => r.templates.length, cell: (r) => <LanguageChips row={r} />, card: "subtitle" },
      { id: "variants", header: t("templates.cols.variants"), width: 130, value: () => null, cell: (r) => <VariantCount type={r.type} />, card: "meta" },
      { id: "updated", header: t("templates.cols.updated"), width: 140, kind: "date", value: (r) => r.updated, cell: (r) => (r.updated ? <span className="text-ink-3">{formatRelative(r.updated)}</span> : <span className="text-ink-4">{t("templates.standardOnly")}</span>), card: "hidden" },
    ],
    [t],
  );

  return (
    <div data-screen="TPL-01">
      <PageHeader title={t("templates.title")} crumbs={[{ label: t("templates.settings"), href: "/settings" }, { label: t("templates.title") }]} meta={t("templates.meta")} actions={canSeeArchived ? <Switch size="sm" checked={showArchived} onChange={setShowArchived} label={t("templates.showArchived")} /> : undefined} />
      <PageBody>
        {templates.query.error ? (
          <ErrorPanel error={templates.query.error} onRetry={() => templates.query.refetch()} />
        ) : templates.query.isLoading ? (
          <ListPageSkeleton />
        ) : (
          <DataTable label={t("templates.title")} rows={rows} columns={columns} getRowId={(r) => r.type} rowHref={(r) => `/settings/templates/${r.type}`} sorting="client" fill={false} persistKey="templates" />
        )}
        {showArchived && canSeeArchived && <ArchivedTemplates rows={archived.data ?? []} loading={archived.isLoading} error={archived.error} />}
        <p className="m-0 max-w-3xl text-[12.5px] leading-[18px] text-ink-4">{t("templates.footnote")}</p>
      </PageBody>
    </div>
  );
}

function LanguageChips({ row }: { row: Row }) {
  const t = useDocT();
  const languageName = useLanguageName();
  const byLang = new Map<string, DocumentTemplate[]>();
  for (const x of row.templates) byLang.set(baseLanguage(x.locale), [...(byLang.get(baseLanguage(x.locale)) ?? []), x]);
  const langs = [...new Set([...byLang.keys(), ...row.builtinLocales])].sort((a, b) => Number(byLang.has(b)) - Number(byLang.has(a)) || a.localeCompare(b));
  if (!langs.length) return <NotStated />;
  return (
    <span className="flex flex-wrap items-center gap-1">
      {langs.slice(0, 7).map((l) => {
        const own = byLang.get(l);
        const def = own?.find((x) => x.is_default) ?? own?.[0];
        const off = own && own.every((x) => !x.is_active);
        return (
          <span
            key={l}
            title={own ? `${languageName(l)} · ${def?.name}${def?.source_generated ? ` · ${t("templates.designed")}` : ""}${off ? ` · ${t("templates.off")}` : ""}` : `${languageName(l)} · ${t("templates.standard")}`}
            className={cn(
              "mono inline-flex h-5 items-center rounded-[5px] px-1.5 text-[11px] font-medium uppercase ring-1 ring-inset",
              own ? (off ? "bg-subtle text-ink-3 ring-hairline line-through" : "bg-subtle font-semibold text-ink ring-line") : "border border-dashed border-line bg-panel text-ink-3 ring-transparent",
            )}
          >
            {l}
          </span>
        );
      })}
      {langs.length > 7 && <span className="text-[11.5px] text-ink-4">+{langs.length - 7}</span>}
      {row.templates.some((x) => x.source_generated) && <span className="text-[11.5px] text-ink-3">{t("templates.designed")}</span>}
    </span>
  );
}

function VariantCount({ type }: { type: ComposeDocType }) {
  const t = useDocT();
  const v = useTemplateVariants(type);
  const n = (v.data ?? []).filter((x) => !x.archived_at).length;
  return <span className={cn("text-[12.5px]", n ? "text-ink-2" : "text-ink-4")}>{v.isLoading ? "…" : t("templates.variantCount", { count: n })}</span>;
}

function ArchivedTemplates({ rows, loading, error }: { rows: DocumentTemplate[]; loading: boolean; error: unknown }) {
  const t = useDocT();
  const toast = useToast();
  const errorText = useErrorCopy();
  const typeName = useTypeNames();
  const canManage = usePermission("settings:manage");
  const restore = useRestoreTemplate();
  return (
    <section aria-label={t("templates.archived")} className="rounded-card border border-hairline bg-panel">
      <h2 className="m-0 flex items-center gap-2 border-b border-line-soft px-4 py-2.5 text-[13.5px] font-semibold">
        <IconArchive size={14} className="text-ink-4" />
        {t("templates.archived")}
      </h2>
      {error ? (
        <ErrorPanel error={error} compact />
      ) : loading ? (
        <span className="skeleton m-4 block h-16 rounded-control" />
      ) : rows.length === 0 ? (
        <p className="m-0 px-4 py-4 text-[13px] text-ink-4">{t("templates.noArchived")}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col divide-y divide-line-soft p-0">
          {rows.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
              <span className="min-w-0 flex-1">
                <Link href={`/settings/templates/${x.document_type_code}?template=${x.id}`} className="block truncate text-[13px] font-medium text-ink hover:underline">
                  {x.name}
                </Link>
                <span className="block text-[12px] text-ink-4">
                  {typeName(x.document_type_code)} · {x.locale.toUpperCase()} · {x.archived_at ? t("templates.archivedWhen", { when: formatRelative(x.archived_at) }) : ""}
                </span>
              </span>
              {canManage && (
                <Button size="sm" variant="secondary" icon={<IconRestore size={13} />} loading={restore.isPending && restore.variables === x.id} onClick={() => restore.mutate(x.id, { onSuccess: () => toast(t("templates.restored", { name: x.name })), onError: (e) => toast(errorText(e), { tone: "block" }) })}>
                  {t("templates.restore")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
