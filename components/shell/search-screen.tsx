"use client";

// SH-04 Search results: across shipments, orders, parties, products, documents, invoices; matches BL, container,
// export-declaration and invoice numbers. GET /search?q=&types= with cursor pages.
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/api/core";
import { useSearchResults, type SubjectType } from "@/lib/api/search";
import { ShellIcon, type ShellIconName } from "./nav-icons";
import { PageBody, PageHeader } from "./panel";
import { HitText } from "./record-lookup";
import { pushRecent } from "./shell-state";
import { SUBJECT_ICON, subjectHref } from "./subject-links";
import { useT } from "./i18n";


export function SearchScreen() {
  const t = useT("shell");
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const q = params.get("q") ?? "";
  const type = (params.get("type") as SubjectType | null) ?? null;
  const [draft, setDraft] = useState(q);
  const input = useRef<HTMLInputElement>(null);
  const all = useSearchResults(q);
  const filtered = useSearchResults(q, type ? [type] : undefined);
  const list = type ? filtered : all;

  // Keep the field in step when the URL changes (back button, palette).
  const [lastQ, setLastQ] = useState(q);
  if (q !== lastQ) {
    setLastQ(q);
    setDraft(q);
  }

  useEffect(() => {
    if (draft.trim() === q.trim()) return;
    const id = window.setTimeout(() => {
      const sp = new URLSearchParams(params.toString());
      if (draft.trim()) sp.set("q", draft.trim());
      else sp.delete("q");
      sp.delete("type");
      router.replace(`${pathname}?${sp.toString()}`, { scroll: false });
    }, 250);
    return () => window.clearTimeout(id);
  }, [draft, q, params, pathname, router]);

  const counts = useMemo(() => {
    const m = new Map<SubjectType, number>();
    for (const h of all.items) m.set(h.subject_type, (m.get(h.subject_type) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [all.items]);

  const setType = (next: SubjectType | null) => {
    const sp = new URLSearchParams(params.toString());
    if (next) sp.set("type", next);
    else sp.delete("type");
    router.replace(`${pathname}?${sp.toString()}`, { scroll: false });
  };

  const loading = q.trim().length >= 2 && list.query.isPending;
  const short = q.trim().length < 2;

  return (
    <>
      <PageHeader title={t("search.title")} meta={!short && !loading ? t("search.count", { count: list.items.length, more: list.hasMore ? "more" : "exact" }) : undefined} />
      <PageBody width="narrow" className="gap-4">
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            input.current?.blur();
          }}
          className="relative"
        >
          <label htmlFor="search-q" className="sr-only">
            {t("search.label")}
          </label>
          <ShellIcon name="search" size={17} className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 text-ink-4" />
          <input
            ref={input}
            id="search-q"
            type="search"
            value={draft}
            autoFocus
            onChange={(e) => setDraft(e.target.value)}
            placeholder={t("search.placeholder")}
            className="h-12 w-full rounded-card border border-control bg-panel pe-4 ps-11 text-[15px] text-ink shadow-raise outline-none placeholder:text-ink-5 focus:border-action focus:shadow-[0_0_0_3px_color-mix(in_oklab,var(--color-action)_14%,transparent)] [&::-webkit-search-cancel-button]:hidden"
          />
        </form>

        {!short && counts.length > 1 && (
          <div role="group" aria-label={t("search.filter")} className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
            <Chip active={!type} onClick={() => setType(null)} label={t("search.all")} count={all.items.length} more={all.hasMore} />
            {counts.map(([k, n]) => (
              <Chip key={k} active={type === k} onClick={() => setType(k)} label={t(`subjects.${k}`)} count={n} more={all.hasMore} />
            ))}
          </div>
        )}

        {short ? (
          <Empty icon="search" title={t("search.startTitle")} body={t("search.startBody")} />
        ) : loading ? (
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0" aria-busy="true" aria-label={t("search.loading")}>
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <li key={i} className="flex items-center gap-3 rounded-card border border-line px-4 py-3">
                <span className="size-8 animate-pulse rounded-[9px] bg-subtle" />
                <span className="flex flex-1 flex-col gap-1.5">
                  <span className="h-3.5 w-2/5 animate-pulse rounded bg-subtle" />
                  <span className="h-3 w-1/4 animate-pulse rounded bg-subtle" />
                </span>
              </li>
            ))}
          </ul>
        ) : list.query.isError ? (
          <div role="alert" className="flex flex-col items-center gap-3 py-12 text-center">
            <p className="m-0 text-[14px] text-ink-2">{t("search.error")}</p>
            <p className="m-0 text-[12.5px] text-ink-4">{errorMessage(list.query.error)}</p>
            <button type="button" onClick={() => list.query.refetch()} className="press h-9 rounded-control border border-control bg-panel px-3.5 text-[13px] font-medium text-ink-2 hover:bg-subtle">
              {t("common.retry")}
            </button>
          </div>
        ) : list.items.length === 0 ? (
          <Empty icon="search" title={t("search.noneTitle", { q })} body={t("search.noneBody")} />
        ) : (
          <>
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
              {list.items.map((h) => {
                const href = subjectHref(h.subject_type, h.subject_id, h.subject.label);
                if (!href) {
                  return (
                    <li key={`${h.subject_type}-${h.subject_id}`} className="flex min-h-14 flex-col justify-center rounded-card border border-line bg-panel px-4 py-2.5">
                      <span className="truncate text-[14px] font-medium"><HitText text={h.subject.label} query={q} /></span>
                      <span className="text-[12.5px] text-ink-4">{h.subject.type_label}</span>
                    </li>
                  );
                }
                return (
                  <li key={`${h.subject_type}-${h.subject_id}`}>
                    <Link
                      href={href}
                      onClick={() => pushRecent({ href, label: h.subject.label, kind: "record" })}
                      className="group flex min-h-14 items-center gap-3 rounded-card border border-line bg-panel px-4 py-2.5 text-ink transition-[border-color,box-shadow] hover:border-ink-6 hover:text-ink hover:shadow-raise"
                    >
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-[9px] border border-line bg-subtle text-ink-3">
                        <ShellIcon name={SUBJECT_ICON[h.subject_type] ?? "doc"} size={15} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[14px] font-medium">
                          <HitText text={h.subject.label} query={q} />
                        </span>
                        <span className="block truncate text-[12.5px] text-ink-4">
                          {h.subject.type_label}
                          {h.matched_on === "reference" && (
                            <>
                              {" · "}
                              {h.matched_on_label} <span className="mono text-ink-3">{h.matched_text}</span>
                            </>
                          )}
                        </span>
                      </span>
                      <ShellIcon name="chevronRight" size={15} className="shrink-0 text-ink-5 transition-transform group-hover:translate-x-0.5" />
                    </Link>
                  </li>
                );
              })}
            </ul>
            {list.hasMore && (
              <button type="button" onClick={() => list.loadMore()} disabled={list.isLoadingMore} className="press mx-auto h-9 rounded-control border border-control bg-panel px-4 text-[13px] font-medium text-ink-2 hover:bg-subtle touch:h-11">
                {list.isLoadingMore ? t("search.loadingMore") : t("search.loadMore")}
              </button>
            )}
          </>
        )}
      </PageBody>
    </>
  );
}

function Chip({ active, onClick, label, count, more }: { active: boolean; onClick: () => void; label: string; count: number; more: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-medium transition-colors touch:h-11",
        active ? "border-ink bg-ink text-on-ink" : "border-control bg-panel text-ink-2 hover:border-ink-6 hover:text-ink",
      )}
    >
      {label}
      <span className={cn("tabular-nums", active ? "opacity-70" : "text-ink-4")}>
        {count}
        {more ? "+" : ""}
      </span>
    </button>
  );
}

function Empty({ icon, title, body }: { icon: ShellIconName; title: string; body: string }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
      <span className="flex size-11 items-center justify-center rounded-full border border-line text-ink-5">
        <ShellIcon name={icon} size={19} />
      </span>
      <p className="m-0 text-[15px] font-medium text-ink">{title}</p>
      <p className="m-0 max-w-[380px] text-[13px] leading-[19px] text-ink-4">{body}</p>
    </div>
  );
}
