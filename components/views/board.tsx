"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { errorMessage } from "@/lib/api/core";
import { cn } from "@/lib/cn";
import { useToast } from "@/components/ui/toast";
import { usePatternsT } from "@/components/patterns/i18n";

export interface BoardColumn<T> {
  key: string;
  label: string;
  items: T[];
  /** Small decorative mark before the label. */
  glyph?: ReactNode;
  /** Right side of the header, e.g. a money sum. */
  meta?: ReactNode;
}

export interface BoardMove<T> {
  /** Return a reason to refuse a drop on `to` (shown on the column and in a toast), or null to allow it. */
  check?: (item: T, from: string, to: string) => string | null;
  /** Persist the move. The card moves at once; if this rejects it goes back and the error is shown. */
  onMove: (item: T, from: string, to: string) => Promise<unknown> | void;
}

export interface BoardProps<T> {
  label: string;
  columns: BoardColumn<T>[];
  getId: (item: T) => string;
  /** Used in screen-reader announcements, e.g. "EXP-0418 · Demo Chemie". */
  getLabel: (item: T) => string;
  renderCard: (item: T) => ReactNode;
  href?: (item: T) => string;
  onOpen?: (item: T) => void;
  /** Omit when the grouping can't be changed by hand; then say why in `lockedReason`. */
  move?: BoardMove<T>;
  lockedReason?: string;
  /** The card whose details are open next to the board. */
  selectedId?: string | null;
  onAdd?: (columnKey: string) => void;
  addLabel?: (column: BoardColumn<T>) => string;
  emptyText?: string;
  className?: string;
}

interface Drag<T> {
  id: string;
  item: T;
  from: string;
  over: string | null;
  mode: "pointer" | "keyboard";
}

const CARD =
  "relative flex select-none flex-col gap-[9px] rounded-[10px] border border-hairline bg-panel px-[13px] py-3 text-start text-ink shadow-[0_1px_2px_rgb(24_24_27/0.04)] transition-[border-color,box-shadow,transform,opacity] duration-200 [-webkit-touch-callout:none] hover:border-ink-6 hover:text-ink hover:shadow-[0_8px_20px_-10px_rgb(24_24_27/0.18)]";

const START_PX = 5;
const LONG_PRESS_MS = 220;
const EDGE_PX = 64;

/** Nearest ancestor that scrolls vertically (the app panel), or the page. */
function verticalScroller(el: HTMLElement | null): HTMLElement {
  for (let p = el?.parentElement; p; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY;
    if ((oy === "auto" || oy === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return (document.scrollingElement as HTMLElement) ?? document.documentElement;
}

/**
 * Kanban board shared by every list page. Cards can be dragged between columns with a mouse,
 * a long press on touch, or the keyboard (Space to pick up, ←/→ to choose a column, Space to drop, Esc to cancel).
 */
export function Board<T>({ label, columns, getId, getLabel, renderCard, href, onOpen, move, lockedReason, selectedId, onAdd, addLabel, emptyText, className }: BoardProps<T>) {
  const t = usePatternsT();
  const toast = useToast();
  const helpId = useId();
  const scrollRef = useRef<HTMLDivElement>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag<T> | null>(null);
  const [ghost, setGhost] = useState<{ width: number; dx: number; dy: number; x: number; y: number } | null>(null);
  const [announce, setAnnounce] = useState("");
  /**
   * Optimistic placements: card id → column. A confirmed move remembers the data it was confirmed against;
   * once the parent passes newer data, that data is the truth again.
   */
  const [placed, setPlaced] = useState<Record<string, { to: string; settledOn?: BoardColumn<T>[] }>>({});
  const pointer = useRef({ x: 0, y: 0 });
  const suppressClick = useRef(false);
  const dragRef = useRef<Drag<T> | null>(null);
  const columnsRef = useRef(columns);
  useEffect(() => {
    dragRef.current = drag;
  }, [drag]);
  useEffect(() => {
    columnsRef.current = columns;
  }, [columns]);

  const shown = useMemo(() => {
    const moves = Object.entries(placed).filter(([, v]) => !v.settledOn || v.settledOn === columns);
    if (!moves.length) return columns;
    const moving = new Map<string, T>();
    const cols = columns.map((c) => ({
      ...c,
      items: c.items.filter((it) => {
        const p = moves.find(([id]) => id === getId(it))?.[1];
        if (p && p.to !== c.key) {
          moving.set(getId(it), it);
          return false;
        }
        return true;
      }),
    }));
    for (const [id, { to }] of moves) {
      const it = moving.get(id);
      const col = cols.find((c) => c.key === to);
      if (it && col) col.items = [it, ...col.items];
    }
    return cols;
  }, [columns, placed, getId]);

  const colLabel = useCallback((key: string | null) => columns.find((c) => c.key === key)?.label ?? "", [columns]);
  const refusal = useCallback(
    (d: Drag<T>, to: string | null) => (to && to !== d.from && move?.check ? move.check(d.item, d.from, to) : null),
    [move],
  );

  const finish = useCallback(
    async (d: Drag<T>) => {
      setDrag(null);
      setGhost(null);
      const to = d.over;
      if (!to || to === d.from || !move) {
        setAnnounce(t("viewsUi.board.stays", { item: getLabel(d.item), column: colLabel(d.from) }));
        return;
      }
      const reason = refusal(d, to);
      if (reason) {
        setAnnounce(reason);
        toast(reason, { tone: "block" });
        return;
      }
      setPlaced((p) => ({ ...p, [d.id]: { to } }));
      setAnnounce(t("viewsUi.board.moved", { item: getLabel(d.item), column: colLabel(to) }));
      try {
        await move.onMove(d.item, d.from, to);
        setPlaced((p) => (p[d.id] ? { ...p, [d.id]: { to, settledOn: columnsRef.current } } : p));
      } catch (err) {
        setPlaced((p) => {
          const next = { ...p };
          delete next[d.id];
          return next;
        });
        const msg = errorMessage(err);
        setAnnounce(t("viewsUi.board.moveFailed", { item: getLabel(d.item), error: msg }));
        toast(msg, { tone: "block" });
      }
    },
    [move, refusal, getLabel, colLabel, toast, t],
  );

  // ---------- pointer (mouse, pen, touch long-press) ----------

  const columnAt = (x: number, y: number) => (document.elementFromPoint(x, y)?.closest("[data-board-col]") as HTMLElement | null)?.dataset.boardCol ?? null;

  useEffect(() => {
    if (drag?.mode !== "pointer") return;
    let raf = 0;
    const vScroller = verticalScroller(scrollRef.current);
    const tick = () => {
      const { x, y } = pointer.current;
      const h = scrollRef.current;
      if (h) {
        const r = h.getBoundingClientRect();
        if (x < r.left + EDGE_PX) h.scrollLeft -= Math.ceil((r.left + EDGE_PX - x) / 4);
        else if (x > r.right - EDGE_PX) h.scrollLeft += Math.ceil((x - (r.right - EDGE_PX)) / 4);
      }
      const top = vScroller === document.scrollingElement ? 0 : vScroller.getBoundingClientRect().top;
      const bottom = vScroller === document.scrollingElement ? window.innerHeight : vScroller.getBoundingClientRect().bottom;
      if (y < top + EDGE_PX) vScroller.scrollTop -= Math.ceil((top + EDGE_PX - y) / 4);
      else if (y > bottom - EDGE_PX) vScroller.scrollTop += Math.ceil((y - (bottom - EDGE_PX)) / 4);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    const onMove = (e: PointerEvent) => {
      pointer.current = { x: e.clientX, y: e.clientY };
      if (ghostRef.current && ghost) ghostRef.current.style.transform = `translate(${e.clientX - ghost.dx}px, ${e.clientY - ghost.dy}px) rotate(1.5deg)`;
      const over = columnAt(e.clientX, e.clientY);
      setDrag((d) => (d && d.over !== over ? { ...d, over } : d));
    };
    const onUp = () => {
      const d = dragRef.current;
      if (d) void finish(d);
      suppressClick.current = true;
      setTimeout(() => (suppressClick.current = false), 0);
    };
    const onCancel = () => {
      setDrag(null);
      setGhost(null);
    };
    const onKey = (e: globalThis.KeyboardEvent) => e.key === "Escape" && onCancel();
    // While a touch drag is on, the finger moves the card, not the page.
    const noScroll = (e: TouchEvent) => e.cancelable && e.preventDefault();
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey);
    window.addEventListener("touchmove", noScroll, { passive: false });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("touchmove", noScroll);
    };
  }, [drag?.mode, ghost, finish]);

  const onPointerDown = (e: ReactPointerEvent<HTMLElement>, item: T, from: string) => {
    if (!move || e.button !== 0 || (e.target as HTMLElement).closest("[data-no-drag]")) return;
    const card = e.currentTarget;
    const start = { x: e.clientX, y: e.clientY };
    const touch = e.pointerType !== "mouse";
    let timer = 0;
    const begin = (x: number, y: number) => {
      cleanup();
      const r = card.getBoundingClientRect();
      pointer.current = { x, y };
      setGhost({ width: r.width, dx: x - r.left, dy: y - r.top, x, y });
      setDrag({ id: getId(item), item, from, over: from, mode: "pointer" });
      setAnnounce(t("viewsUi.board.pickedUp", { item: getLabel(item) }));
      if (touch) navigator.vibrate?.(10);
    };
    const onMove = (ev: PointerEvent) => {
      const far = Math.hypot(ev.clientX - start.x, ev.clientY - start.y);
      if (touch) {
        if (far > 8) cleanup(); // the finger is scrolling, not dragging
      } else if (far > START_PX) begin(ev.clientX, ev.clientY);
    };
    const cleanup = () => {
      clearTimeout(timer);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", cleanup);
      window.removeEventListener("pointercancel", cleanup);
    };
    if (touch) timer = window.setTimeout(() => begin(start.x, start.y), LONG_PRESS_MS);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", cleanup);
    window.addEventListener("pointercancel", cleanup);
  };

  // ---------- keyboard ----------

  const onKeyDown = (e: KeyboardEvent<HTMLElement>, item: T, from: string) => {
    if (!move) return;
    const d = drag?.mode === "keyboard" && drag.id === getId(item) ? drag : null;
    if (!d) {
      if (e.key === " ") {
        e.preventDefault();
        setDrag({ id: getId(item), item, from, over: from, mode: "keyboard" });
        setAnnounce(t("viewsUi.board.pickedUpKeys", { item: getLabel(item), column: colLabel(from) }));
      }
      return;
    }
    const keys = shown.map((c) => c.key);
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      const i = keys.indexOf(d.over ?? d.from);
      const over = keys[Math.min(keys.length - 1, Math.max(0, i + (e.key === "ArrowRight" ? 1 : -1)))];
      setDrag({ ...d, over });
      const reason = refusal(d, over);
      setAnnounce(reason ? t("viewsUi.board.overRefused", { column: colLabel(over), reason }) : t("viewsUi.board.over", { column: colLabel(over) }));
      document.querySelector(`[data-board-col="${CSS.escape(over)}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
    } else if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      void finish(d);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setDrag(null);
      setAnnounce(t("viewsUi.board.stays", { item: getLabel(item), column: colLabel(from) }));
    }
  };

  const target = drag && drag.over !== drag.from ? drag.over : null;
  const targetReason = drag && target ? refusal(drag, target) : null;

  return (
    <section aria-label={label} className={cn("flex flex-col gap-2", className)}>
      {!move && lockedReason && <p className="m-0 text-[12.5px] text-ink-4">{lockedReason}</p>}
      <p id={helpId} className="sr-only">
        {move ? t("viewsUi.board.help") : ""}
      </p>
      {/* Focusable so a keyboard can scroll the lanes even when none holds a card. */}
      <div ref={scrollRef} tabIndex={0} className="-mx-4 overflow-x-auto px-4 pb-2.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus md:mx-0 md:px-0">
        <div className="flex items-start gap-3 max-md:w-max">
          {shown.map((c) => {
            const isTarget = target === c.key;
            return (
              <div
                key={c.key}
                data-board-col={c.key}
                role="group"
                aria-label={`${c.label}, ${c.items.length}`}
                className={cn(
                  "relative flex w-[84vw] shrink-0 flex-col gap-2 rounded-card bg-canvas px-2 pb-2.5 pt-2 outline-2 outline-offset-[-2px] transition-[outline-color,background-color] md:max-w-[360px] md:flex-[1_0_264px]",
                  isTarget ? (targetReason ? "bg-block-tint outline outline-block-line" : "bg-action-tint outline outline-action") : "outline-transparent",
                )}
              >
                <div className="flex h-[30px] items-center gap-2 px-1.5">
                  {c.glyph}
                  <span className="truncate text-[13px] font-medium">{c.label}</span>
                  <span className="mono text-[12.5px] text-ink-4">{c.items.length}</span>
                  <span className="ms-auto flex items-center gap-1">
                    {c.meta && c.items.length > 0 && <span className="mono text-[12px] text-ink-4">{c.meta}</span>}
                    {onAdd && (
                      <button
                        type="button"
                        onClick={() => onAdd(c.key)}
                        aria-label={addLabel ? addLabel(c) : t("viewsUi.board.addTo", { column: c.label })}
                        className="flex size-7 items-center justify-center rounded-md text-[16px] leading-none text-ink-4 hover:bg-panel hover:text-ink touch:size-11"
                      >
                        +
                      </button>
                    )}
                  </span>
                </div>
                {isTarget && targetReason && <p className="m-0 rounded-md bg-panel/70 px-2 py-1.5 text-[12px] text-block-ink">{targetReason}</p>}
                {c.items.map((it) => {
                  const id = getId(it);
                  const dragging = drag?.id === id;
                  const common = {
                    "aria-current": selectedId === id ? ("true" as const) : undefined,
                    "aria-describedby": move ? helpId : undefined,
                    "aria-roledescription": move ? t("viewsUi.board.draggable") : undefined,
                    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => onPointerDown(e, it, c.key),
                    onKeyDown: (e: KeyboardEvent<HTMLElement>) => onKeyDown(e, it, c.key),
                    onClickCapture: (e: ReactMouseEvent) => {
                      if (suppressClick.current) {
                        e.preventDefault();
                        e.stopPropagation();
                      }
                    },
                    onContextMenu: (e: ReactMouseEvent) => {
                      if (drag) e.preventDefault();
                    },
                    className: cn(
                      CARD,
                      move && "cursor-grab active:cursor-grabbing",
                      dragging && drag?.mode === "pointer" && "border-dashed opacity-40 shadow-none",
                      dragging && drag?.mode === "keyboard" && "outline outline-2 outline-action",
                      selectedId === id && !dragging && "border-action shadow-[0_0_0_1px_var(--color-action)]",
                    ),
                  };
                  const body = renderCard(it);
                  if (href)
                    return (
                      <Link key={id} href={href(it)} draggable={false} {...common}>
                        {body}
                      </Link>
                    );
                  if (onOpen)
                    return (
                      <button key={id} type="button" onClick={() => onOpen(it)} {...common}>
                        {body}
                      </button>
                    );
                  return (
                    <div key={id} tabIndex={move ? 0 : undefined} {...common}>
                      {body}
                    </div>
                  );
                })}
                {c.items.length === 0 && (
                  <div className={cn("rounded-[10px] border border-dashed py-4 text-center text-[12px] text-ink-3", isTarget && !targetReason ? "border-action text-action" : "border-control")}>
                    {isTarget && !targetReason ? t("viewsUi.board.dropHere") : (emptyText ?? t("viewsUi.board.empty"))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
      <div aria-live="assertive" className="sr-only">
        {announce}
      </div>
      {drag?.mode === "pointer" &&
        ghost &&
        createPortal(
          <div
            ref={ghostRef}
            aria-hidden="true"
            className={cn(CARD.replace("relative ", ""), "pointer-events-none fixed start-0 top-0 z-[120] shadow-[0_18px_40px_-12px_rgb(24_24_27/0.35)]")}
            style={{ width: ghost.width, transform: `translate(${ghost.x - ghost.dx}px, ${ghost.y - ghost.dy}px) rotate(1.5deg)` }}
          >
            {renderCard(drag.item)}
          </div>,
          document.body,
        )}
    </section>
  );
}
