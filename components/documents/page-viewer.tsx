"use client";

// The pages of a document with an evidence box over every value the AI (or a person) took from it (DOC-05,
// DOC-13). Click a box to select its field; selecting a field scrolls its box into view. Zoom fits the pane by
// default. Pages are images (the API renders them); boxes are normalised 0..1 from the top-left.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { IconMinus, IconPlus } from "@/components/ui/icons";
import type { DocumentPageImage } from "@/lib/api/documents";
import type { EvidenceBoxView } from "@/lib/api/documents/logic";
import { useDocT } from "./shared";

const BOX_TONE: Record<NonNullable<EvidenceBoxView["tone"]>, string> = {
  ai: "border-action/70 bg-action/[0.07]",
  ok: "border-ok/70 bg-ok/[0.07]",
  warn: "border-warn bg-warn/[0.12]",
  block: "border-block bg-block/[0.1]",
  info: "border-action/70 bg-action/[0.07]",
};

export function PageViewer({
  pages,
  boxes = [],
  activeBox,
  onBoxClick,
  title,
  loading,
  className,
}: {
  pages: DocumentPageImage[];
  boxes?: EvidenceBoxView[];
  activeBox?: string | null;
  onBoxClick?: (boxId: string) => void;
  title: string;
  loading?: boolean;
  className?: string;
}) {
  const t = useDocT();
  const scroller = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(0.5);
  const [zoomPick, setZoom] = useState<number | null>(null);
  const pageW = pages[0]?.width_px ?? 1240;

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => setFit(Math.max(0.2, Math.min(1.2, (el.clientWidth - 32) / pageW)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [pageW]);
  const zoom = zoomPick ?? fit;

  // Bring the selected field's box into view (centred), unless it is already comfortably visible.
  useEffect(() => {
    if (!activeBox || !scroller.current) return;
    const el = scroller.current.querySelector<HTMLElement>(`[data-box="${CSS.escape(activeBox)}"]`);
    if (!el) return;
    const s = scroller.current.getBoundingClientRect();
    const b = el.getBoundingClientRect();
    if (b.top < s.top + 48 || b.bottom > s.bottom - 48) el.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [activeBox, zoom]);

  return (
    <section aria-label={title} className={cn("flex min-h-0 min-w-0 flex-col overflow-hidden rounded-card border border-hairline bg-sunken", className)}>
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line-soft bg-panel px-3 text-[12px] text-ink-4 max-md:h-12">
        <span className="truncate">{loading ? t("guards.rendering") : t("viewer.pages", { count: pages.length })}</span>
        <span className="ms-auto flex items-center gap-0.5">
          <button type="button" onClick={() => setZoom(Math.max(0.2, +(zoom - 0.1).toFixed(2)))} aria-label={t("preview.zoomOut")} className="press flex size-7 items-center justify-center rounded-control text-ink-3 hover:bg-hover hover:text-ink touch:size-11">
            <IconMinus size={14} />
          </button>
          <button type="button" onClick={() => setZoom(null)} title={t("preview.fit")} className="mono h-7 min-w-12 rounded-control px-1 text-center text-ink-3 tabular hover:bg-hover hover:text-ink touch:h-11">
            {Math.round(zoom * 100)}%
          </button>
          <button type="button" onClick={() => setZoom(Math.min(2, +(zoom + 0.1).toFixed(2)))} aria-label={t("preview.zoomIn")} className="press flex size-7 items-center justify-center rounded-control text-ink-3 hover:bg-hover hover:text-ink touch:size-11">
            <IconPlus size={14} />
          </button>
        </span>
      </div>
      <div ref={scroller} tabIndex={0} role="region" aria-label={t("viewer.scrollPages")} className="relative min-h-0 flex-1 overflow-auto p-4 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-action/40">
        {loading || pages.length === 0 ? (
          <div aria-hidden="true" className="mx-auto flex flex-col gap-3 rounded-[2px] bg-paper p-[6%] shadow-lift ring-1 ring-hairline" style={{ width: pageW * zoom, height: pageW * 1.414 * zoom }}>
            <span className="skeleton h-[3%] w-1/3 rounded" />
            <span className="skeleton h-[1.5%] w-2/3 rounded" />
            <span className="skeleton mt-[6%] h-[18%] rounded" />
            <span className="skeleton h-[30%] rounded" />
          </div>
        ) : (
          <ol className="m-0 flex list-none flex-col items-center gap-4 p-0">
            {pages.map((p) => {
              const w = p.width_px * zoom;
              const h = p.height_px * zoom;
              const onPage = boxes.filter((b) => b.page === p.page_number);
              return (
                <li key={p.page_number} className="relative shrink-0 overflow-hidden rounded-[2px] bg-paper shadow-lift ring-1 ring-hairline" style={{ width: w, height: h }}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- page images are API-rendered (signed URLs or data URLs), not static assets */}
                  <img src={p.image_url} alt={t("viewer.pageAlt", { page: p.page_number, count: pages.length })} width={p.width_px} height={p.height_px} className="block h-full w-full select-none" draggable={false} />
                  {onPage.map((b) => {
                    const active = b.id === activeBox;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        data-box={b.id}
                        tabIndex={-1}
                        aria-label={t("viewer.showField", { field: b.label ?? "" })}
                        onClick={() => onBoxClick?.(b.id)}
                        className={cn(
                          "absolute rounded-[3px] border-[1.5px] transition-[box-shadow,background-color,border-color] duration-150",
                          BOX_TONE[b.tone ?? "ai"],
                          active ? "z-10 border-2 border-action bg-action/[0.12] shadow-[0_0_0_4px_color-mix(in_oklab,var(--color-action)_22%,transparent)]" : "hover:bg-action/[0.12]",
                        )}
                        style={{ left: `${b.bbox[0] * 100}%`, top: `${b.bbox[1] * 100}%`, width: `${(b.bbox[2] - b.bbox[0]) * 100}%`, height: `${(b.bbox[3] - b.bbox[1]) * 100}%` }}
                      >
                        {active && b.label && (
                          <span className="pointer-events-none absolute -top-6 start-0 whitespace-nowrap rounded-[5px] bg-action px-1.5 py-0.5 text-[11px] font-medium text-on-action shadow-lift">{b.label}</span>
                        )}
                      </button>
                    );
                  })}
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}
