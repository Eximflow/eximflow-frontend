"use client";

// DOC-09 Consistency view
// One shipment's documents side by side, field by field: the records, the letter of credit, the invoice, packing
// list, BL, certificates and the export declaration. Mismatches first. Click a cell to open the document; select
// a row for its findings with accept / dismiss / request correction. Run the check by hand, or with AI.
import Link from "next/link";
import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { formatDate, formatRelative } from "@/lib/format";
import { useAiFeature } from "@/lib/api/me";
import { isApiError } from "@/lib/api/core/errors";
import { useShipmentKey } from "@/lib/api/shipments";
import { useShipT } from "@/components/shipments/i18n";
import { usePermission } from "@/lib/permissions";
import { FocusBar } from "@/components/shell/focus-shell";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { ErrorPanel, StatusText, usePhone } from "@/components/patterns";
import { Button, EmptyState, Segmented } from "@/components/ui";
import { IconCheckCircle, IconRefresh, IconSpark } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { useAiCheckShipment, useConsistency, useDiscrepancies, useRecordBrief, useRunShipmentCheck, type ConsistencyCell, type ConsistencyColumn, type ConsistencyRead, type ConsistencyRow } from "@/lib/api/documents";
import { SEVERITY_TONE, humanSource } from "@/lib/api/documents/logic";
import { DiscrepancyCard } from "./discrepancies";
import { useDocT, useErrorCopy, useTypeNames } from "./shared";

type Filter = "problems" | "all";

const CELL: Record<string, string> = {
  ok: "text-ink-2",
  mismatch_blocking: "bg-block-tint text-block-ink font-medium",
  mismatch_warning: "bg-warn-tint text-warn-ink font-medium",
  mismatch_info: "bg-subtle text-ink-2",
  missing: "text-ink-4 italic",
  empty: "text-ink-5",
};

const cellOf = (r: ConsistencyRow, source: string): ConsistencyCell | undefined => r.cells.find((c) => c.source === source);
const flagsOf = (c: ConsistencyCell | undefined) => c?.flags ?? [];
const hasMissing = (r: ConsistencyRow) => r.cells.some((c) => c.status === "missing");
// The API flags reference cells on findings only. An ok row may have no comparison at all.
function agrees(row: ConsistencyRow) {
  if (row.status !== "ok" || hasMissing(row)) return false;
  const cells = row.cells.filter((c) => c.status !== "empty");
  return new Set(cells.map((c) => c.source)).size >= 2 && cells.every((c) =>
    c.status === "ok" && c.field_status !== "needs_review" && !!c.value?.trim() && c.value.trim() === cells[0].value?.trim()
  );
}
/** Sort order: blocking, warning, info, a missing value, then the rows that agree. */
const rank = (r: ConsistencyRow) => (r.status === "mismatch" ? (r.severity === "blocking" ? 0 : 1) : r.status === "info" ? 2 : hasMissing(r) ? 3 : 4);
/** Rows that need a look: a finding, or a value the check expects and doesn't find. */
const isProblem = (r: ConsistencyRow) => !agrees(r);

export function ConsistencyScreen({ shipmentId }: { shipmentId: string }) {
  const t = useDocT();
  // The route key is a reference (EXP-0409) or an id; the same lookup the shipment record route uses turns it into the id.
  const key = useShipmentKey(shipmentId);
  const matrix = useConsistency(key.id);
  const id = matrix.data?.shipment_id ?? key.id;
  const brief = useRecordBrief("shipment", matrix.data?.shipment_id ?? key.id);
  useBreadcrumb(brief.data ? t("consistency.crumb", { ref: brief.data.ref }) : null);
  if (key.notFound || (matrix.error && isApiError(matrix.error, "not_found"))) return <ShipmentNotFound />;

  return (
    <div data-screen="DOC-09" className="flex min-h-dvh flex-col">
      <FocusBar title={brief.data ? t("consistency.title", { ref: brief.data.ref }) : t("consistency.titlePlain")} subtitle={brief.data?.party_name ?? undefined} doneHref={id ? `/documents?shipment=${id}` : "/documents"} />
      {matrix.error ? (
        <div className="mx-auto w-full max-w-xl p-6">
          <ErrorPanel error={matrix.error} onRetry={() => matrix.refetch()} />
        </div>
      ) : key.error ? (
        <div className="mx-auto w-full max-w-xl p-6">
          <ErrorPanel error={key.error} />
        </div>
      ) : !matrix.data || !id ? (
        <div className="flex flex-col gap-3 p-4" aria-busy="true">
          <span className="skeleton h-12 rounded-card" />
          <span className="skeleton h-[420px] rounded-card" />
        </div>
      ) : (
        <Matrix shipmentId={id} m={matrix.data} />
      )}
    </div>
  );
}

/** The same in-page not-found the shipment record route shows. */
function ShipmentNotFound() {
  const t = useShipT();
  return (
    <div className="px-4 py-10 md:px-6">
      <EmptyState drawing="ship" title={t("record.notFound.title")} action={<Link href="/shipments" className="press inline-flex h-9 items-center rounded-control bg-ink px-4 text-[13px] font-medium text-on-ink hover:bg-ink-2 hover:text-on-ink touch:h-11">{t("record.notFound.action")}</Link>}>
        {t("record.notFound.body")}
      </EmptyState>
      <h1 className="sr-only">{t("record.notFound.title")}</h1>
    </div>
  );
}

function Matrix({ shipmentId, m }: { shipmentId: string; m: ConsistencyRead }) {
  const t = useDocT();
  const toast = useToast();
  const errorText = useErrorCopy();
  const typeName = useTypeNames();
  const phone = usePhone();
  const checking = useAiFeature("document_check");
  const canTrade = usePermission("trade:write");
  const run = useRunShipmentCheck(shipmentId);
  const ai = useAiCheckShipment(shipmentId);
  const discrepancies = useDiscrepancies({ shipment_id: shipmentId }, { limit: 200 });
  const [filter, setFilter] = useState<Filter>("all");
  const [selected, setSelected] = useState<string | null>(() => [...m.rows].sort((a, b) => rank(a) - rank(b)).find((r) => rank(r) <= 1)?.field_key ?? null);

  const byId = useMemo(() => new Map(discrepancies.items.map((d) => [d.id, d])), [discrepancies.items]);
  const rows = useMemo(() => {
    const sorted = [...m.rows].sort((a, b) => rank(a) - rank(b));
    return filter === "problems" ? sorted.filter(isProblem) : sorted;
  }, [m.rows, filter]);
  const row = m.rows.find((r) => r.field_key === selected) ?? null;
  const labelOf = (source: string) => {
    const c = m.columns.find((x) => x.source === source);
    return c ? colLabel(c) : sourceLabel(source);
  };
  // What the selected row's findings are about: the cell the others are compared with, the recorded decisions, and what no check run has recorded yet.
  const detailOf = (r: ConsistencyRow) => {
    const subjects = r.cells.flatMap((c) => flagsOf(c).filter((f) => f.role === "subject"));
    // The cell the others are compared with: a `reference` flag, or the `lc` flag the backend puts on a letter-of-credit term row.
    const reference = r.cells.find((c) => flagsOf(c).some((f) => f.role === "reference")) ?? r.cells.find((c) => flagsOf(c).some((f) => f.role === "lc"));
    return { reference, recorded: [...new Set(subjects.map((f) => f.discrepancy_id).filter((x): x is string => !!x))], unrecorded: subjects.filter((f) => !f.discrepancy_id) };
  };

  const sourceLabel = (src: string) => (src === "MASTER" ? t("consistency.sources.master") : src === "LC" ? t("consistency.sources.lc") : capital(humanSource(src)));
  const colLabel = (c: ConsistencyColumn) => (c.kind === "master" ? t("consistency.sources.master") : c.kind === "letter_of_credit" ? t("consistency.sources.lc") : c.kind === "document" ? typeName(c.source.split("#")[0]) || c.label : c.label);
  const cellClass = (r: ConsistencyRow, c: ConsistencyCell) => CELL[c.status === "mismatch" ? `mismatch_${c.severity ?? r.severity ?? "warning"}` : c.status === "info" ? "mismatch_info" : c.status] ?? "";
  const shown = (c: ConsistencyCell | undefined) => !!c && c.status !== "empty";

  const runCheck = () => run.mutate(undefined, { onSuccess: (r) => toast(t("review.checked", { count: r.blocking_count + r.warning_count })), onError: (e) => toast(errorText(e), { tone: "block" }) });
  const runAi = () =>
    ai.mutate(undefined, {
      onSuccess: (w) => {
        const drafted = w.corrections.filter((c) => c.approval_id).length;
        const equivalent = w.ai_reviews.filter((r) => r.equivalent).length;
        toast(t("review.aiChecked", { open: w.check_run.blocking_count + w.check_run.warning_count }), { description: [equivalent ? t("consistency.equivalent", { count: equivalent }) : null, drafted ? t("review.aiDrafted", { count: drafted }) : null].filter(Boolean).join(" ") || undefined });
      },
      onError: (e) => toast(errorText(e), { tone: "block" }),
    });

  const info = row ? detailOf(row) : null;
  const detail = row && info && (
    <section aria-label={t("consistency.detail", { field: row.label })} className="flex min-w-0 flex-col gap-3 rounded-card border border-hairline bg-panel p-4 shadow-raise">
      <header className="flex items-start justify-between gap-2">
        <div>
          <h2 className="m-0 text-[15px] font-semibold text-ink">{row.label}</h2>
          <p className="m-0 text-[12.5px] text-ink-4">{info.reference ? t("consistency.reference", { source: labelOf(info.reference.source) }) : agrees(row) ? null : t("consistency.noReference")}</p>
        </div>
        <RowState row={row} />
      </header>
      <dl className="m-0 flex flex-col divide-y divide-line-soft rounded-control border border-line-soft">
        {m.columns.map((c) => {
          const cell = cellOf(row, c.source);
          if (!cell || !shown(cell)) return null;
          return (
            <div key={c.source} className={cn("flex items-start justify-between gap-3 px-3 py-2", cell.status === "mismatch" && cellClass(row, cell))}>
              <dt className={cn("shrink-0 text-[12.5px]", cell.status !== "mismatch" && "text-ink-4")}>{colLabel(c)}</dt>
              <dd className={cn("m-0 min-w-0 text-end text-[12.5px] [overflow-wrap:anywhere]", looksCoded(cell.value ?? null) && "mono")}>
                {cell.document_id ? (
                  <Link href={`/documents/${cell.document_id}`} className="hit-y text-inherit hover:underline">
                    {cell.value ?? t("findings.notStated")}
                  </Link>
                ) : (
                  (cell.value ?? t("findings.notStated"))
                )}
              </dd>
            </div>
          );
        })}
      </dl>
      {info.recorded.length === 0 && info.unrecorded.length === 0 && <p className="m-0 text-[12.5px] text-ink-4">{agrees(row) ? t("consistency.agrees") : t("consistency.noFinding")}</p>}
      {info.recorded.map((did) => {
        const d = byId.get(did);
        return d ? <DiscrepancyCard key={did} d={d} /> : <span key={did} className="skeleton h-24 rounded-card" />;
      })}
      {info.unrecorded.map((f) => (
        <article key={`${f.rule_key}|${f.explanation}`} aria-label={f.rule_name} className="flex flex-col gap-1 rounded-control border border-line-soft bg-subtle p-3 text-[12.5px]">
          <h3 className="m-0 text-[13px] font-medium text-ink">{f.rule_name}</h3>
          <p className="m-0 text-ink-2">{f.explanation}</p>
          <p className="m-0 text-ink-4">{t("consistency.notRecorded")}</p>
        </article>
      ))}
    </section>
  );

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-line-soft bg-panel px-4 py-3 md:px-5">
        <dl className="m-0 flex items-center gap-4 text-[13px]">
          {(["mismatch", "match"] as const).map((k) => {
            const n = k === "mismatch" ? m.summary.mismatched_fields : m.rows.filter(agrees).length;
            return (
              <div key={k} className="flex items-baseline gap-1.5">
                <dd className={cn("m-0 text-[18px] font-semibold tabular", k === "mismatch" && n ? "text-block-ink" : "text-ink")}>{n}</dd>
                <dt className="text-ink-4">{t(`consistency.counts.${k}`)}</dt>
              </div>
            );
          })}
        </dl>
        <span className="text-[12.5px] text-ink-4">{t(`consistency.rules.${m.rules_source}`)}</span>
        <span className="text-[12.5px] text-ink-4">{t("consistency.asOf", { date: formatDate(m.as_of, { day: "numeric", month: "short", year: "numeric" }, "UTC") })}</span>
        <span className="text-[12.5px] text-ink-4">{t("consistency.computed", { when: formatRelative(m.computed_at) })}</span>
        {m.summary.unrecorded > 0 && <span className="basis-full text-[12.5px] text-warn-ink">{t("consistency.unrecorded", { count: m.summary.unrecorded })}</span>}
        <span className="ms-auto flex flex-wrap items-center gap-2">
          <Segmented<Filter> value={filter} onChange={setFilter} label={t("consistency.filter")} items={[{ key: "all", label: t("consistency.all") }, { key: "problems", label: t("consistency.problems"), count: m.rows.filter(isProblem).length }]} />
          {canTrade && (
            <Button variant="secondary" icon={<IconRefresh size={14} />} onClick={runCheck} loading={run.isPending}>
              {t("review.runCheck")}
            </Button>
          )}
          {canTrade && checking.enabled && (
            <Button variant="ai" icon={<IconSpark size={14} />} onClick={runAi} loading={ai.isPending}>
              {t("review.checkWithAi")}
            </Button>
          )}
        </span>
      </div>

      <main className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] gap-3 bg-canvas p-3 md:p-4 xl:grid-cols-[minmax(0,1fr)_380px] ultra:grid-cols-[minmax(0,1fr)_440px]">
        {m.rows.length === 0 ? (
          <p className="m-0 flex items-center justify-center gap-2 rounded-card border border-dashed border-line p-8 text-[14px] text-ink-4">{t("consistency.empty")}</p>
        ) : rows.length === 0 ? (
          <p className="m-0 flex items-center justify-center gap-2 rounded-card border border-ok-line bg-ok-tint p-8 text-[14px] text-ok-ink">
            <IconCheckCircle size={16} />
            {t("consistency.allAgree")}
          </p>
        ) : phone ? (
          <ul className="m-0 flex min-w-0 list-none flex-col gap-2 p-0" aria-label={t("consistency.matrix")}>
            {rows.map((r) => (
              <li key={r.field_key}>
                <button type="button" onClick={() => setSelected(r.field_key === selected ? null : r.field_key)} aria-expanded={selected === r.field_key} className="flex w-full min-w-0 flex-col gap-2 rounded-card border border-hairline bg-panel p-3 text-start shadow-raise">
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-[14px] font-medium text-ink">{r.label}</span>
                    <RowState row={r} />
                  </span>
                  {r.status !== "ok" && selected !== r.field_key && (
                    <span className="flex min-w-0 flex-col gap-1">
                      {m.columns
                        .map((c) => ({ c, cell: cellOf(r, c.source) }))
                        .filter((x) => shown(x.cell))
                        .map(({ c, cell }) => (
                          <span key={c.source} className={cn("flex justify-between gap-3 rounded px-1.5 py-0.5 text-[12.5px]", cellClass(r, cell!))}>
                            <span className={cn("shrink-0", cell!.status !== "mismatch" && "text-ink-4")}>{colLabel(c)}</span>
                            <span className={cn("min-w-0 truncate", looksCoded(cell!.value ?? null) && "mono")}>{cell!.value ?? t("findings.notStated")}</span>
                          </span>
                        ))}
                    </span>
                  )}
                </button>
                {selected === r.field_key && <div className="mt-2 min-w-0">{detail}</div>}
              </li>
            ))}
          </ul>
        ) : (
          <div className="min-w-0 overflow-hidden rounded-card border border-hairline bg-panel shadow-raise">
            <div className="max-h-[calc(100dvh-180px)] overflow-auto">
              <table className="w-full border-separate border-spacing-0 text-[12.5px]" aria-label={t("consistency.matrix")}>
                <thead>
                  <tr>
                    <th scope="col" className="sticky start-0 top-0 z-20 min-w-[180px] border-b border-e border-line-soft bg-subtle px-3 py-2 text-start text-[12px] font-medium text-ink-3">
                      {t("consistency.field")}
                    </th>
                    {m.columns.map((c) => (
                      <th key={c.source} scope="col" className="sticky top-0 z-10 min-w-[150px] border-b border-line-soft bg-subtle px-3 py-2 text-start align-bottom font-medium">
                        <span className="block text-[12px] text-ink-2">{colLabel(c)}</span>
                        {!c.present ? (
                          <span className="block text-[11.5px] font-normal text-ink-4">{t("consistency.notReceived")}</span>
                        ) : (
                          (c.document_number ?? c.record_ref) &&
                          (c.document_id ? (
                            <Link href={`/documents/${c.document_id}`} className="hit-y mono block truncate text-[11.5px] font-normal text-action hover:underline">
                              {c.document_number ?? c.record_ref}
                            </Link>
                          ) : (
                            <span className="mono block truncate text-[11.5px] font-normal text-ink-4">{c.document_number ?? c.record_ref}</span>
                          ))
                        )}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const on = selected === r.field_key;
                    return (
                      <tr key={r.field_key} aria-selected={on} className={cn("group", on && "[&>th]:bg-action-tint/50")}>
                        <th scope="row" className="sticky start-0 z-[5] border-b border-e border-line-soft bg-panel p-0 text-start font-normal group-hover:bg-subtle">
                          <button type="button" onClick={() => setSelected(on ? null : r.field_key)} className="flex w-full items-center justify-between gap-2 px-3 py-2 text-start touch:min-h-11">
                            <span className="text-[13px] font-medium text-ink">{r.label}</span>
                            <RowState row={r} compact />
                          </button>
                        </th>
                        {m.columns.map((c) => {
                          const cell = cellOf(r, c.source);
                          if (!cell || !shown(cell))
                            return (
                              <td key={c.source} className="border-b border-line-soft px-3 py-2 text-ink-6">
                                —
                              </td>
                            );
                          const text = cell.value ?? t("findings.notStated");
                          return (
                            <td key={c.source} className={cn("max-w-[260px] border-b border-line-soft px-3 py-2 align-top", cellClass(r, cell))}>
                              {cell.document_id ? (
                                <Link href={`/documents/${cell.document_id}`} title={text} className={cn("hit-y line-clamp-3 text-inherit [overflow-wrap:anywhere] hover:underline", looksCoded(cell.value ?? null) && "mono")}>
                                  {text}
                                </Link>
                              ) : (
                                <span title={text} className={cn("line-clamp-3 [overflow-wrap:anywhere]", looksCoded(cell.value ?? null) && "mono")}>
                                  {text}
                                </span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
        {!phone && (
          <div className="flex min-w-0 flex-col gap-3">
            {detail ?? (
              <p className="m-0 rounded-card border border-dashed border-line px-4 py-8 text-center text-[13px] text-ink-4">{t("consistency.pick")}</p>
            )}
          </div>
        )}
      </main>
    </>
  );
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** Codes, numbers and dates read best in the mono face; names and addresses don't. */
const looksCoded = (v: string | null) => !!v && /^[\d\s.,:/+-]+$|^[A-Z0-9][A-Z0-9-/.]{3,}$/.test(v);

function RowState({ row, compact }: { row: ConsistencyRow; compact?: boolean }) {
  const t = useDocT();
  if (row.status === "mismatch") return <StatusText tone={SEVERITY_TONE[row.severity ?? "warning"]}>{t("consistency.state.mismatch")}</StatusText>;
  if (row.status === "info") return <StatusText tone="info">{t("consistency.state.info")}</StatusText>;
  if (hasMissing(row)) return <StatusText tone="warn">{t("consistency.state.missing")}</StatusText>;
  if (!agrees(row)) return <StatusText tone="info">{t("consistency.state.info")}</StatusText>;
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-[12px] text-ok-ink">
      <IconCheckCircle size={13} />
      {!compact && t("consistency.state.match")}
    </span>
  );
}
