"use client";

// CUS-01 Customs declarations (register): every declaration across shipments with clearance and exit, so the team
// sees what is filed but not cleared, cleared but not exited, and which scheme benefits were claimed.
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useT } from "@/lib/i18n";
import { usePaletteAction } from "@/components/shell/palette-actions";
import { usePermission } from "@/lib/permissions";
import { Board, type BoardColumn } from "@/components/views";
import { Button, Flag, RefChip, Tag, Tooltip } from "@/components/ui";
import { IconAlert, IconDownload } from "@/components/ui/icons";
import { countryName } from "@/components/ui/display";
import { DataTable, DateText, ListPage, MoneyText, NotStated, StatusText, useListState, type FilterField, type GroupDef, type QuickFilter, type TableColumn } from "@/components/patterns";
import { declarationRow, useCustomsDeclarations, type DeclarationRow, type DeclarationStatus } from "@/lib/api/customs";
import { useErrorText } from "@/lib/i18n/errors";
import { useShipmentInfo, type ShipmentOption } from "@/lib/api/customs/lookup";
import { DeclarationEditor } from "./declaration-editor";
import { ShipmentPicker } from "./shipment-picker";
import { downloadCsv } from "./csv";
import { PaddedDialog, useToday } from "./shared";

type Stage = "drafts" | "awaiting_clearance" | "awaiting_exit" | "done" | "cancelled";
const STAGES: Stage[] = ["drafts", "awaiting_clearance", "awaiting_exit", "done", "cancelled"];
const STATUSES: DeclarationStatus[] = ["draft", "filed", "cleared", "completed", "cancelled"];
const STEPS = ["draft", "filed", "cleared", "exited"] as const;

const IGST_VALUES = new Set(["lut", "bond", "igst_paid", "not_applicable"]);
type IgstValue = "lut" | "bond" | "igst_paid" | "not_applicable";

export function stageOf(r: Pick<DeclarationRow, "status" | "direction">): Stage {
  if (r.status === "draft") return "drafts";
  if (r.status === "filed") return "awaiting_clearance";
  if (r.status === "cleared" && r.direction === "export") return "awaiting_exit";
  if (r.status === "cancelled") return "cancelled";
  return "done";
}

export function DeclarationsRegister() {
  const t = useT("customs");
  const router = useRouter();
  const params = useSearchParams();
  const today = useToday();
  const canWrite = usePermission("trade:write");
  const [picking, setPicking] = useState(false);
  const [creating, setCreating] = useState<ShipmentOption | null>(null);
  usePaletteAction(canWrite ? { id: "customs-new-declaration", label: t("register.new"), keywords: t("register.paletteKeywords"), icon: "plus", run: () => setPicking(true) } : null);

  // Links from elsewhere: /customs?id=… opens the record; /customs?new=1&shipment=… starts a declaration;
  // /customs?shipment=… (the shipment page's "Open customs job") opens that shipment's broker job.
  const legacyId = params.get("id");
  const jobFor = params.get("new") ? null : params.get("shipment");
  useEffect(() => {
    if (legacyId) router.replace(`/customs/${legacyId}`);
    else if (jobFor) router.replace(`/customs/jobs/${jobFor}`);
  }, [legacyId, jobFor, router]);
  const newFor = params.get("new") ? params.get("shipment") : null;
  const prefill = useShipmentInfo(newFor);
  const [prefillSeen, setPrefillSeen] = useState<string | null>(null);
  if (prefill.data && prefillSeen !== prefill.data.id && canWrite) {
    setPrefillSeen(prefill.data.id);
    setCreating(prefill.data);
  }

  const fields = useMemo<FilterField<DeclarationRow>[]>(
    () => [
      { id: "stage", label: t("register.columns.stage"), type: "enum", options: STAGES.map((s) => ({ value: s, label: t(`register.filters.${s}`) })), value: (r) => stageOf(r) },
      { id: "status", label: t("register.columns.status"), type: "enum", options: STATUSES.map((s) => ({ value: s, label: t(`status.${s}`) })), value: (r) => r.status },
      { id: "type", label: t("register.columns.type"), type: "text", value: (r) => r.typeName },
      { id: "country", label: t("register.columns.country"), type: "text", value: (r) => r.country },
      { id: "date", label: t("register.columns.date"), type: "date", value: (r) => r.date, group: t("register.groups.dates") },
      { id: "cleared", label: t("register.columns.cleared"), type: "date", value: (r) => r.clearedOn, group: t("register.groups.dates") },
      { id: "office", label: t("register.columns.office"), type: "text", value: (r) => r.office },
      { id: "number", label: t("register.columns.number"), type: "text", value: (r) => r.number },
      { id: "shipment", label: t("register.columns.shipment"), type: "text", value: (r) => r.shipmentRef },
    ],
    [t],
  );
  const quick = useMemo<QuickFilter[]>(() => STAGES.map((s) => ({ id: s, label: t(`register.filters.${s}`), clauses: [{ field: "stage", op: "in", values: [s] }] })), [t]);
  const groups = useMemo<GroupDef<DeclarationRow>[]>(
    () => [
      { id: "stage", label: t("register.columns.stage"), value: (r) => stageOf(r), labelOf: (k) => t(`register.filters.${k as Stage}`), order: STAGES },
      { id: "type", label: t("register.columns.type"), value: (r) => r.typeName },
      { id: "country", label: t("register.columns.country"), value: (r) => r.country, labelOf: (k) => countryName(String(k)) },
    ],
    [t],
  );

  const list = useListState<DeclarationRow>({ page: "customs-declarations", fields, quickFilters: quick, defaults: { sort: [{ id: "date", desc: true }] } });
  const decls = useCustomsDeclarations({ limit: 200 });
  const all = useMemo(() => decls.items.map((d) => declarationRow(d, today)), [decls.items, today]);
  const rows = useMemo(() => list.apply(all, { search: (r) => [r.number, r.shipmentRef, r.typeName, r.office].filter(Boolean).join(" ") }), [list, all]);
  const counts = useMemo(() => Object.fromEntries(STAGES.map((s) => [s, all.filter((r) => stageOf(r) === s).length])) as Record<Stage, number>, [all]);

  const columns = useMemo<TableColumn<DeclarationRow>[]>(
    () => [
      {
        id: "number",
        header: t("register.columns.number"),
        kind: "ref",
        width: 176,
        value: (r) => r.number,
        cell: (r) => (
          <span className="flex min-w-0 items-center gap-1.5">
            {r.number ? <RefChip value={r.number} href={`/customs/${r.id}`} size="sm" /> : <span className="text-[12.5px] italic text-ink-4">{t("register.noNumber")}</span>}
            {r.warnings > 0 && (
              <Tooltip content={t("register.warnings", { count: r.warnings })}>
                <span role="img" className="text-warn-ink" aria-label={t("register.warnings", { count: r.warnings })}>
                  <IconAlert size={13} />
                </span>
              </Tooltip>
            )}
          </span>
        ),
        card: "title",
        hideable: false,
      },
      {
        id: "type",
        header: t("register.columns.type"),
        value: (r) => r.typeName,
        width: 220,
        cell: (r) => (
          <span className="flex min-w-0 items-center gap-1.5">
            <Flag country={r.country} size={14} title={countryName(r.country)} />
            <span className="truncate" title={r.typeName}>
              {r.typeName}
            </span>
          </span>
        ),
        card: "subtitle",
      },
      {
        id: "status",
        header: t("register.columns.status"),
        kind: "status",
        width: 150,
        value: (r) => r.status,
        cell: (r) => (
          <span className="flex items-center gap-1.5">
            <StatusText tone={r.tone}>{t(`step.${r.step}`)}</StatusText>
            {r.stuck && (
              <Tooltip content={t("register.stuckHint")}>
                <span className="rounded-chip bg-warn-tint px-1.5 py-0.5 text-[11px] font-medium text-warn-ink">{t("register.stuckChip")}</span>
              </Tooltip>
            )}
          </span>
        ),
        card: "badge",
      },
      { id: "date", header: t("register.columns.date"), kind: "date", width: 116, value: (r) => r.date, cell: (r) => <DateText value={r.date} />, card: "meta" },
      { id: "office", header: t("register.columns.office"), value: (r) => r.office, width: 96, hidden: true, cell: (r) => (r.office ? <span className="mono text-[12.5px] text-ink-2">{r.office}</span> : <NotStated />), card: "hidden" },
      { id: "shipment", header: t("register.columns.shipment"), value: (r) => r.shipmentRef, width: 130, cell: (r) => (r.shipmentRef ? <RefChip value={r.shipmentRef} href={`/shipments/${r.shipmentRef}`} /> : <NotStated />), card: "meta" },
      { id: "value", header: t("register.columns.value"), kind: "money", money: (r) => r.value, sum: true, card: "meta" },
      { id: "base", header: t("register.columns.baseValue"), kind: "money", money: (r) => (r.status === "cancelled" || r.status === "draft" ? null : r.baseValue), cell: (r) => <MoneyText value={r.baseValue} muted={r.status === "cancelled" || r.status === "draft"} />, sum: true, card: "hidden" },
      { id: "rate", header: t("register.columns.rate"), kind: "number", width: 96, value: (r) => r.rate, cell: (r) => (r.rate ? <span className="mono text-[12.5px] text-ink-3">{r.rate}</span> : <NotStated />), card: "hidden", hidden: true },
      { id: "cleared", header: t("register.columns.cleared"), kind: "date", width: 116, value: (r) => r.clearedOn, cell: (r) => <DateText value={r.clearedOn} />, card: "hidden" },
      {
        id: "exited",
        header: t("register.columns.exited"),
        kind: "date",
        width: 136,
        value: (r) => r.exitedOn,
        cell: (r) =>
          r.direction === "import" ? (
            <span className="text-[12.5px] text-ink-4">{t("register.notApplicable")}</span>
          ) : r.exitedOn ? (
            <span className="flex flex-col leading-tight">
              <DateText value={r.exitedOn} />
              {r.exitRef && <span className="mono text-[11.5px] text-ink-4">{r.exitRef}</span>}
            </span>
          ) : (
            <NotStated />
          ),
        card: "hidden",
      },
      {
        id: "flags",
        header: t("register.columns.flags"),
        width: 236,
        value: (r) => r.flags.map((f) => f.key).join(" "),
        cell: (r) => {
          if (!r.flags.length)
            return (
              <span className="text-ink-4" aria-label={t("register.noFlags")}>
                —
              </span>
            );
          const label = (f: DeclarationRow["flags"][number]) => (f.key === "igst_status" ? t("flags.igst_status", { value: IGST_VALUES.has(String(f.value)) ? t(`flags.igstValue.${f.value as IgstValue}`) : String(f.value) }) : t(`flags.${f.key as "rodtep_claimed" | "drawback_claimed" | "licence_claimed"}`));
          const shown = r.flags.slice(0, 2);
          const rest = r.flags.slice(2);
          return (
            <span className="flex min-w-0 flex-nowrap items-center gap-1 overflow-hidden">
              {shown.map((f) => (
                <Tag key={f.key}>{label(f)}</Tag>
              ))}
              {rest.length > 0 && (
                <Tooltip content={rest.map(label).join(" · ")}>
                  <span tabIndex={0} className="shrink-0 rounded-[6px] px-1 text-[11.5px] font-medium text-ink-3 tabular-nums">
                    +{rest.length}
                  </span>
                </Tooltip>
              )}
            </span>
          );
        },
        card: "hidden",
      },
    ],
    [t],
  );

  const board = useMemo<BoardColumn<DeclarationRow>[]>(
    () =>
      STEPS.map((s) => ({
        key: s,
        label: t(`step.${s}`),
        items: rows.filter((r) => r.step === s),
        meta: String(rows.filter((r) => r.step === s).length),
      })),
    [rows, t],
  );

  const exportCsv = () => {
    const headers = [t("register.columns.number"), t("register.columns.type"), t("register.columns.country"), t("register.columns.date"), t("register.columns.office"), t("register.columns.shipment"), t("register.columns.currency"), t("register.columns.value"), t("register.columns.baseCurrency"), t("register.columns.baseValue"), t("register.columns.rate"), t("register.columns.cleared"), t("register.columns.exited"), t("register.columns.exitRef"), t("register.columns.status")];
    downloadCsv(
      `customs-declarations-${today}.csv`,
      headers,
      rows.map((r) => [r.number, r.typeName, r.country, r.date, r.office, r.shipmentRef, r.value?.currency, r.value?.amount, r.baseValue?.currency, r.baseValue?.amount, r.rate, r.clearedOn, r.exitedOn, r.exitRef, t(`status.${r.status}`)]),
    );
  };

  return (
    <>
      <ListPage
        list={list}
        screen="CUS-01"
        title={t("register.title")}
        noun={t("register.nounPlural")}
        count={rows.length}
        meta={
          all.length > 0 ? (
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>{t("register.meta", { filed: counts.awaiting_clearance, exit: counts.awaiting_exit })}</span>
            </span>
          ) : null
        }
        views={["list", "board"]}
        archivable={false}
        primaryAction={canWrite ? { label: t("register.new"), onClick: () => setPicking(true), shortcut: "C" } : null}
        moreActions={[{ id: "csv", label: t("register.exportCsv"), icon: <IconDownload size={14} />, onSelect: exportCsv }]}
        groupOptions={groups.map((g) => ({ id: g.id, label: g.label }))}
        sortOptions={[
          { id: "date", label: t("register.columns.date") },
          { id: "cleared", label: t("register.columns.cleared") },
          { id: "number", label: t("register.columns.number") },
        ]}
        searchPlaceholder={t("register.search")}
        loading={decls.query.isLoading}
        error={decls.query.error}
        onRetry={() => void decls.query.refetch()}
        isEmpty={rows.length === 0}
        empty={{ title: list.isFiltered ? t("register.emptyFiltered") : t("register.empty.title"), body: list.isFiltered ? undefined : t("register.empty.body") }}
      >
        {(view) =>
          view === "board" ? (
            <Board
              label={t("register.title")}
              columns={board}
              getId={(r) => r.id}
              getLabel={(r) => `${r.number ?? t("status.draft")} · ${r.typeName}`}
              href={(r) => `/customs/${r.id}`}
              lockedReason={t("register.boardLocked")}
              renderCard={(r) => (
                <>
                  <span className="flex items-center justify-between gap-2">
                    <span className="mono text-[12px] font-medium text-ink-2">{r.number ?? t("register.noNumber")}</span>
                    <Flag country={r.country} size={14} />
                  </span>
                  <span className="text-[13px] font-medium leading-tight">{r.typeName}</span>
                  <span className="flex items-center justify-between gap-2 text-[12px] text-ink-4">
                    <span className="mono">{r.shipmentRef}</span>
                    <MoneyText value={r.value} className="text-[12px]" />
                  </span>
                  {r.stuck && <span className="text-[11.5px] font-medium text-warn-ink">{t("register.stuckChip")}</span>}
                </>
              )}
            />
          ) : (
            <DataTable
              label={t("register.title")}
              list={list}
              rows={rows}
              columns={columns}
              getRowId={(r) => r.id}
              groups={groups}
              sorting="client"
              rowHref={(r) => `/customs/${r.id}`}
              renderCard={(r) => (
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="flex items-center justify-between gap-3">
                    <span className="mono min-w-0 truncate text-[14px] font-medium text-ink">{r.number ?? t("register.noNumber")}</span>
                    <MoneyText value={r.value} className="shrink-0 text-[13px]" />
                  </span>
                  <span className="flex min-w-0 items-center gap-1.5 text-[13px] text-ink-2">
                    <Flag country={r.country} size={14} />
                    <span className="truncate" title={r.typeName}>
              {r.typeName}
            </span>
                  </span>
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12.5px] text-ink-3">
                    <StatusText tone={r.tone}>{t(`step.${r.step}`)}</StatusText>
                    {r.shipmentRef && <span className="mono">{r.shipmentRef}</span>}
                    {r.date && <DateText value={r.date} />}
                    {r.stuck && <span className="font-medium text-warn-ink">{t("register.stuckChip")}</span>}
                  </span>
                </span>
              )}
              rowActions={(r) => [
                { id: "open", label: t("register.open"), href: `/customs/${r.id}` },
                { id: "event", label: t("events.title"), href: `/customs/${r.id}?event=1`, disabled: !canWrite || r.status === "draft" || r.status === "cancelled" || r.status === "completed" },
                { id: "job", label: t("register.openJob"), href: `/customs/jobs/${r.shipmentId}`, separator: true },
                ...(r.shipmentRef ? [{ id: "shipment", label: t("register.openShipment"), href: `/shipments/${r.shipmentRef}` }] : []),
              ]}
              hasMore={decls.hasMore}
              loadingMore={decls.isLoadingMore}
              onLoadMore={() => void decls.loadMore()}
              persistKey="customs-declarations"
            />
          )
        }
      </ListPage>
      <NewDeclarationDialog
        open={picking}
        onClose={() => setPicking(false)}
        onPicked={(s) => {
          setPicking(false);
          setCreating(s);
        }}
      />
      {creating && (
        <DeclarationEditor
          open
          shipment={creating}
          onClose={() => {
            setCreating(null);
            if (newFor) router.replace("/customs");
          }}
          onSaved={(d) => {
            setCreating(null);
            if (newFor) router.replace(`/customs/${d.id}`);
            else router.push(`/customs/${d.id}`);
          }}
        />
      )}
    </>
  );
}

function NewDeclarationDialog({ open, onClose, onPicked }: { open: boolean; onClose: () => void; onPicked: (s: ShipmentOption) => void }) {
  const t = useT("customs");
  const [shipment, setShipment] = useState<ShipmentOption | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The register omits origin_country. Resolve only the selected shipment.
  const detail = useShipmentInfo(open ? shipment?.id : null);
  const errorText = useErrorText();
  const go = () => {
    if (!shipment) {
      setError(t("picker.chooseShipment"));
      return;
    }
    if (!detail.data || detail.data.id !== shipment.id) return;
    onPicked(detail.data);
    setShipment(null);
  };
  return (
    <PaddedDialog
      open={open}
      onClose={onClose}
      size="sm"
      title={t("register.new")}
      description={t("picker.newHelp")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("form.cancel")}
          </Button>
          <Button variant="primary" disabled={!!shipment && !detail.data} onClick={go}>
            {t("picker.continue")}
          </Button>
        </>
      }
    >
      <ShipmentPicker
        label={t("picker.shipment")}
        value={shipment}
        required
        error={detail.error ? errorText(detail.error) : error ?? undefined}
        hint={shipment ? t("picker.direction", { direction: t(`direction.${shipment.direction}`) }) : undefined}
        onChange={(s) => {
          setShipment(s);
          setError(null);
        }}
      />
    </PaddedDialog>
  );
}
