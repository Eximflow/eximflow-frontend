"use client";

/**
 * Pieces every Group I screen shares: catalogue lookups (type names), status labels, guard copy, links between the
 * documents screens, URL-driven dialogs, and the white A4 sheet that shows an HTML preview at any width.
 */
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n";
import { ApiError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { usePermissions } from "@/lib/permissions";
import { StatusText, ErrorPanel } from "@/components/patterns";
import { IconMinus, IconPlus } from "@/components/ui/icons";
import { useDocumentTypes, type DocumentRead, type DocumentStatus, type GeneratedStatus } from "@/lib/api/documents";
import { DOCUMENT_STATUS_TONE, GENERATED_STATUS_TONE, type Guard } from "@/lib/api/documents/logic";

export const useDocT = () => useT("documents");
export type DocT = ReturnType<typeof useDocT>;

/** The signed-in person's permissions for the guards (null while /me loads = allow, the API decides). */
export function usePerms() {
  const p = usePermissions();
  return p.ready ? p.permissions : null;
}

/** Document type code → its name from the catalogue ("CI" → "Commercial invoice"). */
export function useTypeNames(): (code: string | null | undefined) => string {
  const types = useDocumentTypes();
  const map = useMemo(() => new Map((types.data ?? []).map((t) => [t.code, t.name])), [types.data]);
  return useCallback((code) => (code ? (map.get(code) ?? code.replace(/_/g, " ")) : ""), [map]);
}

/** "Commercial invoice INV/0409/26". */
export function docTitle(typeName: string, doc: Pick<DocumentRead, "doc_number" | "original_filename">): string {
  return doc.doc_number ? `${typeName} ${doc.doc_number}` : typeName || doc.original_filename;
}

/** Plain words for a refused guard ("This document is finalised. Revise it to make a new version."). */
export function guardText(t: DocT, g: Guard): string | null {
  if (g.ok) return null;
  if (g.reason === "blocking_open") return t("guards.blocking_open", { rules: (g.detail ?? []).join(", ") });
  if (g.reason === "generated_field") return t("guards.generated_field", { fields: (g.detail ?? []).join(", ") });
  return t(`guards.${g.reason}`);
}

export function DocumentStatusText({ status, className }: { status: DocumentStatus; className?: string }) {
  const t = useDocT();
  return (
    <StatusText tone={DOCUMENT_STATUS_TONE[status]} className={className}>
      {t(`status.${status}`)}
    </StatusText>
  );
}

export function GeneratedStatusText({ status, className }: { status: GeneratedStatus; className?: string }) {
  const t = useDocT();
  return (
    <StatusText tone={GENERATED_STATUS_TONE[status]} className={className}>
      {t(`generated.${status}`)}
    </StatusText>
  );
}

/** Where a document opens: a generated draft in its editor (DOC-04), everything else in the viewer (DOC-05). */
export function docHref(doc: Pick<DocumentRead, "id" | "source" | "locked_at" | "is_current" | "archived_at">): string {
  if (doc.source === "generated" && !doc.locked_at && doc.is_current && !doc.archived_at) return `/documents/${doc.id}/edit`;
  return `/documents/${doc.id}`;
}

export const reviewHref = (id: string) => `/documents/${id}/review`;
export const shipmentHref = (id: string) => `/shipments/${id}`;
export const consistencyHref = (shipmentId: string) => `/shipments/${shipmentId}/consistency`;
export const setHref = (id: string) => `/document-sets/${id}`;

/**
 * Dialogs opened by URL so other modules link straight to them (`/documents?upload=1&shipment=…`). `open(name,
 * params)` adds the params, `close(...names)` removes them; history is replaced so Back leaves the page.
 */
export function useUrlDialogs() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const write = useCallback(
    (patch: Record<string, string | null>) => {
      const next = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v === null) next.delete(k);
        else next.set(k, v);
      }
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [params, router, pathname],
  );
  return { params, write };
}

/** Error copy for a failed write: the server's words when written for people, else the catalogue's. */
// #229 out-of-date: the reissue refusals (and the generate errors a reissue can hit) say the same plain sentence in every locale.
const REISSUE_CODES = new Set(["document_not_issued", "document_superseded", "reissue_not_supported", "unvalued_lines", "forwarder_required"]);

export function useErrorCopy(): (err: unknown) => string {
  const base = useErrorText();
  const t = useDocT();
  return useCallback(
    (err: unknown) => {
      const code = err instanceof ApiError ? err.code : undefined;
      return code && REISSUE_CODES.has(code) ? (t as unknown as (k: string) => string)(`outOfDate.errors.${code}`) : base(err);
    },
    [base, t],
  );
}

/**
 * Clean document HTML for display: parsed inertly (nothing runs), then scripts, frames, embeds, base/meta tags,
 * event-handler attributes and javascript: URLs are removed. Styles are kept; `html`/`body` selectors are pointed
 * at the paper element so they apply inside the shadow root.
 */
export function cleanDocumentHtml(html: string): string {
  if (typeof DOMParser === "undefined") return "";
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script, iframe, frame, object, embed, base, meta, link:not([rel=stylesheet])").forEach((el) => el.remove());
  doc.querySelectorAll("*").forEach((el) => {
    for (const attr of [...el.attributes]) {
      const name = attr.name.toLowerCase();
      // Any attribute carrying a script URL goes (href, src, action, formaction, xlink:href, SVG animate values…).
      if (name.startsWith("on") || /^\s*(javascript|vbscript):/i.test(attr.value.replace(/[\u0000-\u0020]/g, ""))) el.removeAttribute(attr.name);
    }
  });
  const styles = [...doc.querySelectorAll("style")].map((st) => st.textContent ?? "").join("\n").replace(/(^|[},\s])(html|body)(?=[\s{,.:#[])/g, "$1.paper-body");
  doc.querySelectorAll("style").forEach((st) => st.remove());
  const dir = doc.documentElement.getAttribute("dir") ?? doc.body.getAttribute("dir");
  const lang = doc.documentElement.getAttribute("lang") ?? doc.body.getAttribute("lang");
  return `<style>:host{all:initial;display:block}.paper-body{position:relative;min-height:100%;background:var(--color-paper);color:black}${styles}</style><div class="paper-body"${dir ? ` dir="${dir}"` : ""}${lang ? ` lang="${lang}"` : ""}>${doc.body.innerHTML}</div>`;
}

/** Document HTML on white paper in a shadow root: its styles can't leak into the app, and nothing in it runs. */
function PaperHtml({ html, title, className, style }: { html: string; title: string; className?: string; style?: React.CSSProperties }) {
  const host = useRef<HTMLDivElement>(null);
  const root = useRef<ShadowRoot | null>(null);
  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    // Closed: the paper's own headings stay out of the page's outline (the page has one h1).
    root.current ??= el.attachShadow({ mode: "closed" });
    root.current.innerHTML = cleanDocumentHtml(html);
  }, [html]);
  return <div ref={host} role="document" aria-label={title} className={cn("block overflow-hidden bg-paper", className)} style={style} />;
}

/** A4 at 96 dpi: the paper renders at this size and scales to fit. */
const PAGE_W = 794;
const PAGE_H = 1123;

/**
 * An HTML document on white paper, scaled to the pane (or zoomed), with a quiet status line. The paper is white
 * in both themes (it is what prints). The HTML is cleaned and rendered inert in a closed shadow root (PaperHtml).
 */
export function HtmlSheet({
  html,
  title,
  loading,
  stale,
  error,
  onRetry,
  toolbar = true,
  status,
  className,
  pages = 1,
  minHeight,
}: {
  html: string | null | undefined;
  title: string;
  loading?: boolean;
  stale?: boolean;
  error?: unknown;
  onRetry?: () => void;
  toolbar?: boolean;
  /** Overrides the status text ("Up to date", "Updating…"). */
  status?: ReactNode;
  className?: string;
  /** Pages tall the frame should be (long packing lists). */
  pages?: number;
  minHeight?: number;
}) {
  const t = useDocT();
  const ref = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(0.6);
  const [zoomPick, setZoom] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setFit(Math.max(0.2, Math.min(1.25, (el.clientWidth - (toolbar ? 32 : 0)) / PAGE_W)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [toolbar]);
  const zoom = zoomPick ?? fit;
  const height = PAGE_H * pages;
  const state = error && !html ? "error" : stale || loading ? "updating" : "ready";
  return (
    <section aria-label={title} className={cn("flex min-w-0 flex-col overflow-hidden", toolbar && "rounded-card border border-hairline bg-sunken", className)}>
      {toolbar && (
        <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line-soft bg-panel px-3 text-[12px] text-ink-4 max-md:h-12">
          <span aria-hidden="true" className={cn("size-1.5 rounded-full", state === "error" ? "bg-block" : state === "updating" ? "animate-pulse bg-warn" : "bg-ok")} />
          <span aria-live="polite" className="min-w-0 truncate">
            {status ?? (state === "error" ? t("preview.failed") : state === "updating" ? t("preview.updating") : t("preview.upToDate"))}
          </span>
          <span className="ms-auto flex items-center gap-0.5">
            <button type="button" onClick={() => setZoom(Math.max(0.3, +(zoom - 0.1).toFixed(2)))} aria-label={t("preview.zoomOut")} className="press flex size-7 items-center justify-center rounded-control text-ink-3 hover:bg-hover hover:text-ink touch:size-11">
              <IconMinus size={14} />
            </button>
            <button type="button" onClick={() => setZoom(null)} title={t("preview.fit")} className="mono h-7 min-w-12 rounded-control px-1 text-center text-ink-3 tabular hover:bg-hover hover:text-ink touch:h-11">
              {Math.round(zoom * 100)}%
            </button>
            <button type="button" onClick={() => setZoom(Math.min(1.8, +(zoom + 0.1).toFixed(2)))} aria-label={t("preview.zoomIn")} className="press flex size-7 items-center justify-center rounded-control text-ink-3 hover:bg-hover hover:text-ink touch:size-11">
              <IconPlus size={14} />
            </button>
          </span>
        </div>
      )}
      <div ref={ref} tabIndex={toolbar ? 0 : undefined} role={toolbar ? "region" : undefined} aria-label={toolbar ? t("preview.scroll") : undefined} className={cn("relative min-w-0 flex-1 overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-action/40", toolbar && "p-4")} style={minHeight ? { minHeight } : undefined}>
        {error && !html ? (
          <ErrorPanel error={error} onRetry={onRetry} compact />
        ) : html ? (
          <div className="mx-auto overflow-hidden rounded-[2px] bg-paper shadow-lift ring-1 ring-hairline" style={{ width: PAGE_W * zoom, height: height * zoom }}>
            <PaperHtml html={html} title={title} className={cn("transition-opacity duration-200", stale && "opacity-60")} style={{ width: PAGE_W, height, transform: `scale(${zoom})`, transformOrigin: "top left" }} />
          </div>
        ) : (
          <div aria-hidden="true" className="mx-auto flex flex-col gap-3 rounded-[2px] bg-paper p-[6%] shadow-lift ring-1 ring-hairline" style={{ width: PAGE_W * zoom, height: PAGE_H * zoom }}>
            <span className="skeleton h-[3%] w-1/3 rounded" />
            <span className="skeleton h-[1.5%] w-2/3 rounded" />
            <span className="skeleton mt-[6%] h-[10%] rounded" />
            <span className="skeleton h-[24%] rounded" />
            <span className="skeleton h-[8%] w-1/2 rounded" />
          </div>
        )}
      </div>
    </section>
  );
}

/** A titled panel inside a screen: hairline card, small heading, optional actions on the right. */
export function Panel({ title, meta, actions, children, className, bodyClassName, id }: { title?: ReactNode; meta?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; bodyClassName?: string; id?: string }) {
  return (
    <section aria-labelledby={id && title ? `${id}-title` : undefined} className={cn("min-w-0 rounded-card border border-hairline bg-panel shadow-raise", className)}>
      {(title || actions) && (
        <header className="flex min-h-11 flex-wrap items-center justify-between gap-2 border-b border-line-soft px-4 py-2">
          <div className="flex min-w-0 items-baseline gap-2">
            {title && (
              <h2 id={id ? `${id}-title` : undefined} className="m-0 truncate text-[13.5px] font-semibold text-ink">
                {title}
              </h2>
            )}
            {meta && <span className="truncate text-[12.5px] text-ink-4">{meta}</span>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-1.5">{actions}</div>}
        </header>
      )}
      <div className={cn("min-w-0", bodyClassName)}>{children}</div>
    </section>
  );
}

/** "v2" chip. */
export function VersionChip({ version, className }: { version: number; className?: string }) {
  return <span className={cn("mono inline-flex h-5 items-center rounded-full bg-subtle px-1.5 text-[11.5px] text-ink-3 ring-1 ring-inset ring-hairline", className)}>v{version}</span>;
}
