"use client";

// TPL-04 Values a sample could not map
// The values EximFlow read in the sample but could not put in the drafted template, with where each one was and why.
// "Add as field" puts one in a block as a new item (an unsaved edit in the designer); "Leave out" hides it for this
// session only: nothing here is stored as a decision, so the copy says "Hidden", never "Saved".
import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { AiMark } from "@/components/ai";
import { Button, Select, Sheet, type Option } from "@/components/ui";
import { IconAlert, IconCheckCircle } from "@/components/ui/icons";
import { useTemplateSampleRun, type UnmappedValue } from "@/lib/api/documents/template-sample";
import type { LayoutBlock, LayoutCatalogue, LayoutItem, Layout } from "@/lib/api/documents/logic";
import { useDocT } from "./shared";

/** The longest label an item can take (the API cuts a longer value, so a mapped value does too). */
const MAX_LABEL = 200;

/** A value the person mapped this session; it counts as added only while the layout still holds that item (Undo takes it back). */
type Mapped = { index: number; blockId: string; key: string; label: string };

/** The blocks of the layout that print values, and the values of each that are not shown on it yet (listed but off, or not listed). */
function targets(layout: Layout, cat: LayoutCatalogue) {
  return layout.blocks
    .filter((b): b is LayoutBlock & { kind: LayoutBlock["kind"] } => !!cat.kinds[b.kind]?.items.length)
    .map((b) => ({ block: b, free: (cat.kinds[b.kind]?.items ?? []).map((i) => i.short).filter((k) => !(b.items ?? []).some((x) => x.key === k && x.on)) }))
    .filter((x) => x.free.length > 0);
}

export function SampleUnmappedPanel({ runId, layout, cat, readOnly, compact, onAdd }: { runId: string; layout: Layout; cat: LayoutCatalogue; readOnly: boolean; compact: boolean; onAdd: (blockId: string, item: LayoutItem) => void }) {
  const t = useDocT();
  const run = useTemplateSampleRun(runId);
  const [hidden, setHidden] = useState<ReadonlySet<number>>(new Set());
  const [added, setAdded] = useState<Mapped[]>([]);
  const [open, setOpen] = useState(false);
  const values = run.data?.unmapped ?? [];
  const addedTo = (i: number): string | null => {
    for (const m of added) {
      if (m.index !== i) continue;
      const block = layout.blocks.find((b) => b.id === m.blockId);
      if (block?.items?.some((it) => it.key === m.key && it.on && it.label === m.label)) return t(`designer.blocks.${block.kind}.name`);
    }
    return null;
  };
  const remaining = values.filter((_, i) => !hidden.has(i) && !addedTo(i)).length;

  const body = run.isPending ? (
    <div aria-busy="true" className="flex flex-col gap-2 p-3">
      <span className="skeleton h-12 rounded-control" />
      <span className="skeleton h-12 rounded-control" />
    </div>
  ) : run.error ? (
    <p role="note" className="m-0 flex items-center gap-2 px-3 py-2.5 text-[12.5px] text-ink-3">
      <IconAlert size={13} className="shrink-0 text-ink-3" />
      {t("fromSample.panel.loadError")}
    </p>
  ) : values.length === 0 ? (
    <p className="m-0 flex items-center gap-2 px-3 py-2.5 text-[12.5px] text-ink-3">
      <IconCheckCircle size={13} className="shrink-0 text-ok-ink" />
      {t("fromSample.panel.empty")}
    </p>
  ) : (
    <>
      <ul className="m-0 flex list-none flex-col divide-y divide-line-soft p-0">
        {values.map((v, i) => (
          <Row
            key={i}
            value={v}
            layout={layout}
            cat={cat}
            readOnly={readOnly}
            hidden={hidden.has(i)}
            added={addedTo(i)}
            onHide={(on) => setHidden((h) => (on ? new Set(h).add(i) : new Set([...h].filter((x) => x !== i))))}
            onAdd={(blockId, key) => {
              const label = v.text.slice(0, MAX_LABEL);
              onAdd(blockId, { key, label, on: true });
              setAdded((a) => [...a.filter((m) => m.index !== i), { index: i, blockId, key, label }]);
            }}
          />
        ))}
      </ul>
      <p className="m-0 border-t border-line-soft px-3 py-2 text-[11.5px] leading-[16px] text-ink-4">{t("fromSample.panel.hint")}</p>
    </>
  );

  const count = run.data ? t("fromSample.panel.count", { count: remaining }) : t("fromSample.panel.title");
  if (compact)
    return (
      <>
        <div className="border-b border-line-soft bg-panel px-3 py-2">
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)} className="min-h-11 w-full justify-center" icon={<AiMark size={13} />}>
            {count}
          </Button>
        </div>
        <Sheet
          open={open}
          onClose={() => setOpen(false)}
          title={
            <span className="inline-flex items-center gap-2">
              <AiMark size={14} />
              {t("fromSample.panel.title")}
            </span>
          }
          width={420}
        >
          {body}
        </Sheet>
      </>
    );
  return (
    <section aria-label={t("fromSample.panel.title")} className="border-b border-line-soft bg-panel">
      <h2 className="m-0 flex items-center gap-2 px-3 pt-2.5 text-[13px] font-semibold text-ink">
        <AiMark size={14} />
        {t("fromSample.panel.title")}
        {run.data && values.length > 0 && <span className="text-[12px] font-normal text-ink-4">{count}</span>}
      </h2>
      <div className="max-h-[220px] overflow-y-auto">{body}</div>
    </section>
  );
}

function Row({ value, layout, cat, readOnly, hidden, added, onHide, onAdd }: { value: UnmappedValue; layout: Layout; cat: LayoutCatalogue; readOnly: boolean; hidden: boolean; added: string | null; onHide: (on: boolean) => void; onAdd: (blockId: string, key: string) => void }) {
  const t = useDocT();
  const choices = useMemo(() => targets(layout, cat), [layout, cat]);
  const [adding, setAdding] = useState(false);
  const preset = choices.find((c) => c.block.id === value.block_id)?.block.id ?? choices[0]?.block.id ?? "";
  const [blockId, setBlockId] = useState(preset);
  const [key, setKey] = useState("");
  const chosen = choices.find((c) => c.block.id === blockId) ?? choices[0];
  const blockName = (b: LayoutBlock) => t(`designer.blocks.${b.kind}.name`);
  const blockOptions: Option[] = choices.map((c) => ({ value: c.block.id, label: blockName(c.block) }));
  const keyOptions: Option[] = (chosen?.free ?? []).map((k) => ({ value: k, label: t(`designer.items.${k as "number"}`) }));
  const where = value.cell ? t("fromSample.panel.cell", { cell: value.cell }) : value.page ? t("fromSample.panel.page", { page: value.page }) : null;

  return (
    <li className={cn("flex flex-col gap-1.5 px-3 py-2.5", (hidden || added) && "bg-subtle")}>
      <div className="flex min-w-0 flex-wrap items-start gap-x-3 gap-y-1">
        <span className="min-w-0 flex-1">
          <span className={cn("block break-words text-[13px] font-medium", hidden || added ? "text-ink-4" : "text-ink")}>{value.text}</span>
          <span className="block text-[12px] text-ink-4">{[where, t(`fromSample.panel.reasons.${value.reason}`)].filter(Boolean).join(" · ")}</span>
        </span>
        {added ? (
          <span className="flex items-center gap-1.5 text-[12px] text-ok-ink">
            <IconCheckCircle size={13} />
            {t("fromSample.panel.added", { block: added })}
          </span>
        ) : hidden ? (
          <span className="flex items-center gap-2 text-[12px] text-ink-4">
            {t("fromSample.panel.hidden")}
            <Button size="sm" variant="ghost" onClick={() => onHide(false)} className="touch:h-11">
              {t("fromSample.panel.showAgain")}
            </Button>
          </span>
        ) : (
          !readOnly && (
            <span className="flex items-center gap-1">
              <Button size="sm" variant="secondary" onClick={() => setAdding((a) => !a)} disabled={choices.length === 0} aria-expanded={adding} className="touch:h-11">
                {t("fromSample.panel.add")}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => onHide(true)} className="touch:h-11">
                {t("fromSample.panel.leaveOut")}
              </Button>
            </span>
          )
        )}
      </div>
      {adding && !added && !hidden && (
        <div className="flex flex-col gap-2 rounded-control border border-hairline bg-subtle p-2.5">
          {choices.length === 0 ? (
            <p className="m-0 text-[12.5px] text-ink-4">{t("fromSample.panel.noKeys")}</p>
          ) : (
            <>
              <div className="grid gap-2 sm:grid-cols-2">
                <Select
                  label={t("fromSample.panel.block")}
                  value={chosen?.block.id ?? ""}
                  onChange={(v) => {
                    setBlockId(v);
                    setKey("");
                  }}
                  options={blockOptions}
                />
                <Select label={t("fromSample.panel.field")} value={keyOptions.some((o) => o.value === key) ? key : ""} onChange={setKey} options={keyOptions} />
              </div>
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="ghost" onClick={() => setAdding(false)} className="touch:h-11">
                  {t("fromSample.panel.cancel")}
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={!chosen || !keyOptions.some((o) => o.value === key)}
                  onClick={() => {
                    if (!chosen) return;
                    onAdd(chosen.block.id, key);
                    setAdding(false);
                  }}
                  className="touch:h-11"
                >
                  {t("fromSample.panel.confirm")}
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </li>
  );
}
