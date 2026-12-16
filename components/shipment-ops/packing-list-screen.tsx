// SHP-11 Packing list builder
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { etagFor } from "@/lib/api/core/etag";
import { ApiError } from "@/lib/api/core/errors";
import { cn } from "@/lib/cn";
import { useShipmentFacts, type ShipmentFacts } from "@/lib/api/shipment-ops/facts";
import { formatContainerNumber, useContainers } from "@/lib/api/containers";
import {
  assessPacking,
  hasOverride,
  nextPackageNumber,
  renumber,
  rowCount,
  rowTotals,
  rowsFromSuggestion,
  splitRow,
  toWriteRow,
  useFinalizePackingList,
  usePackingList,
  useSavePackingList,
  validatePackingList,
  validateRow,
  type PackageRowWrite,
  type PackingCheck,
  type PackingList,
  type PackingSuggestion,
} from "@/lib/api/packing-lists";
import { FocusBar, type SaveState } from "@/components/shell/focus-shell";
import { useShortcut } from "@/components/shell/shortcuts";
import { takeSavedDraft, useUnsavedWork } from "@/components/shell/system-banners";
import { FormDraftButton } from "@/components/ai";
import { useDraftOutcome } from "@/lib/api/ai-drafts/form-drafts";
import { useUiT } from "@/components/ui/i18n";
import { applyPackingDraft, packingDraftCurrent, packingOutcomeNormaliser } from "./draft-adapters";
import { ErrorPanel, GridEditor, GridSkeleton, type GridColumn, type GridRow, StatusText } from "@/components/patterns";
import { Button, Callout, Dialog, DropdownMenu, IconButton, NumberInput, TextInput, Textarea, useToast } from "@/components/ui";
import { IconMore, IconPlus, IconSpark } from "@/components/ui/icons";
import { LabelsDialog } from "./labels-dialog";
import { errorCode, errorDetails, useOpsErrorText, useOpsT, useOpsWrite, type OpsT, qty, trimZeros, useOpsCanWrite, ClosedNotice } from "./shared";

/* ------------------------------------------------------------------ grid rows */

interface Row extends GridRow {
  id: string;
  line: string;
  container: string;
  from: string;
  to: string;
  type: string;
  marks: string;
  batch: string;
  pallet: string;
  qty: string;
  qtyUnit: string;
  net: string;
  gross: string;
  wUnit: string;
  l: string;
  w: string;
  h: string;
  dUnit: string;
  vol: string;
  vUnit: string;
  packing: string;
}

let seq = 0;
const rid = () => `r${Date.now().toString(36)}${(seq++).toString(36)}`;
const s = (v: string | number | null | undefined) => (v === null || v === undefined ? "" : String(v));
const n = (v: string) => (v.trim() === "" ? null : v.trim());

function toRow(r: PackageRowWrite): Row {
  return {
    id: rid(),
    line: r.shipment_line_id,
    container: s(r.container_id),
    from: s(r.package_from),
    to: s(r.package_to),
    type: s(r.package_type),
    marks: s(r.marks),
    batch: s(r.batch),
    pallet: s(r.pallet_no),
    qty: s(r.quantity_per_package),
    qtyUnit: s(r.quantity_unit),
    net: s(r.net_weight_per_package),
    gross: s(r.gross_weight_per_package),
    wUnit: s(r.weight_unit),
    l: s(r.length),
    w: s(r.width),
    h: s(r.height),
    dUnit: s(r.dimension_unit),
    vol: s(r.volume_per_package),
    vUnit: s(r.volume_unit),
    packing: s(r.product_packing_id),
  };
}

function toWriteFromRow(r: Row): PackageRowWrite {
  return {
    shipment_line_id: r.line,
    container_id: n(r.container),
    package_from: Number(r.from),
    package_to: Number(r.to),
    package_type: n(r.type),
    marks: n(r.marks),
    batch: n(r.batch),
    pallet_no: n(r.pallet),
    quantity_per_package: n(r.qty),
    quantity_unit: n(r.qtyUnit),
    net_weight_per_package: n(r.net),
    gross_weight_per_package: n(r.gross),
    weight_unit: n(r.wUnit) ?? (n(r.net) || n(r.gross) ? "KGM" : null),
    length: n(r.l),
    width: n(r.w),
    height: n(r.h),
    dimension_unit: n(r.dUnit),
    volume_per_package: n(r.vol),
    volume_unit: n(r.vUnit),
    product_packing_id: n(r.packing),
  };
}

const isBlank = (r: Row) => [r.line, r.container, r.from, r.to, r.type, r.marks, r.batch, r.pallet, r.qty, r.net, r.gross, r.l, r.w, r.h, r.vol].every((x) => !x.trim());
const blankRow = (): Row => ({ id: rid(), line: "", container: "", from: "", to: "", type: "", marks: "", batch: "", pallet: "", qty: "", qtyUnit: "", net: "", gross: "", wUnit: "", l: "", w: "", h: "", dUnit: "", vol: "", vUnit: "", packing: "" });

const FIELD_OF: Record<string, keyof Row> = {
  shipment_line_id: "line",
  container_id: "container",
  package_from: "from",
  package_to: "to",
  package_type: "type",
  quantity_per_package: "qty",
  quantity_unit: "qtyUnit",
  net_weight_per_package: "net",
  gross_weight_per_package: "gross",
  weight_unit: "wUnit",
  length: "l",
  width: "w",
  height: "h",
  dimension_unit: "dUnit",
  volume_per_package: "vol",
  volume_unit: "vUnit",
  marks: "marks",
  batch: "batch",
  pallet_no: "pallet",
};

function issueText(t: OpsT, code: string): string {
  return t(`packingForm.issue.${code as "range_reversed"}`);
}

interface Draft {
  baseEtag: string;
  rows: Row[];
  marks: string;
  notes: string;
  net: string;
  gross: string;
  volume: string;
  reason: string;
}

function draftFrom(pl: PackingList, baseEtag: string): Draft {
  return {
    baseEtag,
    rows: pl.packages.map((p) => toRow(toWriteRow(p))),
    marks: pl.shipping_marks ?? "",
    notes: pl.notes ?? "",
    net: s(pl.total_net_weight_kg),
    gross: s(pl.total_gross_weight_kg),
    volume: s((pl as PackingList & { total_volume_m3?: string | null }).total_volume_m3),
    reason: pl.override_reason ?? "",
  };
}

/* ------------------------------------------------------------------ screen */

export function PackingListScreen({ refId }: { refId: string }) {
  const t = useOpsT();
  const facts = useShipmentFacts(refId);
  const [generation, setGeneration] = useState(0);
  if (facts.data) return <PackingList key={facts.data.id + generation} facts={facts.data} onResolved={() => setGeneration((n) => n + 1)} />;
  return (
    <>
      <FocusBar title={t("packingList.titleFor", { ref: refId })} doneHref={`/shipments/${refId}/containers`} />
      <main className="mx-auto w-full max-w-[1880px] px-4 py-5 md:px-6">{facts.error ? <ErrorPanel error={facts.error} onRetry={() => facts.refetch()} /> : <GridSkeleton />}</main>
    </>
  );
}

function PackingList({ facts, onResolved }: { facts: ShipmentFacts; onResolved: () => void }) {
  const t = useOpsT();
  const toast = useToast();
  const router = useRouter();
  const errorText = useOpsErrorText();
  const canWrite = useOpsCanWrite(facts);
  const pl = usePackingList(facts.id);
  const containers = useContainers(facts.id);
  const save = useSavePackingList(facts.id);
  const finalize = useFinalizePackingList(facts.id);
  const write = useOpsWrite(facts, onResolved);
  const ui = useUiT();
  const outcome = useDraftOutcome(packingOutcomeNormaliser);
  const [draftedIds, setDraftedIds] = useState<string[]>([]);
  const [draftedMarks, setDraftedMarks] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [dirty, setDirty] = useState(false);
  // Counts edits: a save whose refetch settles late must not wipe what was typed meanwhile.
  const edits = useRef(0);
  const [labelsOpen, setLabelsOpen] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [serverRows, setServerRows] = useState<Record<string, Record<string, string>>>({});
  const [listError, setListError] = useState<string | null>(null);
  const [revising, setRevising] = useState(false);
  const [checksOpen, setChecksOpen] = useState(true);
  const draftKey = `packing-${facts.id}`;
  // A draft kept across a session expiry wins over the server's copy (read once).
  const [kept] = useState(() => (typeof window === "undefined" ? null : takeSavedDraft<Draft>(draftKey)));
  // Load once from the server; later refetches don't clobber edits (state from data during render).
  if (pl.data && draft === null) {
    // This editor replaces the entire list. A background refresh must never advance
    // the precondition of a snapshot the user is still editing.
    setDraft(kept ? { ...kept, baseEtag: kept.baseEtag ?? etagFor(0) } : draftFrom(pl.data, pl.data.shipmentEtag ?? etagFor(facts.version)));
    if (kept) setDirty(true);
  }
  useUnsavedWork(draftKey, dirty ? draft : null);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const final = pl.data?.status === "final";
  const readOnly = !canWrite || final;
  const lines = useMemo(() => [...facts.lines].sort((a, b) => a.line_no - b.line_no), [facts.lines]);
  const boxes = useMemo(() => (containers.data ?? []).filter((c) => c.container_number), [containers.data]);
  const numbers = useMemo(() => Object.fromEntries((containers.data ?? []).map((c) => [c.id, c.container_number])), [containers.data]);
  const contents = useMemo(() => (containers.data ?? []).flatMap((c) => c.contents ?? []), [containers.data]);

  const rows = useMemo(() => draft?.rows ?? [], [draft]);
  // The drafted rows still in the grid: deleting one lowers the count.
  const draftedRows = useMemo(() => rows.filter((r) => draftedIds.includes(r.id)).length, [rows, draftedIds]);
  const writeRows = useMemo(() => rows.filter((r) => !isBlank(r)).map(toWriteFromRow), [rows]);
  const assessment = useMemo(() => assessPacking(writeRows, lines, contents, { net_kg: draft?.net || null, gross_kg: draft?.gross || null, volume_m3: draft?.volume || null }, numbers), [writeRows, lines, contents, draft?.net, draft?.gross, draft?.volume, numbers]);
  const reported: PackingCheck[] = dirty || !pl.data?.exists ? assessment.checks : (pl.data.checks as PackingCheck[]);
  // Also protect saved drafts returned by a server that only flagged the override.
  const weightError = assessment.checks.find((x) => x.code === "gross_total_below_net");
  const checks = weightError && !reported.some((x) => x.code === weightError.code) ? [weightError, ...reported] : reported;
  const body = useMemo(
    () => ({
      packages: writeRows,
      shipping_marks: n(draft?.marks ?? ""),
      notes: n(draft?.notes ?? ""),
      total_net_weight_kg: n(draft?.net ?? ""),
      total_gross_weight_kg: n(draft?.gross ?? ""),
      total_volume_m3: n(draft?.volume ?? ""),
      override_reason: n(draft?.reason ?? ""),
    }),
    [writeRows, draft],
  );
  const listIssues = validatePackingList(body);
  const rowIssues = writeRows.map((r) => validateRow(r));
  const invalidRows = rowIssues.filter((e) => Object.keys(e).length).length;

  const update = (patch: Partial<Draft>) => {
    edits.current += 1;
    setDraft((d) => (d ? { ...d, ...patch } : d));
    setDirty(true);
  };

  const doSave = useCallback(
    async (extra: { revision_reason?: string } = {}) => {
      if (!draft || readOnly && !extra.revision_reason) return false;
      setListError(null);
      if (listIssues.length || invalidRows) {
        setListError(listIssues.length ? t(`packingForm.list.${listIssues[0].code}`, listIssues[0].code === "ranges_overlap" ? { a: listIssues[0].a, b: listIssues[0].b } : {}) : t("packingForm.fixRows", { count: invalidRows }));
        return false;
      }
      const editsAtSave = edits.current;
      try {
        const r = await write.run((ifMatch) => save.mutateAsync({ body: { ...body, ...extra } as never, opts: { ifMatch } }), draft.baseEtag);
        if (!r) return false;
        outcome.saved({ ...body, ...extra });
        setSavedAt(Date.now());
        // mutateAsync settles after the post-save refetch: an edit made meanwhile stays in the grid, unsaved.
        // Row errors from an earlier refused save are out of date once the server accepted the list.
        setServerRows({});
        if (edits.current === editsAtSave) {
          setDraftedIds([]);
          setDraftedMarks(null);
          setDirty(false);
          setDraft(draftFrom(r.data, r.etag ?? draft.baseEtag));
        } else if (r.etag) {
          const baseEtag = r.etag;
          setDraft((current) => current && { ...current, baseEtag });
        }
        return r;
      } catch (e) {
        if (e instanceof ApiError && e.kind === "validation") {
          const byRow: Record<string, Record<string, string>> = {};
          const kept = rows.filter((x) => !isBlank(x));
          for (const [path, msg] of Object.entries(e.fieldErrors)) {
            const m = /^packages\.(\d+)\.(\w+)$/.exec(path);
            if (m && kept[Number(m[1])]) {
              const row = kept[Number(m[1])];
              (byRow[row.id] ??= {})[FIELD_OF[m[2]] ?? m[2]] = msg;
            }
          }
          setServerRows(byRow);
          setListError(t("packingForm.serverRows", { count: Object.keys(byRow).length || 1 }));
        } else if (errorCode(e) === "line_not_found" || errorCode(e) === "container_not_found") {
          const row = Number(errorDetails(e).row ?? -1);
          setListError(`${errorText(e)}${row >= 0 ? ` ${t("packingForm.atRow", { row: row + 1 })}` : ""}`);
        } else setListError(errorText(e));
        return false;
      }
    },
    [draft, readOnly, listIssues, invalidRows, write, save, body, rows, t, errorText, outcome],
  );

  const blocking = checks.filter((x) => x.blocking).length;
  const canFinalize = !readOnly && !blocking && (dirty ? writeRows.length > 0 : !!pl.data?.can_finalize);
  const doFinalize = async () => {
    if (!canFinalize) {
      setChecksOpen(true);
      return;
    }
    if (!draft) return;
    let savedEtag = draft.baseEtag;
    if (dirty) {
      const editsBefore = edits.current;
      const saved = await doSave();
      if (!saved) return;
      savedEtag = saved.etag ?? draft.baseEtag;
      // An edit typed while the save's refetch ran is not saved: finalize only what was saved, the person saves again first.
      if (edits.current !== editsBefore) return;
    }
    try {
      const r = await write.run((ifMatch) => finalize.mutateAsync({ opts: { ifMatch } }), savedEtag);
      if (r) {
        toast(t("packingList.finalized", { revision: r.data.packing_list.revision }), { tone: "ok", description: t("packingList.awaitingApproval"), action: r.data.approval_id ? { label: t("packingForm.openApprovals"), onClick: () => router.push(`/approvals?id=${r.data.approval_id}`) } : undefined });
        setDraft(draftFrom(r.data.packing_list, r.etag ?? savedEtag));
      }
    } catch (e) {
      setChecksOpen(true);
      toast(errorText(e), { tone: "block" });
    }
  };

  useShortcut(canWrite && !final ? { id: "packing-save", keys: "mod+s", group: "records", label: t("shortcuts.save"), allowInInput: true, run: (e) => (e.preventDefault(), void doSave()) } : null);
  useShortcut(canWrite && !final ? { id: "packing-finalize", keys: "mod+enter", group: "records", label: t("shortcuts.finalize"), allowInInput: true, run: () => void doFinalize() } : null);

  const columns: GridColumn<Row>[] = useMemo(() => {
    const issue = (field: keyof PackageRowWrite) => (value: string, row: Row) => {
      const server = serverRows[row.id]?.[FIELD_OF[field] as string];
      if (server) return server;
      if (isBlank(row)) return null;
      const code = validateRow(toWriteFromRow(row))[field];
      return code ? issueText(t, code) : null;
    };
    return [
      { key: "line", header: t("packingForm.col.line"), type: "select", width: 200, required: true, options: lines.map((l) => ({ value: l.id, label: `#${l.line_no} ${l.description}` })), aliases: ["line", "line no", "item"], validate: issue("shipment_line_id") },
      { key: "container", header: t("packingForm.col.container"), type: "select", width: 150, options: boxes.map((c) => ({ value: c.id, label: formatContainerNumber(c.container_number!) })), aliases: ["container", "cntr", "container no"] },
      { key: "from", header: t("packingForm.col.from"), type: "number", width: 76, required: true, min: "1", aliases: ["from", "pkg from", "start"], validate: issue("package_from") },
      { key: "to", header: t("packingForm.col.to"), type: "number", width: 76, required: true, min: "1", aliases: ["to", "pkg to", "end"], validate: issue("package_to") },
      { key: "count", header: t("packingForm.col.count"), type: "computed", width: 70, scale: 0, compute: (r) => (r.from && r.to && Number(r.to) >= Number(r.from) ? String(rowCount({ package_from: Number(r.from), package_to: Number(r.to) })) : null), total: true },
      { key: "type", header: t("packingForm.col.type"), type: "text", width: 90, aliases: ["package", "pkg type", "type"] },
      { key: "marks", header: t("packingForm.col.marks"), type: "text", width: 140, aliases: ["marks", "shipping marks"] },
      { key: "batch", header: t("packingForm.col.batch"), type: "text", width: 100, aliases: ["batch", "lot"] },
      { key: "pallet", header: t("packingForm.col.pallet"), type: "text", width: 80, aliases: ["pallet", "pallet no"] },
      { key: "qty", header: t("packingForm.col.qty"), type: "decimal", scale: 4, width: 96, min: "0", aliases: ["qty", "quantity", "qty/pkg"], validate: issue("quantity_per_package") },
      { key: "qtyUnit", header: t("packingForm.col.qtyUnit"), type: "select", width: 80, options: ["KGM", "LTR", "MTQ", "PCE", "NAR", "SET", "MTR", "TNE"].map((u) => ({ value: u, label: u })), validate: issue("quantity_unit") },
      { key: "net", header: t("packingForm.col.net"), type: "decimal", scale: 4, width: 92, min: "0", aliases: ["nw", "net", "net weight"], validate: issue("net_weight_per_package") },
      { key: "gross", header: t("packingForm.col.gross"), type: "decimal", scale: 4, width: 92, min: "0", aliases: ["gw", "gross", "gross weight"], validate: issue("gross_weight_per_package") },
      { key: "wUnit", header: t("packingForm.col.wUnit"), type: "select", width: 72, options: ["KGM", "LBR", "GRM", "TNE"].map((u) => ({ value: u, label: u })), validate: issue("weight_unit") },
      { key: "l", header: t("packingForm.col.l"), type: "decimal", scale: 3, width: 70, aliases: ["length", "l"], validate: issue("length") },
      { key: "w", header: t("packingForm.col.w"), type: "decimal", scale: 3, width: 70, aliases: ["width", "w"] },
      { key: "h", header: t("packingForm.col.h"), type: "decimal", scale: 3, width: 70, aliases: ["height", "h"] },
      { key: "dUnit", header: t("packingForm.col.dUnit"), type: "select", width: 72, options: ["CMT", "MTR", "MMT", "INH", "FOT"].map((u) => ({ value: u, label: u })), validate: issue("dimension_unit") },
      { key: "vol", header: t("packingForm.col.vol"), type: "decimal", scale: 4, width: 86, aliases: ["cbm", "volume", "m3"], validate: issue("volume_per_package") },
      { key: "vUnit", header: t("packingForm.col.vUnit"), type: "select", width: 72, options: ["MTQ", "LTR", "FTQ"].map((u) => ({ value: u, label: u })), validate: issue("volume_unit") },
      { key: "netKg", header: t("packingForm.col.netKg"), type: "computed", scale: 2, width: 100, compute: (r) => (isBlank(r) || !r.from || !r.to ? null : rowTotals(toWriteFromRow(r)).netKg), total: true },
      { key: "grossKg", header: t("packingForm.col.grossKg"), type: "computed", scale: 2, width: 100, compute: (r) => (isBlank(r) || !r.from || !r.to ? null : rowTotals(toWriteFromRow(r)).grossKg), total: true },
      { key: "m3", header: t("packingForm.col.m3"), type: "computed", scale: 3, width: 84, compute: (r) => (isBlank(r) || !r.from || !r.to ? null : rowTotals(toWriteFromRow(r)).volumeM3), total: true },
    ];
  }, [t, lines, boxes, serverRows]);

  const addSuggestion = (sg: PackingSuggestion) => {
    const next = rowsFromSuggestion(sg, nextPackageNumber(writeRows)).map(toRow);
    update({ rows: [...rows.filter((r) => !isBlank(r)), ...next] });
    toast(t("packingForm.added", { count: next.length }), { tone: "ok" });
  };

  const saveState: SaveState = save.isPending ? { status: "saving" } : listError ? { status: "error", retry: () => void doSave() } : dirty ? { status: "dirty" } : savedAt ? { status: "saved", at: savedAt } : { status: "idle" };
  const suggestions = pl.data?.suggestions ?? [];
  const overridden = hasOverride(body);
  const c = assessment.computed;

  return (
    <>
      <FocusBar
        title={t("packingList.titleFor", { ref: facts.ref })}
        subtitle={facts.customer_name}
        save={canWrite ? saveState : undefined}
        doneHref={`/shipments/${facts.ref}/containers`}
        actions={
          <div className="flex items-center gap-1.5">
            {pl.data && <StatusText tone={final ? "ok" : "info"} className="max-md:hidden">{final ? t("packingList.finalRev", { revision: pl.data.revision }) : t("packingList.state.draft")}</StatusText>}
            <Button size="sm" variant="secondary" onClick={() => setLabelsOpen(true)} disabled={!pl.data?.exists} title={pl.data?.exists ? undefined : t("labels.saveFirst")}>
              {t("labels.action")}
            </Button>
            {canWrite && !final && (
              <Button size="sm" variant="secondary" onClick={() => void doSave()} disabled={!dirty} loading={save.isPending} className="max-md:hidden" aria-keyshortcuts="Meta+S">
                {t("packingForm.save")}
              </Button>
            )}
            {canWrite && !final && (
              <Button size="sm" variant="primary" onClick={doFinalize} disabled={!canFinalize} loading={finalize.isPending} className="max-md:hidden">
                {t("packingList.finalize")}
              </Button>
            )}
            {canWrite && (
              <DropdownMenu
                label={t("packingForm.more")}
                trigger={<IconButton label={t("packingForm.more")} icon={<IconMore size={16} />} />}
                items={[
                  ...(final ? [{ key: "revise", label: t("packingForm.revise"), onSelect: () => setRevising(true) }] : []),
                  ...(!final
                    ? [
                        { key: "renumber", label: t("packingForm.renumber"), onSelect: () => update({ rows: renumber(writeRows).map(toRow) }) },
                        { key: "split", label: t("packingForm.splitLast"), disabled: !writeRows.length, onSelect: () => {
                            const last = writeRows[writeRows.length - 1];
                            const at = Math.floor((last.package_from + last.package_to + 1) / 2);
                            const parts = splitRow(last, at);
                            if (parts) update({ rows: [...rows.filter((r) => !isBlank(r)).slice(0, -1), ...parts.map(toRow)] });
                          } },
                      ]
                    : []),
                ]}
              />
            )}
          </div>
        }
      />
      <main data-screen="SHP-11" className="mx-auto flex w-full max-w-[1880px] flex-col gap-5 px-4 pb-32 pt-5 md:px-6 md:pb-10">
        <ClosedNotice facts={facts} />
        {pl.data && !pl.data.exists && (
          <p data-testid="labels-hint" className="m-0 text-[12.5px] text-ink-4">
            {t("labels.action")}: {t("labels.saveFirst")}
          </p>
        )}
        {!pl.data || !draft ? (
          pl.error ? <ErrorPanel error={pl.error} onRetry={() => pl.refetch()} /> : <GridSkeleton />
        ) : (
          <>
            {final && (
              <Callout tone="ok" title={t("packingForm.finalTitle", { revision: pl.data.revision })} action={canWrite ? <Button size="sm" onClick={() => setRevising(true)}>{t("packingForm.revise")}</Button> : undefined}>
                {t("packingForm.finalBody")}
              </Callout>
            )}
            {pl.data.revision_reason && !final && <p className="m-0 text-[13px] text-ink-3">{t("packingForm.revisedBecause", { reason: pl.data.revision_reason })}</p>}
            {listError && <Callout tone="block">{listError}</Callout>}

            <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
              <div className="flex min-w-0 flex-col gap-4">
                {!pl.data.exists && !dirty && (
                  <Callout tone="info" title={t("packingForm.newTitle")}>
                    {suggestions.length ? t("packingForm.newBodySuggestions") : t("packingForm.newBody")}
                  </Callout>
                )}
                {(draftedRows > 0 || (draftedMarks !== null && draft.marks === draftedMarks)) && (
                  <p data-testid="packing-draft-suggested" className="m-0 text-[12.5px] text-ink-3">
                    {[draftedRows > 0 ? t("packingForm.draftRows", { count: draftedRows }) : null, draftedMarks !== null && draft.marks === draftedMarks ? ui("ai.suggestedValue", { value: t("packingForm.shippingMarks") }) : null].filter(Boolean).join(" · ")}
                  </p>
                )}
                <GridEditor<Row>
                  label={t("packingForm.gridLabel")}
                  columns={columns}
                  rows={rows}
                  onChange={(next) => update({ rows: next })}
                  newRow={blankRow}
                  rowNoun={t("packingForm.rowNoun")}
                  readOnly={readOnly}
                  minRows={readOnly ? 0 : 3}
                  totals={() => [
                    { label: t("packingList.packages"), value: String(c.packages), emphasis: true },
                    { label: t("packingList.net"), value: c.net_weight_kg ? qty({ value: c.net_weight_kg, unit: "KGM" }) : "—" },
                    { label: t("packingList.gross"), value: c.gross_weight_kg ? qty({ value: c.gross_weight_kg, unit: "KGM" }) : "—", emphasis: true },
                    { label: t("packingForm.volume"), value: c.volume_m3 ? qty({ value: c.volume_m3, unit: "MTQ" }) : "—" },
                  ]}
                />

                <section aria-labelledby="pl-totals" className="rounded-card border border-hairline bg-panel p-4 shadow-raise md:p-5">
                  <h2 id="pl-totals" className="m-0 mb-1 text-heading font-semibold">
                    {t("packingForm.declared")}
                  </h2>
                  <p className="m-0 mb-4 text-[12.5px] text-ink-4">{t("packingForm.declaredHelp")}</p>
                  <div className="grid gap-4 sm:grid-cols-3">
                    <NumberInput label={t("packingForm.netKg")} value={draft.net} onChange={(x) => update({ net: x })} scale={4} min="0" placeholder={trimZeros(c.net_weight_kg)} disabled={readOnly} suffix="kg" optional />
                    <NumberInput label={t("packingForm.grossKg")} value={draft.gross} onChange={(x) => update({ gross: x })} scale={4} min="0" placeholder={trimZeros(c.gross_weight_kg)} disabled={readOnly} suffix="kg" optional error={checks.some((x) => x.code === "gross_total_below_net") ? t("packingForm.list.gross_total_below_net") : undefined} />
                    <NumberInput label={t("packingForm.m3")} value={draft.volume} onChange={(x) => update({ volume: x })} scale={4} min="0" placeholder={trimZeros(c.volume_m3)} disabled={readOnly} suffix="m³" optional />
                  </div>
                  {overridden && (
                    <div className="mt-4">
                      <TextInput label={t("packingForm.overrideReason")} value={draft.reason} onChange={(x) => update({ reason: x })} required disabled={readOnly} error={listIssues.some((i) => i.code === "override_reason_required") ? t("packingForm.list.override_reason_required") : undefined} />
                    </div>
                  )}
                </section>

                <section aria-labelledby="pl-marks" className="grid gap-4 rounded-card border border-hairline bg-panel p-4 shadow-raise md:grid-cols-2 md:p-5">
                  <h2 id="pl-marks" className="sr-only">
                    {t("packingForm.marksNotes")}
                  </h2>
                  <Textarea label={t("packingForm.shippingMarks")} value={draft.marks} onChange={(x) => update({ marks: x })} rows={4} disabled={readOnly} optional />
                  <Textarea label={t("packingForm.notes")} value={draft.notes} onChange={(x) => update({ notes: x })} rows={4} disabled={readOnly} optional />
                </section>
              </div>

              <aside className="flex min-w-0 flex-col gap-4 max-xl:order-first xl:sticky xl:top-16">
                <section aria-labelledby="pl-checks" className="rounded-card border border-hairline bg-panel shadow-raise" data-testid="packing-checks">
                  <button type="button" onClick={() => setChecksOpen((o) => !o)} aria-expanded={checksOpen} className="flex w-full items-center justify-between gap-2 px-4 py-3 text-start touch:min-h-11">
                    <h2 id="pl-checks" className="m-0 text-heading font-semibold">
                      {t("packingForm.checks")}
                    </h2>
                    <span className={cn("text-[12.5px] font-medium", blocking ? "text-block-ink" : checks.length ? "text-warn-ink" : "text-ok-ink")}>{checks.length ? t("packingForm.checksCount", { blocking, warnings: checks.length - blocking }) : t("packingList.allGood")}</span>
                  </button>
                  {checksOpen && checks.length > 0 && (
                    <ul className="m-0 flex list-none flex-col gap-2 border-t border-hairline px-4 py-3">
                      {[...checks].sort((a, b) => Number(b.blocking) - Number(a.blocking)).map((x, i) => (
                        <li key={`${x.code}-${i}`} className="flex gap-2 text-[13px]" data-code={x.code}>
                          <span className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", x.blocking ? "bg-block" : "bg-warn")} aria-hidden="true" />
                          <span>
                            <span className="sr-only">{x.blocking ? t("packingForm.blocking") : t("packingForm.warning")}: </span>
                            {x.code === "gross_total_below_net" ? t("packingForm.list.gross_total_below_net") : x.message ?? x.code}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {dirty && <p className="m-0 border-t border-hairline px-4 py-2 text-[12px] text-ink-4">{t("packingForm.liveChecks")}</p>}
                </section>

                {!readOnly && (
                  <section aria-labelledby="pl-sugg" className="rounded-card border border-hairline bg-panel p-4 shadow-raise">
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <h2 id="pl-sugg" className="m-0 text-heading font-semibold">
                        {t("packingForm.suggestions")}
                      </h2>
                      <FormDraftButton
                        kind="packing_list"
                        subject={{ type: "shipment", id: facts.id }}
                        outcome={outcome}
                        size="sm"
                        className="max-md:min-h-11"
                        current={() => packingDraftCurrent(draft.marks)}
                        apply={(picked) => {
                          const r = applyPackingDraft(picked, writeRows, new Set(lines.map((l) => l.id)));
                          const patch: Partial<Draft> = {};
                          const added = r.rows.map(toRow);
                          if (added.length) patch.rows = [...rows.filter((x) => !isBlank(x)), ...added];
                          if (r.shippingMarks !== null) patch.marks = r.shippingMarks;
                          if (!r.applied.length) return [];
                          update(patch);
                          setDraftedIds((ids) => [...ids, ...added.map((x) => x.id)]);
                          if (r.shippingMarks !== null) setDraftedMarks(r.shippingMarks);
                          return r.applied;
                        }}
                      />
                    </div>
                    {suggestions.length ? (
                      <ul className="m-0 flex list-none flex-col gap-2 p-0">
                        {suggestions.map((sg) => (
                          <li key={`${sg.shipment_line_id}-${sg.product_packing_id}`} className="flex items-center justify-between gap-3 rounded-control border border-hairline bg-subtle px-3 py-2">
                            <span className="min-w-0 text-[13px]">
                              <span className="mono me-1.5 text-ink-4">#{sg.line_no}</span>
                              {t("packingForm.suggestion", { packages: sg.packages, type: sg.package_type, name: sg.packing_name })}
                              {sg.gross_weight && <span className="block text-[12px] text-ink-4">{qty({ value: sg.gross_weight, unit: sg.weight_unit ?? "KGM" })}</span>}
                            </span>
                            <Button size="sm" variant="secondary" icon={<IconPlus size={13} />} onClick={() => addSuggestion(sg)}>
                              {t("packingForm.add")}
                            </Button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="m-0 flex items-start gap-2 text-[13px] text-ink-3">
                        <IconSpark size={14} className="mt-0.5 shrink-0 text-ink-4" />
                        {t("packingForm.noSuggestions")}
                      </p>
                    )}
                  </section>
                )}
              </aside>
            </div>

            {canWrite && !final && (
              <div className="fixed inset-x-0 bottom-0 z-30 flex gap-2 border-t border-line bg-panel/90 px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 backdrop-blur-xl md:hidden">
                <Button variant="secondary" className="h-11 flex-1" onClick={() => void doSave()} disabled={!dirty} loading={save.isPending}>
                  {t("packingForm.save")}
                </Button>
                <Button variant="primary" className="h-11 flex-1" onClick={doFinalize} disabled={!canFinalize} loading={finalize.isPending}>
                  {t("packingList.finalize")}
                </Button>
              </div>
            )}
          </>
        )}
      </main>
      {revising && (
        <ReviseDialog
          onClose={() => setRevising(false)}
          busy={save.isPending}
          onRevise={async (reason) => {
            const ok = await doSave({ revision_reason: reason });
            if (ok) {
              toast(t("packingForm.revised"), { tone: "ok" });
              setRevising(false);
            }
          }}
        />
      )}
      <LabelsDialog open={labelsOpen} onClose={() => setLabelsOpen(false)} shipmentId={facts.id} />
      {write.dialog}
    </>
  );
}

export function ReviseDialog({ onClose, onRevise, busy, title, body }: { onClose: () => void; onRevise: (reason: string) => void; busy: boolean; title?: string; body?: string }) {
  const t = useOpsT();
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  return (
    <Dialog
      open
      onClose={() => !busy && onClose()}
      size="sm"
      title={title ?? t("packingForm.reviseTitle")}
      description={body ?? t("packingForm.reviseBody")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t("actions.cancel")}
          </Button>
          <Button
            variant="primary"
            loading={busy}
            onClick={() => {
              setTried(true);
              if (reason.trim()) onRevise(reason.trim());
            }}
          >
            {t("packingForm.reviseConfirm")}
          </Button>
        </>
      }
    >
      <div className="px-5 py-4">
        <Textarea label={t("packingForm.reviseReason")} value={reason} onChange={setReason} required rows={3} maxLength={500} error={tried && !reason.trim() ? t("packingForm.reviseReasonRequired") : undefined} />
      </div>
    </Dialog>
  );
}
