// SHP-03e Containers and packing
"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { useShipmentFacts, type ShipmentFacts } from "@/lib/api/shipment-ops/facts";
import { allocationByLine, allocationComplete, describeContainerType, formatContainerNumber, shortTypeLabel, toContainerView, totalTeu, useArchiveContainer, useContainers, vgmState, type Container } from "@/lib/api/containers";
import { packingSummary, useFinalizePackingList, usePackingList } from "@/lib/api/packing-lists";
import { vgmProgress } from "@/lib/api/vgm";
import { useStreamEvent } from "@/lib/api/stream";
import { PageBody } from "@/components/shell/panel";
import { useShortcut } from "@/components/shell/shortcuts";
import { ArchiveDialog, StatusText } from "@/components/patterns";
import { Button, ButtonLink, Countdown, DropdownMenu, EmptyState, IconButton, Tooltip, useToast } from "@/components/ui";
import { IconAlert, IconBox, IconContainer, IconEdit, IconMore, IconPlus, IconRefresh, IconTrash } from "@/components/ui/icons";
import { AllocateDialog } from "./allocate-dialog";
import { ContainerDrawer } from "./container-drawer";
import { VgmDialog } from "./vgm-dialog";
import { LoadPlanPanel } from "./load-plan-panel";
import { FactsGate, LoadBar, OpsCard, OpsTabHeader, TabSkeleton, useOpsErrorText, useOpsT, useOpsWrite, qty, useOpsCanWrite, useOpsBarBottom, ClosedNotice } from "./shared";
import { useCutoffs } from "./use-cutoffs";

export function ContainersPage({ refId }: { refId: string }) {
  const t = useOpsT();
  const facts = useShipmentFacts(refId);
  return (
    <>
      <OpsTabHeader refId={refId} tab="containers" facts={facts.data} />
      <FactsGate query={facts} refId={refId} skeleton={<TabSkeleton label={t("containers.loading")} />}>
        {(f) => <ContainersTab facts={f} />}
      </FactsGate>
    </>
  );
}

type Open = { kind: "container"; container: Container | null } | { kind: "vgm"; container: Container } | { kind: "allocate" } | { kind: "remove"; container: Container } | null;

const kg = (v: string | null) => (v ? qty({ value: v, unit: "KGM" }) : null);

export function ContainersTab({ facts }: { facts: ShipmentFacts }) {
  const t = useOpsT();
  const barBottom = useOpsBarBottom();
  const toast = useToast();
  const canWrite = useOpsCanWrite(facts);
  const containers = useContainers(facts.id);
  const packing = usePackingList(facts.id);
  const { views } = useCutoffs(facts);
  const write = useOpsWrite(facts);
  const archive = useArchiveContainer(facts.id);
  const finalize = useFinalizePackingList(facts.id);
  const errorText = useOpsErrorText();
  const [open, setOpen] = useState<Open>(null);
  const [flash, setFlash] = useState<string | null>(null);
  useStreamEvent("shipment.container", (e) => {
    const id = (e.payload?.container_id as string | undefined) ?? e.subject_id;
    setFlash(id ?? null);
    window.setTimeout(() => setFlash(null), 1500);
  });
  const fcl = facts.is_fcl && facts.mode === "sea";
  const list = useMemo(() => containers.data ?? [], [containers.data]);
  const contents = useMemo(() => list.flatMap((c) => c.contents ?? []), [list]);
  const allocation = useMemo(() => allocationByLine(facts.lines, contents), [facts.lines, contents]);
  const vgm = vgmProgress(list);
  const pl = packingSummary(packing.data);
  const vgmCutoff = views.find((v) => v.kind === "vgm");
  const packed = allocation.reduce((n, a) => n + a.packed, 0);
  const total = facts.lines.reduce((n, l) => n + (l.packages_count ?? 0), 0);

  useShortcut(canWrite && fcl ? { id: "ops-container-add", keys: "n", group: "records", label: t("shortcuts.addContainer"), run: () => setOpen({ kind: "container", container: null }) } : null);
  useShortcut(canWrite && fcl && list.length ? { id: "ops-allocate", keys: "a", group: "records", label: t("shortcuts.allocate"), run: () => setOpen({ kind: "allocate" }) } : null);

  if (containers.isPending) return <TabSkeleton label={t("containers.loading")} />;
  if (containers.error)
    return (
      <PageBody>
        <OpsCard title={t("containers.title")}>
          <p className="m-0 text-ink-3">{t("containers.loadFailed")}</p>
          <Button className="mt-3" onClick={() => containers.refetch()} icon={<IconRefresh size={14} />}>
            {t("actions.retry")}
          </Button>
        </OpsCard>
      </PageBody>
    );

  return (
    <PageBody className="pb-28 md:pb-10">
      <div data-screen="SHP-03e" className="flex flex-col gap-5">
        <ClosedNotice facts={facts} />
        {/* summary */}
        <section aria-label={t("containers.summary")} className="grid grid-cols-2 gap-3 wide:grid-cols-4">
          <SummaryTile label={t("containers.tile.containers")} value={fcl ? t("containers.countTeu", { count: list.length, teu: totalTeu(list) }) : t("containers.lcl")} />
          {fcl ? (
            <SummaryTile label={t("containers.tile.packed")} value={total ? t("containers.packedOf", { packed, total }) : t("containers.noPackages")} tone={allocation.some((a) => a.over) ? "block" : allocationComplete(allocation) ? "ok" : undefined} />
          ) : (
            <SummaryTile label={t("containers.tile.cargo")} value={t("containers.packagesTotal", { count: total })} />
          )}
          <SummaryTile
            label={t("containers.tile.vgm")}
            value={fcl ? t("containers.vgmOf", { submitted: vgm.submitted, total: vgm.containers }) : t("containers.notNeeded")}
            tone={vgm.complete ? "ok" : undefined}
            extra={fcl && vgmCutoff?.at && !vgmCutoff.done ? <Countdown to={vgmCutoff.at} placeTimeZone={facts.pol.timezone} placeLabel={facts.pol.name} /> : vgm.unnumbered ? <span className="text-[12px] text-warn-ink">{t("containers.unnumbered", { count: vgm.unnumbered })}</span> : null}
          />
          <SummaryTile
            label={t("containers.tile.packing")}
            value={t(`packingList.state.${pl.state}`)}
            tone={pl.blocking ? "block" : pl.state === "final" ? "ok" : pl.warnings ? "warn" : undefined}
            extra={pl.state !== "none" && (pl.blocking || pl.warnings) ? <span className="text-[12px] text-ink-4">{t("packingList.checksCount", { blocking: pl.blocking, warnings: pl.warnings })}</span> : null}
          />
        </section>

        <div className="grid items-start gap-5 wide:grid-cols-[minmax(0,1fr)_minmax(320px,380px)]">
          <div className="flex min-w-0 flex-col gap-5">
            {fcl ? (
              <OpsCard
                id="containers"
                title={t("containers.boxes")}
                meta={list.length ? t("containers.count", { count: list.length }) : undefined}
                actions={
                  canWrite && (
                    <div className="flex items-center gap-1.5 max-md:hidden">
                      {list.length > 0 && (
                        <Button size="sm" variant="secondary" icon={<IconBox size={14} />} onClick={() => setOpen({ kind: "allocate" })} aria-keyshortcuts="A">
                          {t("containers.allocate")}
                        </Button>
                      )}
                      <Button size="sm" variant="action" icon={<IconPlus size={14} />} onClick={() => setOpen({ kind: "container", container: null })} aria-keyshortcuts="N">
                        {t("containers.add")}
                      </Button>
                    </div>
                  )
                }
                bodyClassName={list.length ? "p-3 md:p-4" : undefined}
              >
                {list.length ? (
                  <ul className={cn("m-0 grid list-none gap-3 p-0 lg:grid-cols-2", list.length > 2 && "ultra:grid-cols-3")}>
                    {list.map((c, i) => (
                      <ContainerCard
                        key={c.id}
                        index={i}
                        facts={facts}
                        container={c}
                        canWrite={canWrite}
                        flash={flash === c.id}
                        onEdit={() => setOpen({ kind: "container", container: c })}
                        onVgm={() => setOpen({ kind: "vgm", container: c })}
                        onAllocate={() => setOpen({ kind: "allocate" })}
                        onRemove={() => setOpen({ kind: "remove", container: c })}
                      />
                    ))}
                  </ul>
                ) : (
                  <EmptyState title={t("containers.emptyTitle")} drawing="ship" compact action={canWrite ? <Button variant="primary" onClick={() => setOpen({ kind: "container", container: null })}>{t("containers.add")}</Button> : undefined}>
                    {t("containers.emptyBody")}
                  </EmptyState>
                )}
              </OpsCard>
            ) : (
              <OpsCard id="containers" title={t("containers.boxes")}>
                <p className="m-0 text-[13.5px] text-ink-3">{facts.mode === "air" ? t("containers.airNote") : t("containers.lclNote")}</p>
              </OpsCard>
            )}

            {fcl && facts.lines.length > 0 && <AllocationTable facts={facts} rows={allocation} canWrite={canWrite && list.length > 0} onAllocate={() => setOpen({ kind: "allocate" })} />}
          </div>

          <PackingCard
            refId={facts.ref}
            data={packing.data}
            loading={packing.isPending}
            canWrite={canWrite}
            finalizing={finalize.isPending}
            onFinalize={async () => {
              try {
                const r = await write.run((ifMatch) => finalize.mutateAsync({ opts: { ifMatch } }));
                if (r) toast(t("packingList.finalized", { revision: r.data.packing_list.revision }), { tone: "ok", description: t("packingList.awaitingApproval") });
              } catch (e) {
                toast(errorText(e), { tone: "block" });
              }
            }}
          />
        </div>

        {/* After the lists: it loads on its own, so it must never push the container cards while someone is using them. */}
        {fcl && <LoadPlanPanel shipmentId={facts.id} />}
      </div>

      {canWrite && fcl && (
        <div className={cn("fixed inset-x-0 z-30 flex gap-2 border-t border-line bg-panel/90 px-4 py-3 backdrop-blur-xl md:hidden", barBottom)}>
          {list.length > 0 && (
            <Button variant="secondary" className="h-11 flex-1" onClick={() => setOpen({ kind: "allocate" })}>
              {t("containers.allocate")}
            </Button>
          )}
          <Button variant="primary" className="h-11 flex-1" onClick={() => setOpen({ kind: "container", container: null })}>
            {t("containers.add")}
          </Button>
        </div>
      )}

      {open?.kind === "container" && <ContainerDrawer facts={facts} container={open.container} others={list} onClose={() => setOpen(null)} />}
      {open?.kind === "vgm" && <VgmDialog facts={facts} container={open.container} onClose={() => setOpen(null)} onEditContainer={() => setOpen({ kind: "container", container: open.container })} />}
      {open?.kind === "allocate" && <AllocateDialog facts={facts} containers={list} onClose={() => setOpen(null)} />}
      {open?.kind === "remove" && (
        <ArchiveDialog
          open
          onClose={() => setOpen(null)}
          label={open.container.container_number ? formatContainerNumber(open.container.container_number) : t("containers.unnumberedOne")}
          noun={t("containers.noun")}
          dependentHref={(d) => (d.subject_type === "packing_list_package" ? `/shipments/${facts.ref}/packing-list` : `/shipments/${facts.ref}/containers`)}
          onConfirm={async () => {
            const r = await write.run((ifMatch) => archive.mutateAsync({ containerId: open.container.id, opts: { ifMatch } }));
            if (!r) throw new Error(t("conflict.title"));
          }}
        />
      )}
      {write.dialog}
    </PageBody>
  );
}

function SummaryTile({ label, value, tone, extra }: { label: string; value: string; tone?: "ok" | "warn" | "block"; extra?: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-card border border-hairline bg-panel px-4 py-3 shadow-raise">
      <span className="text-[12px] text-ink-4">{label}</span>
      <span className={cn("flex items-baseline gap-1.5 text-[15px] font-semibold leading-snug tabular-nums [overflow-wrap:anywhere]", tone === "ok" ? "text-ok-ink" : tone === "block" ? "text-block-ink" : tone === "warn" ? "text-warn-ink" : "text-ink")}>
        {tone && <span className={cn("size-1.5 shrink-0 self-center rounded-full", tone === "ok" ? "bg-ok" : tone === "block" ? "bg-block" : "bg-warn")} aria-hidden="true" />}
        {value}
      </span>
      {extra}
    </div>
  );
}

function ContainerCard({ facts, container: c, index, canWrite, flash, onEdit, onVgm, onAllocate, onRemove }: { facts: ShipmentFacts; container: Container; index: number; canWrite: boolean; flash: boolean; onEdit: () => void; onVgm: () => void; onAllocate: () => void; onRemove: () => void }) {
  const t = useOpsT();
  const v = toContainerView(c);
  const type = describeContainerType(c.size_type);
  const state = vgmState(c);
  const lineOf = (id: string) => facts.lines.find((l) => l.id === id);
  const decl = c.vgm_declaration;
  return (
    <li
      className={cn("stagger flex min-w-0 flex-col gap-3 rounded-card border border-hairline bg-panel p-4 transition-shadow", flash && "animate-live-once ring-2 ring-action/30")}
      style={{ "--i": index } as React.CSSProperties}
      data-testid="container-card"
      data-number={c.container_number ?? ""}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2.5">
          <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-control bg-subtle text-ink-3 ring-1 ring-inset ring-hairline" aria-hidden="true">
            <IconContainer size={17} />
          </span>
          <div className="min-w-0">
            {v.numberLabel ? (
              <h3 className="mono m-0 truncate text-[15px] font-medium tracking-[0.02em]">{v.numberLabel}</h3>
            ) : (
              <h3 className="m-0 flex items-center gap-1.5 text-[14px] font-medium text-warn-ink">
                <IconAlert size={14} />
                {t("containers.numberNeeded")}
              </h3>
            )}
            <div className="flex flex-wrap items-center gap-x-2 text-[12.5px] text-ink-4">
              {type ? (
                <Tooltip content={type.description}>
                  <span tabIndex={0} className="mono rounded-chip bg-subtle px-1.5 py-px text-ink-3 ring-1 ring-inset ring-hairline">
                    {shortTypeLabel(c.size_type)} · {type.code}
                  </span>
                </Tooltip>
              ) : (
                <span>{t("containers.typeUnknown")}</span>
              )}
              {c.is_reefer && <span>{t("containers.reeferAt", { temp: c.reefer_temp_c ?? "–" })}</span>}
              {c.tare_weight && <span>{t("containers.tare", { weight: qty({ value: c.tare_weight, unit: c.weight_unit ?? "KGM" }) })}</span>}
            </div>
          </div>
        </div>
        {canWrite && (
          <DropdownMenu
            label={t("containers.actions")}
            trigger={<IconButton label={t("containers.actionsFor", { number: v.numberLabel ?? t("containers.unnumberedOne") })} icon={<IconMore size={16} />} size="sm" />}
            items={[
              { key: "edit", label: t("containers.edit"), icon: <IconEdit size={14} />, onSelect: onEdit },
              { key: "vgm", label: t("containers.declareVgm"), onSelect: onVgm },
              { key: "allocate", label: t("containers.allocate"), onSelect: onAllocate },
              { kind: "separator", key: "sep" },
              { key: "remove", label: t("containers.remove"), tone: "danger", icon: <IconTrash size={14} />, onSelect: onRemove },
            ]}
          />
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {c.seal_numbers.length ? (
          c.seal_numbers.map((s) => (
            <span key={s} className="mono rounded-chip border border-line bg-subtle px-1.5 py-0.5 text-[12px] text-ink-2">
              {t("containers.seal", { seal: s })}
            </span>
          ))
        ) : (
          <span className="text-[12.5px] font-medium text-warn-ink">{t("containers.noSeal")}</span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <LoadBar label={t("packingList.gross") + " · " + t("loadPlan.typicalHint")} ratio={v.load.grossRatio}
                        value={v.load.grossRatio === null || !v.load.loadedKg || !v.load.maxGrossKg ? "—" : t("loadPlan.of", {
                          used: qty({ value: v.load.loadedKg, unit: "KGM" }),
                          capacity: qty({ value: v.load.maxGrossKg, unit: "KGM" }),
                          pct: Math.round(v.load.grossRatio * 100),
                        })} />
        <LoadBar label={t("containers.volume")} ratio={v.load.volumeRatio} value={v.load.volumeRatio === null ? "—" : `${Math.round(v.load.volumeRatio * 100)}%`} />
      </div>
      {v.load.overweight && <p className="m-0 text-[12.5px] text-block-ink">{t("containers.overweight")}</p>}

      {(c.contents ?? []).length > 0 ? (
        <ul className="m-0 flex list-none flex-col divide-y divide-hairline rounded-control border border-hairline p-0">
          {(c.contents ?? []).map((x) => {
            const line = lineOf(x.shipment_line_id);
            return (
              <li key={x.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-baseline gap-x-2 px-3 py-2 text-[12.5px]">
                <span className="mono text-ink-4">{line ? `#${line.line_no}` : "–"}</span>
                <span className="truncate text-ink-2" title={line?.description}>
                  {line?.description ?? t("containers.unknownLine")}
                </span>
                <span className="whitespace-nowrap tabular-nums text-ink">
                  {t("containers.pkgs", { count: x.packages_count })}
                  {x.gross_weight && <span className="text-ink-4"> · {kg(x.gross_weight)}</span>}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="m-0 text-[12.5px] text-ink-4">{t("containers.nothingPacked")}</p>
      )}

      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-3">
        <div className="flex min-w-0 flex-col">
          <StatusText tone={state === "submitted" ? "ok" : state === "declared" ? "info" : "warn"}>{t(`vgm.state.${state}`)}</StatusText>
          {(decl || c.vgm_weight) && (
            <span className="text-[12px] tabular-nums text-ink-4">
              {qty({ value: (decl?.verified_gross_mass ?? c.vgm_weight ?? "0"), unit: decl?.mass_unit ?? c.weight_unit ?? "KGM" })}
              {(decl?.method ?? c.vgm_method) && ` · ${t(`vgm.methodShort.${(decl?.method ?? c.vgm_method)!}`)}`}
            </span>
          )}
        </div>
        {canWrite && (
          <Button size="sm" variant={state === "missing" ? "secondary" : "ghost"} onClick={onVgm}>
            {state === "missing" ? t("containers.declareVgm") : t("containers.redeclareVgm")}
          </Button>
        )}
      </div>
    </li>
  );
}

function AllocationTable({ facts, rows, canWrite, onAllocate }: { facts: ShipmentFacts; rows: ReturnType<typeof allocationByLine>; canWrite: boolean; onAllocate: () => void }) {
  const t = useOpsT();
  return (
    <OpsCard id="allocation" title={t("allocation.title")} meta={allocationComplete(rows) ? t("allocation.complete") : undefined} actions={canWrite && <Button size="sm" variant="secondary" onClick={onAllocate} className="max-md:hidden">{t("containers.allocate")}</Button>} bodyClassName="p-0">
      {/* Narrow frames scroll the table sideways: keyboard users can reach it. */}
      <div className="overflow-x-auto outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-action/40" tabIndex={0} role="region" aria-label={t("allocation.title")}>
        <table className="w-full min-w-[560px] border-collapse text-[13px] max-md:min-w-0">
          <caption className="sr-only">{t("allocation.title")}</caption>
          <thead className="max-md:sr-only">
            <tr className="border-b border-hairline text-[12px] text-ink-4">
              <th scope="col" className="px-4 py-2 text-start font-medium md:ps-5">{t("allocation.line")}</th>
              <th scope="col" className="px-3 py-2 text-end font-medium">{t("allocation.packed")}</th>
              <th scope="col" className="px-3 py-2 text-end font-medium">{t("allocation.remaining")}</th>
              <th scope="col" className="px-3 py-2 text-end font-medium">{t("allocation.gross")}</th>
              <th scope="col" className="px-4 py-2 text-start font-medium md:pe-5">{t("allocation.status")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-hairline">
            {rows.map((r) => (
              <tr key={r.line.id} className="max-md:grid max-md:grid-cols-2 max-md:gap-1 max-md:px-4 max-md:py-3">
                <th scope="row" className="px-4 py-2.5 text-start font-normal max-md:col-span-2 max-md:p-0 md:ps-5">
                  <span className="mono me-2 text-ink-4">#{r.line.line_no}</span>
                  <span className="text-ink">{r.line.description}</span>
                </th>
                <td className="px-3 py-2.5 text-end tabular-nums max-md:p-0 max-md:text-start">
                  <span className="md:hidden text-ink-4">{t("allocation.packed")}: </span>
                  {r.line.packages_count !== null ? t("allocation.ofPackages", { packed: r.packed, total: r.line.packages_count }) : r.packed}
                </td>
                <td className={cn("px-3 py-2.5 text-end tabular-nums max-md:p-0", r.remaining && r.remaining > 0 ? "text-warn-ink" : "text-ink-3")}>
                  <span className="md:hidden text-ink-4">{t("allocation.remaining")}: </span>
                  {r.remaining ?? "—"}
                </td>
                <td className="px-3 py-2.5 text-end tabular-nums text-ink-3 max-md:p-0 max-md:text-start">
                  <span className="md:hidden text-ink-4">{t("allocation.gross")}: </span>
                  {r.grossAllocated ? qty({ value: r.grossAllocated, unit: r.line.weight_unit ?? "KGM" }) : "—"}
                </td>
                <td className="px-4 py-2.5 max-md:p-0 md:pe-5">
                  {r.over ? (
                    <StatusText tone="block">{t("allocation.over")}</StatusText>
                  ) : r.complete ? (
                    <StatusText tone="ok">{t("allocation.done")}</StatusText>
                  ) : (
                    <StatusText tone="warn">{t("allocation.toPack")}</StatusText>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.some((r) => r.over) && (
        <p role="alert" className="m-0 border-t border-hairline px-4 py-2.5 text-[12.5px] text-block-ink md:px-5">
          {rows
            .filter((r) => r.over)
            .map((r) => t("container.overAllocated", { line: String(r.over!.line_no), available: r.over!.available, allocated: r.over!.allocated, what: r.over!.what }))
            .join(" ")}
        </p>
      )}
      {facts.lines.some((l) => l.packages_count === null) && <p className="m-0 border-t border-hairline px-4 py-2.5 text-[12px] text-ink-4 md:px-5">{t("allocation.noCountNote")}</p>}
    </OpsCard>
  );
}

function PackingCard({ refId, data, loading, canWrite, finalizing, onFinalize }: { refId: string; data: ReturnType<typeof usePackingList>["data"]; loading: boolean; canWrite: boolean; finalizing: boolean; onFinalize: () => void }) {
  const t = useOpsT();
  const s = packingSummary(data);
  return (
    <OpsCard
      id="packing"
      title={t("packingList.title")}
      meta={data?.exists ? (data.status === "final" ? t("packingList.finalRev", { revision: data.revision }) : t("packingList.state.draft")) : undefined}
      data-testid="packing-card"
    >
      {loading ? (
        <div className="h-24 animate-pulse rounded-control bg-subtle" />
      ) : (
        <div className="flex flex-col gap-4">
          {data?.exists ? (
            <dl className="m-0 grid grid-cols-3 gap-3 text-[12px]">
              <div className="flex flex-col gap-0.5">
                <dt className="text-ink-4">{t("packingList.packages")}</dt>
                <dd className="m-0 text-[15px] font-semibold tabular-nums">{data.computed.packages}</dd>
              </div>
              <div className="flex flex-col gap-0.5">
                <dt className="text-ink-4">{t("packingList.net")}</dt>
                <dd className="m-0 text-[13.5px] font-medium tabular-nums">{kg(data.declared.net_weight_kg ?? data.computed.net_weight_kg) ?? "—"}</dd>
              </div>
              <div className="flex flex-col gap-0.5">
                <dt className="text-ink-4">{t("packingList.gross")}</dt>
                <dd className="m-0 text-[13.5px] font-medium tabular-nums">{kg(data.declared.gross_weight_kg ?? data.computed.gross_weight_kg) ?? "—"}</dd>
              </div>
            </dl>
          ) : (
            <p className="m-0 text-[13px] text-ink-3">{t("packingList.none")}</p>
          )}
          {data?.exists && data.checks.length > 0 && (
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
              {data.checks.slice(0, 4).map((c, i) => (
                <li key={`${c.code}-${i}`} className="flex gap-2 text-[12.5px]">
                  <span className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", c.blocking ? "bg-block" : "bg-warn")} aria-hidden="true" />
                  <span className={c.blocking ? "text-block-ink" : "text-ink-2"}>{(c.data as { message?: string } | undefined)?.message ?? c.code}</span>
                </li>
              ))}
              {data.checks.length > 4 && <li className="text-[12px] text-ink-4">{t("packingList.moreChecks", { count: data.checks.length - 4 })}</li>}
            </ul>
          )}
          {data?.exists && !data.checks.length && <p className="m-0 flex items-center gap-1.5 text-[12.5px] text-ok-ink">{t("packingList.allGood")}</p>}
          <div className="flex flex-wrap gap-2">
            <ButtonLink href={`/shipments/${refId}/packing-list`} variant={s.state === "none" ? "primary" : "secondary"} className="touch:h-11 max-md:flex-1">
              {s.state === "none" ? t("packingList.build") : t("packingList.open")}
            </ButtonLink>
            {canWrite && data?.exists && data.status === "draft" && (
              <Button variant="primary" onClick={onFinalize} loading={finalizing} disabled={!data.can_finalize} className="touch:h-11 max-md:flex-1">
                {t("packingList.finalize")}
              </Button>
            )}
          </div>
          {data?.exists && data.status === "draft" && !data.can_finalize && <span className="text-[12px] text-ink-4">{t("packingList.cantFinalize")}</span>}
          <Link href={`/shipments/${refId}/si`} className="hit-y text-[12.5px] font-medium text-action max-md:py-2">
            {t("containers.toSi")}
          </Link>
        </div>
      )}
    </OpsCard>
  );
}
