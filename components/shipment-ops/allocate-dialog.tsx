// SHP-10 Allocate cargo to containers
"use client";

import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import type { ShipmentFacts } from "@/lib/api/shipment-ops/facts";
import {
  allocationByLine,
  containerLoad,
  formatContainerNumber,
  overAllocation,
  planAllocation,
  proRata,
  shortTypeLabel,
  useAddContent,
  useRemoveContent,
  useUpdateContent,
  type Container,
  type ContainerContent,
  type ShipmentLine,
} from "@/lib/api/containers";
import { Button, Callout, Dialog, DropdownMenu, IconButton, useToast } from "@/components/ui";
import { IconArrowRight, IconSpark } from "@/components/ui/icons";
import { LoadBar, errorCode, errorDetails, useOpsErrorText, useOpsT, useOpsWrite, qty } from "./shared";

type Proposal = Map<string, number>; // `${containerId}:${lineId}` → packages to add

const key = (c: string, l: string) => `${c}:${l}`;

/** Assign cargo lines (package counts, weights pro rata) to containers; one call per cell change. */
export function AllocateDialog({ facts, containers, onClose }: { facts: ShipmentFacts; containers: Container[]; onClose: () => void }) {
  const t = useOpsT();
  const toast = useToast();
  const errorText = useOpsErrorText();
  const write = useOpsWrite(facts);
  const add = useAddContent(facts.id);
  const update = useUpdateContent(facts.id);
  const remove = useRemoveContent(facts.id);
  const lines = useMemo(() => [...facts.lines].sort((a, b) => a.line_no - b.line_no), [facts.lines]);
  const contents = useMemo(() => containers.flatMap((c) => c.contents ?? []), [containers]);
  const allocation = allocationByLine(lines, contents);
  const [cellError, setCellError] = useState<{ cell: string; text: string } | null>(null);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [applying, setApplying] = useState(false);
  const [drag, setDrag] = useState<{ from: string; line: string } | null>(null);

  const contentOf = (containerId: string, lineId: string): ContainerContent | undefined => contents.find((x) => x.container_id === containerId && x.shipment_line_id === lineId);

  /** Set the packages of a line in a container to `n` (add, update or remove the content row). */
  const setCell = async (container: Container, line: ShipmentLine, n: number) => {
    const cell = key(container.id, line.id);
    setCellError(null);
    const existing = contentOf(container.id, line.id);
    if ((existing?.packages_count ?? 0) === n) return;
    const others = contents.filter((x) => x.shipment_line_id === line.id && x.id !== existing?.id);
    const weights = proRata(line, n);
    const over = overAllocation(line, [...others, { packages_count: n, gross_weight: weights.gross_weight == null ? null : String(weights.gross_weight), net_weight: weights.net_weight == null ? null : String(weights.net_weight), weight_unit: weights.weight_unit ?? null }]);
    if (over) {
      setCellError({ cell, text: t("container.overAllocated", { line: String(over.line_no), available: over.available, allocated: over.allocated, what: over.what }) });
      return;
    }
    try {
      await write.run<unknown>((ifMatch) => {
        if (existing && n === 0) return remove.mutateAsync({ containerId: container.id, contentId: existing.id, opts: { ifMatch } });
        if (existing) return update.mutateAsync({ containerId: container.id, contentId: existing.id, body: { packages_count: n, ...weights }, opts: { ifMatch } });
        return add.mutateAsync({ containerId: container.id, body: { shipment_line_id: line.id, packages_count: n, ...weights }, opts: { ifMatch } });
      });
    } catch (e) {
      const d = errorDetails(e);
      setCellError({ cell, text: errorCode(e) === "over_allocated" ? t("container.overAllocated", { line: String(d.line_no ?? line.line_no), available: String(d.available ?? ""), allocated: String(d.allocated ?? ""), what: String(d.what ?? "") }) : errorText(e) });
    }
  };

  /** Move a line's cargo from one container to another (one PATCH with container_id; merges into an existing row). */
  const move = async (fromId: string, toId: string, line: ShipmentLine) => {
    const source = contentOf(fromId, line.id);
    if (!source || fromId === toId) return;
    const target = contentOf(toId, line.id);
    try {
      await write.run<unknown>(async (ifMatch) => {
        if (!target) return update.mutateAsync({ containerId: fromId, contentId: source.id, body: { container_id: toId }, opts: { ifMatch } });
        const r = await update.mutateAsync({ containerId: toId, contentId: target.id, body: { packages_count: target.packages_count + source.packages_count, ...proRata(line, target.packages_count + source.packages_count) }, opts: { ifMatch } });
        return remove.mutateAsync({ containerId: fromId, contentId: source.id, opts: { ifMatch: r.etag ?? undefined } });
      });
      const to = containers.find((c) => c.id === toId);
      toast(t("allocate.moved", { line: line.line_no, number: to?.container_number ? formatContainerNumber(to.container_number) : t("containers.unnumberedOne") }), { tone: "ok" });
    } catch (e) {
      toast(errorText(e), { tone: "block" });
    }
  };

  const plan = () => {
    const rows = planAllocation({ lines, containers, contents });
    if (!rows.length) {
      toast(t("allocate.nothingToFill"), { tone: "info" });
      return;
    }
    setProposal(new Map(rows.map((r) => [key(r.container_id, r.shipment_line_id), r.packages_count])));
  };

  const applyProposal = async () => {
    if (!proposal) return;
    setApplying(true);
    try {
      for (const [k, n] of proposal) {
        const [cid, lid] = k.split(":");
        const c = containers.find((x) => x.id === cid)!;
        const l = lines.find((x) => x.id === lid)!;
        const now = contentOf(cid, lid)?.packages_count ?? 0;
        await setCell(c, l, now + n);
      }
      toast(t("allocate.filled"), { tone: "ok" });
      setProposal(null);
    } finally {
      setApplying(false);
    }
  };

  const cellControls = (c: (typeof containers)[number], line: (typeof allocation)[number]["line"]) => {
    const cur = contentOf(c.id, line.id);
    const cell = key(c.id, line.id);
    const proposed = proposal?.get(cell);
    return (
    <div className="flex items-center gap-1">
      <CellInput
        label={t("allocate.cellLabel", { line: line.line_no, number: c.container_number ?? t("containers.unnumberedOne") })}
        value={cur?.packages_count ?? 0}
        invalid={cellError?.cell === cell}
        onCommit={(n) => setCell(c, line, n)}
        draggable={!!cur?.packages_count}
        onDragStart={() => setDrag({ from: c.id, line: line.id })}
        onDragEnd={() => setDrag(null)}
      />
      {proposed !== undefined && <span className="whitespace-nowrap rounded-chip bg-action-tint px-1.5 py-0.5 text-[12px] font-medium tabular-nums text-action">+{proposed}</span>}
      {!!cur?.packages_count && containers.length > 1 && (
        <DropdownMenu
          label={t("allocate.moveTo")}
          trigger={<IconButton size="sm" label={t("allocate.moveFrom", { line: line.line_no })} icon={<IconArrowRight size={13} className="rtl:-scale-x-100" />} />}
          items={containers
            .filter((x) => x.id !== c.id)
            .map((x) => ({ key: x.id, label: t("allocate.moveToOne", { number: x.container_number ? formatContainerNumber(x.container_number) : t("containers.unnumberedOne") }), onSelect: () => void move(c.id, x.id, line) }))}
        />
      )}
    </div>
    );
  };

  return (
    <Dialog
      open
      onClose={() => !applying && onClose()}
      size="xl"
      title={t("allocate.title")}
      description={t("allocate.body")}
      footer={
        proposal ? (
          <>
            <Button variant="secondary" onClick={() => setProposal(null)} disabled={applying}>
              {t("allocate.discard")}
            </Button>
            <Button variant="primary" onClick={applyProposal} loading={applying}>
              {t("allocate.apply", { count: [...proposal.values()].reduce((a, b) => a + b, 0) })}
            </Button>
          </>
        ) : (
          <>
            <Button variant="secondary" icon={<IconSpark size={14} />} onClick={plan}>
              {t("allocate.fill")}
            </Button>
            <Button variant="primary" onClick={onClose}>
              {t("allocate.done")}
            </Button>
          </>
        )
      }
    >
      <div className="flex flex-col gap-4 px-5 py-4">
        {proposal && <Callout tone="info" title={t("allocate.proposalTitle")}>{t("allocate.proposalBody")}</Callout>}
        {cellError && (
          <p role="alert" className="m-0 rounded-control border border-block-line bg-block-tint px-3 py-2 text-[13px] text-block-ink">
            {cellError.text}
          </p>
        )}
        <div className="overflow-x-auto rounded-card border border-hairline max-md:hidden">
          <table className="w-full border-collapse text-[13px]" style={{ minWidth: 260 + containers.length * 150 }}>
            <caption className="sr-only">{t("allocate.title")}</caption>
            <thead>
              <tr className="border-b border-hairline bg-subtle text-[12px] text-ink-4">
                <th scope="col" className="sticky start-0 z-10 min-w-[220px] bg-subtle px-3 py-2 text-start font-medium">
                  {t("allocation.line")}
                </th>
                {containers.map((c) => (
                  <th key={c.id} scope="col" className="min-w-[140px] px-3 py-2 text-start font-medium">
                    <span className="mono block text-[12.5px] text-ink">{c.container_number ? formatContainerNumber(c.container_number) : t("containers.unnumberedOne")}</span>
                    <span className="block text-ink-4">{shortTypeLabel(c.size_type)}</span>
                  </th>
                ))}
                <th scope="col" className="px-3 py-2 text-end font-medium">{t("allocation.remaining")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {allocation.map((a) => (
                <tr key={a.line.id}>
                  <th scope="row" className="sticky start-0 z-10 bg-panel px-3 py-2 text-start font-normal">
                    <span className="flex items-baseline gap-2">
                      <span className="mono text-ink-4">#{a.line.line_no}</span>
                      <span className="line-clamp-2 text-ink">{a.line.description}</span>
                    </span>
                    <span className="text-[12px] text-ink-4">
                      {a.line.packages_count !== null ? t("allocate.linePackages", { count: a.line.packages_count, type: a.line.package_type ?? "" }) : t("allocate.noCount")}
                      {a.line.gross_weight && ` · ${qty({ value: a.line.gross_weight, unit: a.line.weight_unit ?? "KGM" })}`}
                    </span>
                  </th>
                  {containers.map((c) => {
                    const cell = key(c.id, a.line.id);
                    return (
                      <td
                        key={c.id}
                        className={cn("px-2 py-1.5 align-middle", cellError?.cell === cell && "bg-block-tint/50", drag && drag.line === a.line.id && drag.from !== c.id && "bg-action-tint/40")}
                        onDragOver={(e) => {
                          if (drag && drag.line === a.line.id && drag.from !== c.id) e.preventDefault();
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          if (drag && drag.line === a.line.id) void move(drag.from, c.id, a.line);
                          setDrag(null);
                        }}
                      >
                        {cellControls(c, a.line)}
                      </td>
                    );
                  })}
                  <td className={cn("px-3 py-2 text-end tabular-nums", a.over ? "font-medium text-block-ink" : a.remaining ? "text-warn-ink" : "text-ok-ink")}>{a.over ? t("allocation.over") : (a.remaining ?? "—")}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-hairline bg-subtle">
                <th scope="row" className="sticky start-0 z-10 bg-subtle px-3 py-2 text-start text-[12px] font-medium text-ink-4">
                  {t("allocate.load")}
                </th>
                {containers.map((c) => {
                  const load = containerLoad(c, c.contents ?? []);
                  return (
                    <td key={c.id} className="px-3 py-2">
                      <LoadBar label={t("packingList.gross") + " · " + t("loadPlan.typicalHint")} ratio={load.grossRatio}
                        value={load.grossRatio === null || !load.loadedKg || !load.maxGrossKg ? "—" : t("loadPlan.of", {
                          used: qty({ value: load.loadedKg, unit: "KGM" }),
                          capacity: qty({ value: load.maxGrossKg, unit: "KGM" }),
                          pct: Math.round(load.grossRatio * 100),
                        })} />
                    </td>
                  );
                })}
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
        <ul className="m-0 flex list-none flex-col gap-3 p-0 md:hidden" aria-label={t("allocate.title")}>
          {allocation.map((a) => (
            <li key={a.line.id} className="overflow-hidden rounded-card border border-hairline">
              <div className="flex items-start justify-between gap-3 border-b border-hairline bg-subtle px-3 py-2.5">
                <span className="min-w-0">
                  <span className="flex items-baseline gap-2 text-[13px]">
                    <span className="mono text-ink-4">#{a.line.line_no}</span>
                    <span className="line-clamp-2 text-ink">{a.line.description}</span>
                  </span>
                  <span className="text-[12px] text-ink-4">
                    {a.line.packages_count !== null ? t("allocate.linePackages", { count: a.line.packages_count, type: a.line.package_type ?? "" }) : t("allocate.noCount")}
                  </span>
                </span>
                <span className={cn("shrink-0 text-[12.5px] tabular-nums", a.over ? "font-medium text-block-ink" : a.remaining ? "text-warn-ink" : "text-ok-ink")}>
                  {t("allocation.remaining")}: {a.over ? t("allocation.over") : (a.remaining ?? "—")}
                </span>
              </div>
              <ul className="m-0 list-none divide-y divide-hairline p-0">
                {containers.map((c) => (
                  <li key={c.id} className={cn("flex items-center justify-between gap-3 px-3 py-2", cellError?.cell === key(c.id, a.line.id) && "bg-block-tint/50")}>
                    <span className="min-w-0 text-[12.5px]">
                      <span className="mono block text-ink">{c.container_number ? formatContainerNumber(c.container_number) : t("containers.unnumberedOne")}</span>
                      <span className="block text-ink-4">{shortTypeLabel(c.size_type)}</span>
                    </span>
                    {cellControls(c, a.line)}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
        <p className="m-0 text-[12px] text-ink-4">{t("allocate.help")}</p>
      </div>
      {write.dialog}
    </Dialog>
  );
}

function CellInput({ label, value, invalid, onCommit, draggable, onDragStart, onDragEnd }: { label: string; value: number; invalid: boolean; onCommit: (n: number) => void; draggable: boolean; onDragStart: () => void; onDragEnd: () => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const n = draft.trim() === "" ? 0 : Number(draft);
    setDraft(null);
    if (Number.isInteger(n) && n >= 0 && n <= 1_000_000) onCommit(n);
  };
  return (
    <input
      aria-label={label}
      inputMode="numeric"
      value={draft ?? String(value || "")}
      placeholder="0"
      onChange={(e) => setDraft(e.target.value.replace(/[^\d]/g, ""))}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.currentTarget as HTMLInputElement).blur();
        if (e.key === "Escape" && draft !== null) {
          e.stopPropagation();
          setDraft(null);
        }
      }}
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      aria-invalid={invalid || undefined}
      className={cn(
        "h-8 w-20 rounded-control border bg-panel px-2 text-end text-[13px] tabular-nums text-ink outline-none placeholder:text-ink-5 focus-visible:border-action focus-visible:ring-2 focus-visible:ring-action/25 touch:h-11",
        invalid ? "border-block" : "border-control",
        draggable && "cursor-grab",
      )}
    />
  );
}
