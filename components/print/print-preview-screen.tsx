"use client";

// PRN-01…PRN-20 Print preview: one document, print-ready, in any document language on A4 or Letter.
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ErrorPanel } from "@/components/patterns/states/states";
import { Button, IconButton } from "@/components/ui/button";
import { Select } from "@/components/ui/combobox";
import { IconArrowLeft, IconLock, IconZoomIn, IconZoomOut, IconDoc } from "@/components/ui/icons";
import { Segmented, Skeleton } from "@/components/ui/primitives";
import { ApiError } from "@/lib/api/core";
import { cn } from "@/lib/cn";
import { usePermissions } from "@/lib/permissions";
import { useT } from "@/lib/i18n";
import { usePrintDocument } from "@/lib/print/api";
import { DOC_LANGS, isDocLang, LANG_NATIVE, type DocLang } from "@/lib/print/i18n";
import { KIND_META, PAPER_MM } from "@/lib/print/kinds";
import { samplesOf } from "@/lib/print/samples";
import { isPrintKind, type Paper, type PrintKind } from "@/lib/print/types";
import { IconFit, IconPages, IconPrinter } from "./icons";
import { PrintDocument } from "./print-document";

const MM_PX = 96 / 25.4;
const ZOOMS = [0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 2];

function isPaper(v: unknown): v is Paper {
  return v === "A4" || v === "Letter";
}

function typingIn(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) || el.getAttribute("role") === "combobox";
}

/** Fit-to-width zoom for the stack of sheets, from the space the canvas has. */
function useFitZoom(paper: Paper) {
  const ref = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(1);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const sheet = PAPER_MM[paper].w * MM_PX;
    const update = () => {
      const w = el.clientWidth;
      const gutter = w < 640 ? 16 : 64;
      setFit(Math.max(0.3, Math.min(1, (w - gutter) / sheet)));
    };
    update();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", update);
      return () => window.removeEventListener("resize", update);
    }
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [paper]);
  return { ref, fit };
}

export function PrintPreviewScreen({ kind, id, lang: langParam, paper: paperParam }: { kind: string; id: string; lang?: string; paper?: string }) {
  const t = useT("print");
  if (!isPrintKind(kind)) {
    return (
      <StateBlock icon={<IconDoc size={22} />} title={t("ui.preview.unknownKindTitle", { kind })}>
        <BackLink />
      </StateBlock>
    );
  }
  return <Preview kind={kind} id={id} langParam={langParam} paperParam={paperParam} />;
}

function Preview({ kind, id, langParam, paperParam }: { kind: PrintKind; id: string; langParam?: string; paperParam?: string }) {
  const t = useT("print");
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const query = usePrintDocument(kind, id);
  const data = query.data;
  const meta = KIND_META[kind];
  const lang: DocLang = isDocLang(langParam) ? langParam : (data?.lang ?? "en");
  const paper: Paper = isPaper(paperParam) ? paperParam : (data?.paper ?? meta.paper);
  const [pages, setPages] = useState<number | null>(null);
  const [zoom, setZoom] = useState<number | "fit">("fit");
  const { ref: canvasRef, fit } = useFitZoom(paper);
  const scale = zoom === "fit" ? fit : zoom;

  const setParam = useCallback(
    (key: string, value: string | null) => {
      const next = new URLSearchParams(search.toString());
      if (value === null) next.delete(key);
      else next.set(key, value);
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [router, pathname, search],
  );

  const stepZoom = useCallback(
    (dir: 1 | -1) => {
      const cur = zoom === "fit" ? fit : zoom;
      const next = dir > 0 ? ZOOMS.find((z) => z > cur + 0.001) : [...ZOOMS].reverse().find((z) => z < cur - 0.001);
      if (next) setZoom(next);
    },
    [zoom, fit],
  );

  // Nothing to print until the document is here (P on a state screen would print a blank page).
  const print = useCallback(() => {
    if (data) window.print();
  }, [data]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || typingIn(e.target)) return;
      if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        stepZoom(1);
      } else if (e.key === "-" || e.key === "_") {
        e.preventDefault();
        stepZoom(-1);
      } else if (e.key === "0") {
        e.preventDefault();
        setZoom("fit");
      } else if (e.key === "p" || e.key === "P") {
        e.preventDefault();
        print();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [stepZoom, print]);

  const samples = useMemo(() => samplesOf(kind), [kind]);
  const sampleOptions = samples.map((s) => ({ value: s.id, label: s.data.number, description: s.summary }));
  const langOptions = DOC_LANGS.map((l) => ({ value: l, label: LANG_NATIVE[l], description: data?.lang === l ? t("ui.preview.buyerLanguage") : undefined }));
  const title = t(`kinds.${kind}`);
  const onPages = useCallback((n: number) => setPages(n), []);

  const err = query.error;
  // The API enforces access; the role check only spares a request the person can't make. Unknown until /me loads.
  const perms = usePermissions();
  const roleHides = perms.ready && !perms.permissions.includes("trade:read");
  const forbidden = roleHides || (err instanceof ApiError && err.kind === "forbidden");
  const notFound = err instanceof ApiError && err.kind === "not_found";
  // A document that can't be shown has nothing to switch, zoom or print: the toolbar keeps only the way back.
  const failed = forbidden || notFound || (!!err && !query.isPending);
  // The sample switcher is a demo aid: only when this id is one of the samples (real ids come from records).
  const isSample = samples.some((s) => s.id === id);

  return (
    <>
      {/* The chosen paper sets the printer's page size; margins live inside each sheet. */}
      <style>{`@page { size: ${paper === "Letter" ? "letter" : "A4"}; margin: 0; }`}</style>
      <header className="pr-chrome sticky top-0 z-30 border-b border-line/80 bg-canvas/80 backdrop-blur-xl backdrop-saturate-150">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 md:px-6">
          <BackLink compact />
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <span className="mono shrink-0 rounded-md border border-line bg-panel px-1.5 py-0.5 text-[11.5px] text-ink-3">{meta.screen}</span>
            <span role={data ? undefined : "heading"} aria-level={data ? undefined : 1} className="m-0 truncate text-[15px] font-semibold tracking-[-0.01em] text-ink">{title}</span>
            {data && <span className="mono truncate text-[12.5px] text-ink-3 max-sm:hidden">{data.number}</span>}
            {pages !== null && data && (
              <span className="inline-flex shrink-0 items-center gap-1 text-[12.5px] text-ink-3 max-md:hidden" data-testid="page-count">
                <IconPages size={14} />
                {t("ui.preview.pages", { count: pages })}
              </span>
            )}
          </div>
          {!failed && (
            <div className="flex w-full flex-wrap items-center gap-2 xl:w-auto" data-testid="preview-controls">
              {isSample && samples.length > 1 && (
                <Select
                  label={t("ui.preview.sample")}
                  labelHidden
                  size="sm"
                  value={id}
                  options={sampleOptions}
                  onChange={(v) => router.push(`/print/${kind}/${v}${search.toString() ? `?${search.toString()}` : ""}`)}
                  className="w-[156px] max-md:flex-1 max-lg:hidden"
                />
              )}
              <Select label={t("ui.preview.language")} labelHidden size="sm" value={lang} options={langOptions} onChange={(v) => setParam("lang", v)} className="w-[150px] max-md:min-w-0 max-md:flex-1" />
              <Segmented
                label={t("ui.preview.paper")}
                size="sm"
                value={paper}
                onChange={(p) => setParam("paper", p)}
                items={[
                  { key: "A4", label: t("ui.paperSize.A4") },
                  { key: "Letter", label: t("ui.paperSize.Letter") },
                ]}
              />
              <div className="flex items-center rounded-control border border-line bg-panel max-md:hidden" role="group" aria-label={t("ui.preview.zoom")}>
                <IconButton label={t("ui.preview.zoomOut")} icon={<IconZoomOut size={15} />} size="sm" onClick={() => stepZoom(-1)} shortcut="-" />
                <span className="mono w-11 text-center text-[11.5px] tabular-nums text-ink-3" aria-live="polite">
                  {Math.round(scale * 100)}%
                </span>
                <IconButton label={t("ui.preview.zoomIn")} icon={<IconZoomIn size={15} />} size="sm" onClick={() => stepZoom(1)} shortcut="+" />
                <IconButton label={t("ui.preview.fit")} icon={<IconFit size={15} />} size="sm" onClick={() => setZoom("fit")} shortcut="0" className={cn(zoom === "fit" && "text-action")} />
              </div>
              <Button variant="primary" size="sm" icon={<IconPrinter size={15} />} onClick={print} disabled={!data} className="max-md:hidden xl:ms-0 md:ms-auto" title={t("ui.preview.shortcuts")}>
                {t("ui.preview.print")}
              </Button>
            </div>
          )}
        </div>
      </header>

      <main ref={canvasRef} className="relative overflow-x-auto pb-28 md:pb-16" aria-busy={query.isPending}>
        {query.isPending && !roleHides ? (
          <SheetSkeleton paper={paper} scale={scale} label={t("ui.preview.loading")} />
        ) : forbidden ? (
          <StateBlock icon={<IconLock size={22} />} title={t("ui.preview.forbiddenTitle")}>
            <p className="m-0">{t("ui.preview.forbiddenBody")}</p>
            <BackLink />
          </StateBlock>
        ) : notFound ? (
          <StateBlock icon={<IconDoc size={22} />} title={t("ui.preview.notFoundTitle")}>
            <p className="m-0">{t("ui.preview.notFoundBody")}</p>
            <BackLink />
          </StateBlock>
        ) : err || !data ? (
          <div className="mx-auto max-w-xl pt-10">
            <ErrorPanel error={err} onRetry={() => query.refetch()} />
          </div>
        ) : (
          <div
            className="pr-stack mx-auto flex w-max flex-col items-center gap-6 px-2 py-6 md:px-8 md:py-10"
            style={{ "--pr-scale": scale, "--pr-w": `${PAPER_MM[paper].w}mm`, "--pr-h": `${PAPER_MM[paper].h}mm` } as CSSProperties}
            data-testid="print-stack"
            data-lang={lang}
            data-paper={paper}
          >
            <PrintDocument data={data} lang={lang} paper={paper} id={id} onPages={onPages} />
          </div>
        )}
      </main>

      {data && (
        <div className="pr-chrome fixed inset-x-0 bottom-0 z-30 border-t border-line/80 bg-canvas/85 px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] backdrop-blur-xl md:hidden">
          <Button variant="primary" size="lg" icon={<IconPrinter size={16} />} onClick={print} className="h-11 w-full">
            {t("ui.preview.print")}
            {pages !== null && <span className="text-white/70">· {t("ui.preview.pages", { count: pages })}</span>}
          </Button>
        </div>
      )}
    </>
  );
}

function BackLink({ compact }: { compact?: boolean }) {
  const t = useT("print");
  return (
    <Link
      href="/print/gallery"
      className={cn(
        "press inline-flex items-center gap-1.5 rounded-control text-[13px] font-medium text-ink-3 hover:bg-hover hover:text-ink",
        compact ? "h-8 px-2 touch:h-11 max-md:px-2.5" : "mt-2 h-9 border border-control bg-panel px-3 touch:h-11",
      )}
    >
      <IconArrowLeft size={15} className="rtl:-scale-x-100" />
      <span className={cn(compact && "max-sm:sr-only")}>{t("ui.preview.back")}</span>
    </Link>
  );
}

function StateBlock({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div role="alert" className="mx-auto flex min-h-[60vh] max-w-[480px] flex-col items-center justify-center gap-3 px-6 py-16 text-center">
      <span className="flex size-12 items-center justify-center rounded-[14px] bg-subtle text-ink-4 ring-1 ring-inset ring-line">{icon}</span>
      <h2 className="m-0 text-[20px] font-semibold tracking-[-0.015em] text-ink">{title}</h2>
      <div className="flex flex-col items-center gap-3 text-[14px] leading-[21px] text-ink-3">{children}</div>
    </div>
  );
}

/** Loading: a sheet-shaped skeleton at the same size and position the document will take. */
function SheetSkeleton({ paper, scale, label }: { paper: Paper; scale: number; label: string }) {
  const p = PAPER_MM[paper];
  return (
    <div className="mx-auto flex w-max flex-col items-center px-2 py-6 md:px-8 md:py-10" style={{ zoom: scale }} role="status" aria-label={label}>
      <div className="rounded-[3px] bg-panel p-[14mm] shadow-lift ring-1 ring-line" style={{ width: `${p.w}mm`, height: `${p.h}mm` }}>
        <div className="flex items-start justify-between border-b border-line pb-[4mm]">
          <div className="flex gap-3">
            <Skeleton className="size-[12.5mm]" rounded="card" />
            <div className="flex flex-col gap-2 pt-1">
              <Skeleton className="h-4 w-56" />
              <Skeleton className="h-3 w-72" />
              <Skeleton className="h-3 w-40" />
            </div>
          </div>
          <div className="flex flex-col items-end gap-2">
            <Skeleton className="h-6 w-44" />
            <Skeleton className="h-3 w-28" />
          </div>
        </div>
        <div className="mt-[4mm] grid grid-cols-3 gap-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-24" rounded="card" />
          ))}
        </div>
        <Skeleton className="mt-[4mm] h-14" rounded="card" />
        <div className="mt-[4mm] flex flex-col gap-2">
          {Array.from({ length: 9 }, (_, i) => (
            <Skeleton key={i} className="h-7" />
          ))}
        </div>
        <div className="mt-[6mm] flex justify-end">
          <Skeleton className="h-28 w-[76mm]" rounded="card" />
        </div>
      </div>
    </div>
  );
}
