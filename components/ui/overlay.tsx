"use client";

import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { ContextMenu as CM, Dialog as RD, DropdownMenu as DM, Popover as RP, Tooltip as RT } from "radix-ui";
import { cn } from "@/lib/cn";
import { Button } from "./button";
import { useUiT } from "./i18n";
import { IconChevronRight, IconClose } from "./icons";
import { Kbd } from "./kbd";
import { useToastClear } from "./toast";
import { popModal, pushModal } from "./top-layer";
import m from "./motion.module.css";
import { menuItem, surface } from "./styles";

/* ------------------------------------------------------------------ Dialog */

const FIRST_FIELD = "input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([disabled]):not([readonly]), select:not([disabled]), textarea:not([disabled]):not([readonly]), [contenteditable=true]";
const MARKED_FIELD = "[data-autofocus], [autofocus]";

/**
 * The field a dialog or drawer body should focus on open, so typing can start at once: an explicitly marked field
 * (`data-autofocus` / `autofocus`) wins, else the first editable field. `fallback: false` honours only the marked one.
 */
function firstField(root: HTMLElement | null, fallback = true): HTMLElement | null {
  if (!root) return null;
  const usable = (el: HTMLElement | null) => (el && !el.closest("[hidden], [inert]") ? el : null);
  const marked = Array.from(root.querySelectorAll<HTMLElement>(MARKED_FIELD)).find((el) => usable(el) && !el.matches(":disabled"));
  if (marked) return marked;
  return fallback ? usable(root.querySelector<HTMLElement>(FIRST_FIELD)) : null;
}

// Native modal dialogs can still tab out to browser chrome. Wrap only at the
// edges, leaving normal Tab navigation and keyboard handling inside widgets alone.
function wrapDialogFocus(event: KeyboardEvent<HTMLDialogElement>) {
  if (event.key !== "Tab" || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  const dialog = event.currentTarget;
  if (!(event.target instanceof Element) || event.target.closest("dialog") !== dialog) return;

  // Controls can become enabled or appear while the dialog stays open.
  const controls = Array.from(dialog.querySelectorAll<HTMLElement>(
    "a[href], button, input, select, textarea, summary, iframe, [tabindex], [contenteditable=true]",
  )).filter((el) =>
    (el.tabIndex >= 0 || (el.isContentEditable && !el.hasAttribute("tabindex"))) &&
    !el.matches(":disabled, input[type=hidden]") &&
    !el.closest("[hidden], [inert]") &&
    (el.checkVisibility?.({ checkVisibilityCSS: true }) ?? true),
  );
  const first = controls[0];
  const last = controls.at(-1);
  if (event.target === dialog || event.target === (event.shiftKey ? first : last)) {
    event.preventDefault();
    (event.shiftKey ? last : first)?.focus();
  }
}

const DIALOG_SIZE = { sm: "w-[min(420px,calc(100vw-24px))]", md: "w-[min(560px,calc(100vw-24px))]", lg: "w-[min(720px,calc(100vw-24px))]", xl: "w-[min(960px,calc(100vw-24px))]" } as const;

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  /** One sentence under the title. */
  description?: ReactNode;
  children?: ReactNode;
  /** Sticky action row (put the primary action last). */
  footer?: ReactNode;
  size?: keyof typeof DIALOG_SIZE;
  className?: string;
  /** Block Esc and backdrop clicks while something is saving. */
  dismissible?: boolean;
}

/**
 * Modal dialog on the native `<dialog>` (focus trap, Esc, inert page and top layer from the platform).
 * On phones it docks to the bottom as a sheet with 44 px targets.
 */
export function Dialog({ open, onClose, title, description, children, footer, size, className, dismissible = true }: DialogProps) {
  const t = useUiT();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();
  const opener = useRef<HTMLElement | null>(null);
  const modal = useRef(false);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    // Dev double effects (StrictMode) pop the dialog on the simulated unmount while it stays open: re-register it.
    if (open && d.open) {
      let isModal = modal.current;
      try {
        isModal ||= d.matches(":modal");
      } catch {
        /* no :modal support (jsdom): rely on having called showModal() */
      }
      if (isModal) pushModal(d);
    }
    if (open && !d.open) {
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (typeof d.showModal === "function") {
        d.showModal();
        modal.current = true;
        pushModal(d);
      } else d.setAttribute("open", "");
      // Initial focus on the first field, not the close button the platform would pick.
      firstField(d)?.focus({ preventScroll: true });
    }
    if (!open && d.open) {
      if (typeof d.close === "function") {
        d.close();
        modal.current = false;
        popModal(d);
      } else d.removeAttribute("open");
      // Focus goes back to what opened the dialog.
      const el = opener.current;
      if (el?.isConnected) el.focus({ preventScroll: true });
    }
  }, [open]);
  // A dialog its caller unmounts while open (`{x && <Dialog open />}`) never runs close(), so the browser can't
  // return focus: give it back to the control that opened it.
  useEffect(() => {
    const d = ref.current;
    return () => {
      if (d) popModal(d);
      const el = opener.current;
      if (!el) return;
      requestAnimationFrame(() => {
        if (el.isConnected && (!document.activeElement || document.activeElement === document.body)) el.focus({ preventScroll: true });
      });
    };
  }, []);
  return (
    <dialog
      ref={ref}
      onKeyDown={wrapDialogFocus}
      onCancel={(e) => {
        e.preventDefault();
        if (dismissible) onClose();
      }}
      onClose={() => {
        // Native closes that skip our effect (Esc past preventDefault, form method=dialog) leave the stack here;
        // a late event for a dialog that has since reopened must not pop it.
        if (ref.current && !ref.current.open) {
          modal.current = false;
          popModal(ref.current);
        }
        if (open) onClose();
      }}
      onClick={(e) => dismissible && e.target === ref.current && onClose()}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      className={cn(
        m.dialog,
        "m-auto max-h-[min(calc(var(--dvh)*0.88),880px)] overflow-hidden rounded-panel border border-line bg-panel p-0 text-ink shadow-lift backdrop:bg-scrim backdrop:backdrop-blur-[2px]",
        "max-md:mb-0 max-md:max-h-[calc(var(--dvh)*0.92)] max-md:w-full max-md:max-w-full max-md:rounded-b-none max-md:border-x-0 max-md:border-b-0",
        // A caller's own width wins (legacy dialogs pass `w-[…]`).
        /(^|\s)w-\[/.test(className ?? "") ? null : DIALOG_SIZE[size ?? "md"],
        className,
      )}
    >
      {open && (
        <div className="flex max-h-[inherit] flex-col">
          <div className="flex items-start justify-between gap-3 border-b border-hairline px-5 pb-3 pt-4">
            <div className="min-w-0">
              <h2 id={titleId} className="m-0 text-[15px] font-semibold leading-6 text-ink">
                {title}
              </h2>
              {description && (
                <p id={descId} className="m-0 mt-0.5 text-[13px] text-ink-4">
                  {description}
                </p>
              )}
            </div>
            {dismissible && <CloseButton label={t("dialog.close")} onClick={onClose} />}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
          {footer && <DialogFooter>{footer}</DialogFooter>}
        </div>
      )}
    </dialog>
  );
}

/** Padded body for dialogs and drawers. */
export function DialogBody({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("px-5 py-4", className)}>{children}</div>;
}

/** Action row: secondary actions first, primary last; full-width stacked on phones. */
export function DialogFooter({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useToastClear(ref);
  return (
    <div ref={ref} className={cn("flex flex-wrap items-center justify-end gap-2 border-t border-hairline bg-subtle px-5 py-3 max-md:flex-col-reverse max-md:items-stretch max-md:pb-[max(12px,env(safe-area-inset-bottom))] max-md:[&>*]:w-full", className)}>
      {children}
    </div>
  );
}

function CloseButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className="-me-1.5 flex size-8 shrink-0 items-center justify-center rounded-control text-ink-4 transition-colors hover:bg-subtle hover:text-ink touch:size-11">
      <IconClose size={14} />
    </button>
  );
}

/* ----------------------------------------------------------- ConfirmDialog */

export interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<unknown>;
  title: ReactNode;
  children?: ReactNode;
  /** Verb-first label naming the outcome, e.g. "Archive 3 parties". */
  confirmLabel: string;
  tone?: "danger" | "default";
  /** Destructive and irreversible: the person types this text (e.g. the record reference) to enable the action. */
  typeToConfirm?: string;
  busy?: boolean;
}

/** Ask before something consequential. Destructive and irreversible actions require typing a confirmation. */
export function ConfirmDialog({ open, onClose, onConfirm, title, children, confirmLabel, tone = "default", typeToConfirm, busy }: ConfirmDialogProps) {
  const t = useUiT();
  const [typed, setTyped] = useState("");
  const [running, setRunning] = useState(false);
  const inputId = useId();
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setTyped("");
  }
  const locked = !!typeToConfirm && typed.trim() !== typeToConfirm;
  const working = busy || running;
  const run = async () => {
    if (locked || working) return;
    setRunning(true);
    try {
      await onConfirm();
    } finally {
      setRunning(false);
    }
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      dismissible={!working}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={working}>
            {t("dialog.cancel")}
          </Button>
          <Button variant={tone === "danger" ? "dangerSolid" : "primary"} onClick={run} disabled={locked} loading={working}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-3 px-5 py-4 text-[13.5px] text-ink-3"
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        {children}
        {typeToConfirm && (
          <div className="flex flex-col gap-1.5">
            <label htmlFor={inputId} className="text-[13px] text-ink-2">
              {t("confirm.typeToConfirm", { text: "" })}
              <span className="mono ms-1 rounded bg-subtle px-1 py-px text-[12.5px] text-ink">{typeToConfirm}</span>
            </label>
            <input
              id={inputId}
              autoComplete="off"
              spellCheck={false}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              className="mono h-9 rounded-control border border-control bg-panel px-3 text-[13px] text-ink outline-none focus:border-action focus:ring-3 focus:ring-action/15 touch:h-11"
            />
          </div>
        )}
      </form>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ Drawer */

const DRAWER_W = { sm: 480, md: 720, lg: 960 } as const;

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  /** Buttons in the header, before the close button (e.g. "Open full page"). */
  actions?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  /** 480 / 720 / 960 px; any width becomes a full-screen sheet on phones. */
  size?: keyof typeof DRAWER_W;
  /** Explicit width in px (legacy `Sheet` widths). */
  width?: number;
  /** Non-modal drawers leave the page usable (record preview beside a list). */
  modal?: boolean;
  /** Form / "New …" drawers: focus the first editable field of the body on open. Read-only drawers keep focus on the panel. */
  autoFocusField?: boolean;
}

/** Side panel from the inline end; a full-screen sheet on phones. Focus is trapped while modal. */
export function Drawer({ open, onClose, title, description, actions, children, footer, size = "sm", width, modal = true, autoFocusField = false }: DrawerProps) {
  const t = useUiT();
  const restore = useRef<HTMLElement | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const w = width ?? DRAWER_W[size];
  return (
    <RD.Root open={open} onOpenChange={(o) => !o && onClose()} modal={modal}>
      <RD.Portal>
        {modal && <RD.Overlay className={cn(m.fade, "fixed inset-0 z-[80] bg-scrim")} />}
        <RD.Content
          onInteractOutside={(e) => !modal && e.preventDefault()}
          // Focus the panel itself (not the first header button, whose tooltip would swallow the first Esc).
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            restore.current = document.activeElement as HTMLElement | null;
            const panel = e.currentTarget as HTMLElement | null;
            // Only the body (never the header buttons or the footer); read-only drawers keep focus on the panel.
            (firstField(bodyRef.current, autoFocusField) ?? panel)?.focus?.({ preventScroll: true });
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            restore.current?.focus?.();
          }}
          className={cn(
            m.drawer,
            "fixed z-[81] flex flex-col bg-panel text-ink shadow-lift outline-none",
            "inset-0 md:inset-y-2 md:end-2 md:start-auto md:w-[min(var(--drawer-w),calc(100vw-16px))] md:rounded-panel md:border md:border-line",
          )}
          style={{ "--drawer-w": `${w}px` } as CSSProperties}
        >
          <div className="flex items-start justify-between gap-3 border-b border-hairline px-5 pb-3 pt-[max(14px,env(safe-area-inset-top))] md:pt-3.5">
            <div className="min-w-0">
              <RD.Title className="m-0 truncate text-[15px] font-semibold leading-6">{title}</RD.Title>
              {description ? <RD.Description className="m-0 mt-0.5 text-[13px] text-ink-4">{description}</RD.Description> : <RD.Description className="sr-only">{typeof title === "string" ? title : ""}</RD.Description>}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {actions}
              <RD.Close asChild>
                <button type="button" aria-label={t("dialog.close")} className="-me-1.5 flex size-8 items-center justify-center rounded-control text-ink-4 transition-colors hover:bg-subtle hover:text-ink touch:size-11">
                  <IconClose size={14} />
                </button>
              </RD.Close>
            </div>
          </div>
          <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {children}
          </div>
          {footer && <DialogFooter className="md:rounded-b-panel">{footer}</DialogFooter>}
        </RD.Content>
      </RD.Portal>
    </RD.Root>
  );
}

/** Legacy side panel (`width` in px). Prefer `Drawer`. */
export function Sheet({ open, onClose, title, children, width = 520, autoFocusField }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; width?: number; autoFocusField?: boolean }) {
  return (
    <Drawer open={open} onClose={onClose} title={title} width={width} autoFocusField={autoFocusField}>
      {children}
    </Drawer>
  );
}

/* ----------------------------------------------------------------- Popover */

export interface PopoverProps {
  trigger: ReactNode;
  children: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  side?: "top" | "right" | "bottom" | "left";
  align?: "start" | "center" | "end";
  className?: string;
  /** Accessible name of the popover content. */
  label?: string;
  /** Match the trigger's width (pickers). */
  matchWidth?: boolean;
  modal?: boolean;
}

/** Anchored panel for small forms and details; Esc and outside click close it; focus returns to the trigger. */
export function Popover({ trigger, children, open, onOpenChange, side = "bottom", align = "start", className, label, matchWidth, modal }: PopoverProps) {
  return (
    <RP.Root open={open} onOpenChange={onOpenChange} modal={modal}>
      <RP.Trigger asChild>{trigger}</RP.Trigger>
      <RP.Portal>
        <RP.Content
          side={side}
          align={align}
          sideOffset={6}
          collisionPadding={8}
          aria-label={label}
          className={cn(m.pop, surface, "z-[120] max-h-[var(--radix-popover-content-available-height)] max-w-[calc(100vw-16px)] overflow-auto p-3 outline-none", matchWidth && "w-[var(--radix-popover-trigger-width)]", className)}
        >
          {children}
        </RP.Content>
      </RP.Portal>
    </RP.Root>
  );
}

export const PopoverClose = RP.Close;
export const PopoverAnchor = RP.Anchor;

/* ----------------------------------------------------------------- Tooltip */

/** Short hint on hover and keyboard focus. Never the only place information lives. */
export function Tooltip({ content, children, side = "top", delay = 350, shortcut }: { content: ReactNode; children: ReactNode; side?: "top" | "right" | "bottom" | "left"; delay?: number; shortcut?: string }) {
  if (!content) return <>{children}</>;
  return (
    <RT.Provider delayDuration={delay} skipDelayDuration={200}>
      <RT.Root>
        <RT.Trigger asChild>{children}</RT.Trigger>
        <RT.Portal>
          <RT.Content side={side} sideOffset={6} collisionPadding={8} className={cn(m.pop, "z-[140] flex max-w-[280px] items-center gap-2 rounded-[7px] bg-ink px-2 py-1 text-[12px] leading-4 text-on-ink shadow-lift")}>
            {content}
            {shortcut && <Kbd tone="inverse" keys={shortcut} />}
          </RT.Content>
        </RT.Portal>
      </RT.Root>
    </RT.Provider>
  );
}

/* ------------------------------------------------------------------- Menus */

export type MenuEntry =
  | { kind?: "item"; key: string; label: ReactNode; icon?: ReactNode; shortcut?: string; onSelect?: () => void; tone?: "danger"; disabled?: boolean; hint?: ReactNode; items?: MenuEntry[] }
  | { kind: "check"; key: string; label: ReactNode; checked: boolean; onCheckedChange: (v: boolean) => void; disabled?: boolean }
  | { kind: "separator"; key: string }
  | { kind: "label"; key: string; label: ReactNode };

type MenuParts = typeof DM | typeof CM;

function MenuItems({ P, items }: { P: MenuParts; items: MenuEntry[] }) {
  return (
    <>
      {items.map((it) => {
        if (it.kind === "separator") return <P.Separator key={it.key} className="-mx-1 my-1 h-px bg-hairline" />;
        if (it.kind === "label")
          return (
            <P.Label key={it.key} className="px-2.5 pb-1 pt-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-ink-4">
              {it.label}
            </P.Label>
          );
        if (it.kind === "check")
          return (
            <P.CheckboxItem key={it.key} checked={it.checked} onCheckedChange={it.onCheckedChange} disabled={it.disabled} onSelect={(e) => e.preventDefault()} className={cn(menuItem, "ps-8")}>
              <P.ItemIndicator className="absolute start-2.5 text-action">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
                  <path d="M20 6 9 17l-5-5" />
                </svg>
              </P.ItemIndicator>
              {it.label}
            </P.CheckboxItem>
          );
        if (it.items?.length)
          return (
            <P.Sub key={it.key}>
              <P.SubTrigger disabled={it.disabled} className={cn(menuItem, "data-[state=open]:bg-subtle")}>
                {it.icon && <span className="flex w-4 shrink-0 justify-center text-ink-4">{it.icon}</span>}
                <span className="flex-1">{it.label}</span>
                <IconChevronRight size={13} className="text-ink-4 rtl:-scale-x-100" />
              </P.SubTrigger>
              <P.Portal>
                <P.SubContent sideOffset={4} collisionPadding={8} className={cn(m.pop, surface, "z-[131] min-w-44 p-1")}>
                  <MenuItems P={P} items={it.items} />
                </P.SubContent>
              </P.Portal>
            </P.Sub>
          );
        return (
          <P.Item key={it.key} disabled={it.disabled} onSelect={it.onSelect} className={cn(menuItem, it.tone === "danger" && "text-block-ink data-highlighted:bg-block-tint data-highlighted:text-block-ink")}>
            {it.icon && <span className={cn("flex w-4 shrink-0 justify-center", it.tone === "danger" ? "text-block-ink" : "text-ink-4")}>{it.icon}</span>}
            <span className="min-w-0 flex-1 truncate">{it.label}</span>
            {it.hint && <span className="text-[12px] text-ink-5">{it.hint}</span>}
            {it.shortcut && <Kbd keys={it.shortcut} />}
          </P.Item>
        );
      })}
    </>
  );
}

/** Actions menu on a trigger (usually an IconButton "More"). Arrow keys, type-ahead, Esc. */
export function DropdownMenu({ trigger, items, align = "end", side = "bottom", label, className }: { trigger: ReactNode; items: MenuEntry[]; align?: "start" | "center" | "end"; side?: "top" | "bottom" | "left" | "right"; label?: string; className?: string }) {
  return (
    <DM.Root modal={false}>
      <DM.Trigger asChild>{trigger}</DM.Trigger>
      <DM.Portal>
        <DM.Content align={align} side={side} sideOffset={6} collisionPadding={8} aria-label={label} className={cn(m.pop, surface, "z-[130] min-w-48 max-w-[calc(100vw-16px)] p-1", className)}>
          <MenuItems P={DM} items={items} />
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  );
}

/** Right-click (and long-press, and Shift+F10) menu on an area, e.g. a table row. */
export function ContextMenu({ children, items, label }: { children: ReactNode; items: MenuEntry[]; label?: string }) {
  return (
    <CM.Root modal={false}>
      <CM.Trigger asChild>{children}</CM.Trigger>
      <CM.Portal>
        <CM.Content collisionPadding={8} aria-label={label} className={cn(m.pop, surface, "z-[130] min-w-48 p-1")}>
          <MenuItems P={CM} items={items} />
        </CM.Content>
      </CM.Portal>
    </CM.Root>
  );
}
