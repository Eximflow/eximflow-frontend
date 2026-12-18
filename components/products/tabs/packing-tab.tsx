"use client";

import { toPlain } from "@/lib/api/products/decimal";

// PRD-03c Units and packing (opens PRD-04)
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArchiveDialog, ErrorPanel, NotStated } from "@/components/patterns";
import { Button, DropdownMenu, IconBox, IconMore, IconPlus, IconTrash, NumberInput, Pill, Select, Tag, Skeleton, Switch, UnitPicker, useToast, unitLabel } from "@/components/ui";
import { isConflictError } from "@/lib/api/core/errors";
import { useT } from "@/lib/i18n";
import { formatDecimal } from "@/lib/format";
import { checkConversions, planPacking, specOf, type PackingRead, type ProductDetail } from "@/lib/api/products";
import { useArchivePacking, usePackings, useProductUnits, useSaveProductUnits, useUpdatePacking } from "@/lib/api/products/hooks";
import { PackingDialog } from "../packing-dialog";
import { useUnitReference } from "../packing-context";
import { issuesByField, Section, useApiErrorText, useIssueText, useLooseT } from "../shared";

export function PackingTab({ product: p, readOnly }: { product: ProductDetail; readOnly: boolean }) {
  const t = useT("products");
  const [showArchived, setShowArchived] = useState(false);
  const units = useProductUnits(p.id);
  const packings = usePackings(p.id, showArchived);
  const [editing, setEditing] = useState<{ packing: PackingRead | null } | null>(null);
  const [archiving, setArchiving] = useState<PackingRead | null>(null);
  const archive = useArchivePacking(p.id);
  const update = useUpdatePacking(p.id);
  const toast = useToast();
  const errorText = useApiErrorText("products");
  const ref = useUnitReference();
  const live = (packings.data ?? []).filter((x) => !x.archived_at);

  return (
    <div className="flex flex-col gap-5">
      <UnitsSection key={p.id} product={p} readOnly={readOnly} />

      <Section
        id="prd-packings"
        title={t("packing.title")}
        description={t("packing.subtitle")}
        actions={
          <>
            <Switch size="sm" checked={showArchived} onChange={setShowArchived} label={t("packing.showArchived")} />
            {!readOnly && (
              <Button size="sm" variant="secondary" icon={<IconPlus size={14} />} onClick={() => setEditing({ packing: null })}>
                {t("packing.add")}
              </Button>
            )}
          </>
        }
      >
        {packings.isLoading ? (
          <div className="flex flex-col gap-2 p-4">
            {[0, 1].map((i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        ) : (packings.data ?? []).length === 0 ? (
          <div className="flex flex-col items-start gap-2 px-5 py-8">
            <IconBox size={20} className="text-ink-4" />
            <p className="m-0 text-[14px] font-medium text-ink">{t("packing.emptyTitle")}</p>
            <p className="m-0 max-w-prose text-[13px] text-ink-4">{t("packing.emptyBody")}</p>
            {!readOnly && (
              <Button size="sm" variant="primary" icon={<IconPlus size={14} />} onClick={() => setEditing({ packing: null })}>
                {t("packing.add")}
              </Button>
            )}
          </div>
        ) : (
          <ul className="m-0 flex list-none flex-col divide-y divide-line-soft p-0" aria-label={t("packing.title")}>
            {(packings.data ?? []).map((k) => (
              <PackingItem
                key={k.id}
                k={k}
                packageName={k.package_type_name ?? ref.packageName(k.package_type)}
                innerName={k.inner_package_type ? ref.packageName(k.inner_package_type) : null}
                menu={
                  !readOnly && !k.archived_at ? (
                    <PackingMenu
                      k={k}
                      onEdit={() => setEditing({ packing: k })}
                      onDefault={() =>
                        update
                          .mutateAsync({ packingId: k.id, body: { is_default: true }, version: k.version })
                          .then(() => toast(t("packing.madeDefault", { name: k.name }), { tone: "ok" }))
                          .catch((e) => toast(errorText(e), { tone: "block" }))
                      }
                      onArchive={() => setArchiving(k)}
                    />
                  ) : null
                }
              />
            ))}
          </ul>
        )}
      </Section>

      {live.length > 0 && <PlanSection packings={live} />}

      {editing && <PackingDialog product={p} units={units.data} packing={editing.packing} isFirst={live.length === 0} onClose={() => setEditing(null)} />}
      {archiving && (
        <ArchiveDialog
          open
          onClose={() => setArchiving(null)}
          label={archiving.name}
          noun={t("packing.noun")}
          archiveDescription={t("packing.archiveDescription")}
          hideReason
          onConfirm={() => archive.mutateAsync({ packingId: archiving.id, version: archiving.version })}
          dependentHref={(d, r) => (d.subject_type === "price_list" ? `/price-lists?q=${encodeURIComponent(r)}` : undefined)}
        />
      )}
    </div>
  );
}

const num = (v: string | number | null | undefined) => (v === null || v === undefined || v === "" ? null : formatDecimal(v));

/** One packing: name and package on top, the figures in a grid that reflows with the space it has (record column, rail open or closed, phone). */
function PackingItem({ k, packageName, innerName, menu }: { k: PackingRead; packageName: string; innerName: string | null; menu: ReactNode }) {
  const t = useT("products");
  const weights = k.net_weight || k.gross_weight ? [num(k.net_weight) ?? "—", num(k.tare_weight) ?? "—", num(k.gross_weight) ?? "—"].join(" / ") : null;
  const dims = k.length ? `${num(k.length)} × ${num(k.width)} × ${num(k.height)}` : null;
  const figures: { label: string; value: ReactNode }[] = [
    { label: t("packing.qtyPerPackage"), value: <Fig v={num(k.quantity_per_package)} unit={k.quantity_unit} /> },
    { label: t("packing.nettaregross"), value: <Fig v={weights} unit={k.weight_unit} /> },
    { label: t("packing.dims"), value: <Fig v={dims} unit={k.dimension_unit} /> },
    { label: t("packing.cbm"), value: <Fig v={k.volume_cbm ? formatDecimal(k.volume_cbm, 6) : null} unit="m³" /> },
    { label: t("packing.perPalletShort"), value: <Fig v={num(k.packages_per_pallet)} /> },
    {
      label: t("packing.containers"),
      value: k.container_fill.length ? (
        <span className="flex flex-wrap gap-x-2 gap-y-0.5">
          {k.container_fill.map((c) => (
            <span key={c.container_type} className="mono tabular whitespace-nowrap text-ink">
              <span className="text-ink-4">{c.container_type}</span> {formatDecimal(c.packages)}
            </span>
          ))}
        </span>
      ) : (
        <span className="text-ink-5">—</span>
      ),
    },
  ];
  return (
    <li className={`flex flex-col gap-3 px-4 py-4 md:px-5 ${k.archived_at ? "opacity-70" : ""}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-ink">{k.name}</span>
            {k.is_default && <Tag>{t("packing.default")}</Tag>}
            {k.archived_at && <Pill>{t("packing.archived")}</Pill>}
          </span>
          <span className="text-[12.5px] text-ink-3">
            <span className="mono text-[11.5px] text-ink-4">{k.package_type}</span> {packageName}
            {innerName && <span className="text-ink-4"> · {t("packing.inner", { count: k.inner_count ?? 0, type: innerName })}</span>}
          </span>
        </div>
        {menu}
      </div>
      <dl className="m-0 grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-x-4 gap-y-3 rounded-card bg-subtle/60 px-3 py-2.5">
        {figures.map((f) => (
          <div key={f.label} className="flex min-w-0 flex-col gap-0.5">
            <dt className="truncate text-[11.5px] text-ink-4">{f.label}</dt>
            <dd className="m-0 text-[13px]">{f.value}</dd>
          </div>
        ))}
      </dl>
    </li>
  );
}

function Fig({ v, unit }: { v: string | null; unit?: string | null }) {
  if (!v) return <NotStated />;
  return (
    <span className="mono tabular text-ink">
      {v}
      {unit && <span className="ms-1 text-[11.5px] text-ink-4">{unit}</span>}
    </span>
  );
}

function PackingMenu({ k, onEdit, onDefault, onArchive }: { k: PackingRead; onEdit: () => void; onDefault: () => void; onArchive: () => void }) {
  const t = useT("products");
  return (
    <DropdownMenu
      label={t("packing.actionsFor", { name: k.name })}
      trigger={
        <button type="button" aria-label={t("packing.actionsFor", { name: k.name })} className="flex size-8 items-center justify-center rounded-control text-ink-4 hover:bg-subtle hover:text-ink max-md:size-11">
          <IconMore size={16} />
        </button>
      }
      items={[
        { key: "edit", label: t("packing.edit"), onSelect: onEdit },
        ...(k.is_default ? [] : [{ key: "default", label: t("packing.makeDefaultShort"), onSelect: onDefault }]),
        { kind: "separator" as const, key: "sep" },
        { key: "archive", label: t("packing.archive"), tone: "danger" as const, onSelect: onArchive },
      ]}
    />
  );
}

function UnitsSection({ product: p, readOnly }: { product: ProductDetail; readOnly: boolean }) {
  const t = useT("products");
  const issueText = useIssueText("products");
  const errorText = useApiErrorText("products");
  const toast = useToast();
  const ref = useUnitReference();
  const units = useProductUnits(p.id);
  const save = useSaveProductUnits(p.id);
  const [rows, setRows] = useState<{ unit: string; factor: string; fixed?: boolean }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The rows as they are now: a save whose refetch settles late must not close the editor over rows edited meanwhile.
  const rowsRef = useRef(rows);
  // The endpoint replaces every conversion. Use the version that supplied the draft.
  const draftVersion = useRef<number | null>(null);
  const ready = units.isSuccess && !units.isFetching && units.data.product_id === p.id;
  useLayoutEffect(() => {
    rowsRef.current = rows;
  }, [rows]);
  const base = units.data?.base_unit ?? p.unit;
  const editing = rows !== null;
  const check = useMemo(() => (rows ? checkConversions(base, rows.filter((r) => r.unit).map((r) => ({ unit: r.unit, factor: r.factor || null })), ref.facts) : null), [rows, base, ref.facts]);
  const errs = check ? issuesByField(check.issues, issueText) : {};

  return (
    <Section
      id="prd-units"
      title={t("units.title")}
      description={t("units.subtitle", { base: `${base} · ${ref.unitName(base)}` })}
      actions={
        !readOnly && !editing ? (
          <Button size="sm" variant="secondary" disabled={!ready} onClick={() => {
            if (!ready) return;
            draftVersion.current = units.data.version;
            setRows(units.data.conversions.map((c) => ({ unit: c.unit, factor: c.fixed ? "" : c.factor, fixed: c.fixed })));
          }}>
            {t("units.edit")}
          </Button>
        ) : undefined
      }
    >
      {units.isError && <ErrorPanel error={units.error} onRetry={() => void units.refetch()} />}
      {units.isError && !editing ? null : units.isLoading ? (
        <div className="p-4">
          <Skeleton className="h-10" />
        </div>
      ) : !editing ? (
        (units.data?.conversions ?? []).length === 0 ? (
          <p className="m-0 px-4 py-5 text-[13px] text-ink-4 md:px-5">{t("units.empty", { base })}</p>
        ) : (
          <ul className="m-0 grid list-none grid-cols-1 gap-2 p-4 sm:grid-cols-2 wide:grid-cols-3 md:px-5">
            {(units.data?.conversions ?? []).map((c) => (
              <li key={c.unit} className="flex items-center justify-between gap-2 rounded-control border border-hairline bg-subtle px-3 py-2">
                <span className="mono tabular text-[13px] text-ink">
                  1 {unitLabel(c.unit)} = {formatDecimal(c.factor)} {unitLabel(base)}
                </span>
                <span className="flex items-center gap-1.5 text-[12px] text-ink-4">
                  {c.name}
                  {c.fixed && <Pill>{t("units.fixed")}</Pill>}
                </span>
              </li>
            ))}
          </ul>
        )
      ) : (
        <div className="flex flex-col gap-3 px-4 py-4 md:px-5">
          {error && (
            <p role="alert" className="m-0 rounded-control border border-block-line bg-block-tint px-3 py-2 text-[13px] text-block-ink">
              {error}
            </p>
          )}
          {rows.map((r, i) => {
            const ratio = check?.conversions.get(r.unit);
            const fixed = ratio && ref.facts.get(r.unit)?.factor && ref.facts.get(base)?.factor && ref.facts.get(r.unit)?.kind === ref.facts.get(base)?.kind;
            return (
              <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2">
                <UnitPicker label={t("units.unit")} value={r.unit} onChange={(v) => setRows(rows.map((x, j) => (j === i ? { ...x, unit: v, factor: "" } : x)))} error={errs[`conversions.${i}.unit`]} />
                <NumberInput
                  label={t("units.factor", { base })}
                  value={fixed && ratio ? toPlain(ratio) : r.factor}
                  onChange={(v) => setRows(rows.map((x, j) => (j === i ? { ...x, factor: v } : x)))}
                  scale={12}
                  min="0"
                  disabled={!!fixed}
                  hint={fixed ? t("units.fixedHint") : undefined}
                  error={errs[`conversions.${i}.factor`]}
                />
                <button type="button" aria-label={t("units.remove", { unit: r.unit || String(i + 1) })} onClick={() => setRows(rows.filter((_, j) => j !== i))} className="mb-0.5 flex size-9 items-center justify-center rounded-control text-ink-4 hover:bg-subtle hover:text-block-ink max-md:size-11">
                  <IconTrash size={14} />
                </button>
              </div>
            );
          })}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button size="sm" variant="dashed" icon={<IconPlus size={14} />} onClick={() => setRows([...rows, { unit: "", factor: "" }])}>
              {t("units.add")}
            </Button>
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => { setRows(null); setError(null); }}>
                {t("form.cancel")}
              </Button>
              <Button
                size="sm"
                variant="primary"
                loading={save.isPending}
                disabled={!ready || !!check?.issues.length}
                onClick={async () => {
                  if (!ready || draftVersion.current === null) return;
                  setError(null);
                  const rowsAtSave = rowsRef.current;
                  try {
                    const saved = await save.mutateAsync({ body: { conversions: rows.filter((r) => r.unit).map((r) => ({ unit: r.unit, factor: r.factor || null })) }, version: draftVersion.current });
                    if (draftVersion.current === saved.version - 1) draftVersion.current = saved.version;
                    toast(t("units.saved"), { tone: "ok" });
                    if (rowsRef.current === rowsAtSave) setRows(null);
                  } catch (err) {
                    if (isConflictError(err)) void units.refetch();
                    setError(isConflictError(err) ? t("units.conflict") : errorText(err));
                  }
                }}
              >
                {t("units.save")}
              </Button>
            </div>
          </div>
        </div>
      )}
    </Section>
  );
}

function PlanSection({ packings }: { packings: PackingRead[] }) {
  const t = useT("products");
  const issueText = useIssueText("products");
  const lt = useLooseT("products");
  const [packingId, setPackingId] = useState(packings.find((k) => k.is_default)?.id ?? packings[0].id);
  const [qty, setQty] = useState("");
  const packing = packings.find((k) => k.id === packingId) ?? packings[0];
  const result = qty ? planPacking(specOf(packing), qty) : null;
  return (
    <Section id="prd-plan" title={t("plan.title")} description={t("plan.subtitle")}>
      <div className="grid gap-4 px-4 py-4 md:grid-cols-[minmax(0,320px)_minmax(0,1fr)] md:px-5">
        <div className="flex flex-col gap-3">
          <Select label={t("plan.packing")} value={packing.id} onChange={setPackingId} options={packings.map((k) => ({ value: k.id, label: k.name }))} />
          <NumberInput label={t("plan.quantity", { unit: packing.quantity_unit })} value={qty} onChange={setQty} scale={6} min="0" suffix={<span className="text-[12px] text-ink-4">{packing.quantity_unit}</span>} />
        </div>
        <div aria-live="polite" className="min-w-0">
          {!result ? (
            <p className="m-0 text-[13px] text-ink-4">{t("plan.hint")}</p>
          ) : !result.ok ? (
            <p role="alert" className="m-0 text-[13px] text-block-ink">
              {issueText(result.issue)}
            </p>
          ) : (
            <dl className="m-0 grid grid-cols-2 gap-3 sm:grid-cols-3">
              <PlanFact label={t("plan.packages")} value={String(result.plan.packages)} note={result.plan.last_package_quantity ? t("plan.lastPart", { qty: result.plan.last_package_quantity, unit: packing.quantity_unit }) : undefined} />
              <PlanFact label={t("plan.net")} value={result.plan.net_weight ? `${result.plan.net_weight} ${result.plan.weight_unit ?? ""}` : "—"} />
              <PlanFact label={t("plan.gross")} value={result.plan.gross_weight ? `${result.plan.gross_weight} ${result.plan.weight_unit ?? ""}` : "—"} />
              <PlanFact label={t("plan.volume")} value={result.plan.volume_cbm ? `${result.plan.volume_cbm} m³` : "—"} />
              <PlanFact label={t("plan.pallets")} value={result.plan.pallets != null ? String(result.plan.pallets) : "—"} />
              <PlanFact label={t("plan.containers")} value={Object.keys(result.plan.containers).length ? Object.entries(result.plan.containers).map(([k, n]) => `${n} × ${k}`).join(" · ") : lt("plan.noContainers")} />
            </dl>
          )}
        </div>
      </div>
    </Section>
  );
}

function PlanFact({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-control bg-subtle px-3 py-2">
      <dt className="text-[12px] text-ink-4">{label}</dt>
      <dd className="mono tabular m-0 truncate text-[14px] font-medium text-ink">{value}</dd>
      {note && <dd className="m-0 text-[11.5px] text-ink-4">{note}</dd>}
    </div>
  );
}
