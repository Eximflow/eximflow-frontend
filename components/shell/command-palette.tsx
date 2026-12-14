"use client";

// SH-03 Command palette (⌘K): go to a page, open a record by number (GET /search), run an action, ask Purser.
import { useRouter } from "next/navigation";
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { looksLikeRef, useQuickSearch } from "@/lib/api/search";
import { useAiEnabled } from "./ai-state";
import { visibleNav } from "./nav";
import { ShellIcon, type ShellIconName } from "./nav-icons";
import { score, usePaletteActions } from "./palette-actions";
import { HitText } from "./record-lookup";
import { ShellContextProvider, useShell } from "./shell-context";
import { pushRecent, useShellState } from "./shell-state";
import { Keys, useShortcut, useShortcutListener } from "./shortcuts";
import { useShellSession as useSession } from "./session";
import { SUBJECT_ICON, subjectHref } from "./subject-links";
import { useT } from "./i18n";

interface Row {
  key: string;
  section: "recent" | "records" | "pages" | "actions" | "ask";
  label: ReactNode;
  text: string;
  sub?: ReactNode;
  icon: ShellIconName;
  keys?: string;
  ai?: boolean;
  run: () => void;
}

const SECTION_ORDER: Row["section"][] = ["records", "pages", "ask", "recent", "actions"];
/** A question ("what could miss the vessel?") leads with Purser; anything else leads with what matches. */
const QUESTION_ORDER: Row["section"][] = ["ask", "records", "pages", "recent", "actions"];
export function isQuestion(q: string): boolean {
  return q.trim().endsWith("?") || q.trim().split(/\s+/).length >= 4 || /^(what|which|who|when|where|why|how|show|list|summari[sz]e|is|are|can|do|does)\b/i.test(q.trim());
}

export function CommandPalette() {
  const t = useT("shell");
  const router = useRouter();
  const shell = useShell();
  const session = useSession();
  const aiEnabled = useAiEnabled();
  const { recents } = useShellState();
  const actions = usePaletteActions();
  const [query, setQuery] = useState(shell.paletteQuery);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const listId = useId();
  const q = useDeferredValue(query.trim());
  const records = useQuickSearch(q, { limit: 6 });

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  const close = shell.close;
  const nav = (href: string, recent?: { label: string; labelKey?: string; kind: "page" | "record" }) => () => {
    if (recent) pushRecent({ href, ...recent });
    close();
    router.push(href);
  };

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    const pages = visibleNav({ can: session.can, aiEnabled }).flatMap((g) =>
      g.items.map((i) => ({ item: i, group: t(`nav.group.${g.id}`), label: t(`nav.${i.id}`) })),
    );
    if (!q) {
      for (const r of recents.slice(0, 5))
        out.push({ key: `r-${r.href}`, section: "recent", label: r.labelKey ? t(r.labelKey) : r.label, text: r.label, icon: r.kind === "record" ? "doc" : "clock", run: nav(r.href) });
      for (const p of pages.filter((p) => ["operations", "tasks", "shipments", "inbox", "approvals", "parties"].includes(p.item.id)))
        out.push({ key: `p-${p.item.id}`, section: "pages", label: p.label, text: p.label, sub: p.group, icon: p.item.icon, run: p.item.action === "notifications" ? () => shell.openNotifications() : nav(p.item.href, { label: p.label, labelKey: `nav.${p.item.id}`, kind: "page" }) });
      for (const a of actions.filter((a) => !a.ai || aiEnabled).slice(0, 6)) out.push({ key: `a-${a.id}`, section: "actions", label: a.label, text: a.label, icon: a.icon ?? "arrowRight", keys: a.keys, run: () => (close(), a.run()) });
      return out;
    }
    if (aiEnabled)
      out.push({
        key: "ask",
        section: "ask",
        label: t("palette.ask", { q }),
        text: q,
        icon: "sparkle",
        ai: true,
        keys: "mod+enter",
        run: nav(`/purser?q=${encodeURIComponent(q)}`),
      });
    for (const h of records.data?.items ?? []) {
      const href = subjectHref(h.subject_type, h.subject_id, h.subject.label);
      if (!href) continue;
      out.push({
        key: `rec-${h.subject_type}-${h.subject_id}`,
        section: "records",
        label: <HitText text={h.subject.label} query={q} />,
        text: h.subject.label,
        sub:
          h.matched_on === "reference" ? (
            <>
              {h.subject.type_label} · {h.matched_on_label} <span className="mono">{h.matched_text}</span>
            </>
          ) : (
            h.subject.type_label
          ),
        icon: SUBJECT_ICON[h.subject_type] ?? "doc",
        run: nav(href, { label: h.subject.label, kind: "record" }),
      });
    }
    pages
      .map((p) => ({ p, s: Math.max(score(p.label, q), score(`${p.group} ${p.label}`, q) - 1) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 6)
      .forEach(({ p }) =>
        out.push({
          key: `p-${p.item.id}`,
          section: "pages",
          label: <HitText text={p.label} query={q} />,
          text: p.label,
          sub: p.group,
          icon: p.item.icon,
          run: p.item.action === "notifications" ? () => shell.openNotifications() : nav(p.item.href, { label: p.label, labelKey: `nav.${p.item.id}`, kind: "page" }),
        }),
      );
    actions
      .filter((a) => !a.ai || aiEnabled)
      .map((a) => ({ a, s: Math.max(score(a.label, q), a.keywords ? score(a.keywords, q) - 1 : 0) }))
      .filter((x) => x.s > 0)
      .sort((x, y) => y.s - x.s)
      .slice(0, 6)
      .forEach(({ a }) => out.push({ key: `a-${a.id}`, section: "actions", label: <HitText text={a.label} query={q} />, text: a.label, icon: a.icon ?? "arrowRight", keys: a.keys, run: () => (close(), a.run()) }));
    out.push({ key: "search-all", section: "actions", label: t("palette.searchAll", { q }), text: q, icon: "search", run: nav(`/search?q=${encodeURIComponent(q)}`) });
    // A typed number opens that record; a question goes to Purser first; otherwise matches lead.
    const order = !looksLikeRef(q) && isQuestion(q) ? QUESTION_ORDER : SECTION_ORDER;
    return out.sort((a, b) => order.indexOf(a.section) - order.indexOf(b.section));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, records.data, recents, actions, aiEnabled, session, t]);

  const safeActive = Math.min(active, Math.max(rows.length - 1, 0));
  useEffect(() => {
    list.current?.querySelector(`[data-i="${safeActive}"]`)?.scrollIntoView({ block: "nearest" });
  }, [safeActive]);

  const searching = q.length >= 2 && records.isFetching && !records.data;

  const headers = rows.map((r, i) => (i === 0 || rows[i - 1].section !== r.section ? r.section : null));
  return (
    <div className="fixed inset-0 z-[100] flex items-start justify-center px-3 pt-[min(calc(var(--dvh)*0.12),120px)] max-md:p-0" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div aria-hidden="true" className="fixed inset-0 bg-scrim backdrop-blur-[2px] motion-safe:animate-fade" onMouseDown={close} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("palette.title")}
        className="relative flex max-h-[min(640px,calc(var(--dvh)*0.76))] w-full max-w-[640px] flex-col overflow-hidden rounded-panel border border-line bg-panel shadow-[0_24px_64px_-16px_rgb(15_21_32/0.38)] md:motion-safe:animate-pop max-md:h-dvh max-md:max-h-none max-md:max-w-none max-md:rounded-none max-md:border-0"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            close();
          } else if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((i) => Math.min(i + 1, rows.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
          } else if (e.key === "Enter") {
            e.preventDefault();
            if ((e.metaKey || e.ctrlKey) && aiEnabled && query.trim()) nav(`/purser?q=${encodeURIComponent(query.trim())}`)();
            else rows[safeActive]?.run();
          }
        }}
      >
        <div className="flex items-center gap-2.5 border-b border-line px-4 max-md:pt-[env(safe-area-inset-top)]">
          <ShellIcon name="search" size={17} className="shrink-0 text-ink-4" />
          <input
            ref={input}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={rows[safeActive] ? `${listId}-${safeActive}` : undefined}
            aria-autocomplete="list"
            aria-label={t("palette.inputLabel")}
            placeholder={aiEnabled ? t("palette.placeholderAi") : t("palette.placeholder")}
            spellCheck={false}
            autoComplete="off"
            className="h-14 min-w-0 flex-1 border-0 bg-transparent text-[15.5px] text-ink outline-none placeholder:text-ink-5"
          />
          {searching && <span aria-hidden="true" className="size-3.5 shrink-0 animate-spin rounded-full border-2 border-line border-t-action" />}
          <button type="button" onClick={close} className="shrink-0 rounded-[6px] border border-line px-1.5 py-0.5 text-[11px] font-medium text-ink-4 hover:text-ink max-md:hidden">
            {t("palette.esc")}
          </button>
          <button type="button" onClick={close} aria-label={t("common.close")} className="-me-2 flex size-11 shrink-0 items-center justify-center text-ink-3 md:hidden">
            <ShellIcon name="close" size={18} />
          </button>
        </div>
        <ul ref={list} id={listId} role="listbox" aria-label={t("palette.results")} className="shell-scroll m-0 min-h-0 flex-1 list-none overflow-y-auto p-1.5">
          {rows.map((r, i) => {
            const header = headers[i];
            return (
              <li key={r.key} role="presentation">
                {header && header !== "ask" && <div className="px-2.5 pb-1 pt-2.5 text-[11.5px] font-medium text-ink-4">{t(`palette.section.${header}`)}</div>}
                <div
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === safeActive}
                  data-i={i}
                  onMouseMove={() => i !== safeActive && setActive(i)}
                  onClick={() => r.run()}
                  className={cn(
                    "flex min-h-10 cursor-pointer items-center gap-3 rounded-control px-2.5 py-1.5 max-md:min-h-12",
                    i === safeActive ? "bg-hover" : "",
                    r.ai && "my-0.5",
                  )}
                >
                  {r.ai ? (
                    <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-[7px] bg-gradient-to-br from-ai-cyan via-ai-blue to-ai-coral text-white">
                      <ShellIcon name="sparkle" size={13} />
                    </span>
                  ) : (
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-[7px] border border-line bg-subtle text-ink-3">
                      <ShellIcon name={r.icon} size={14} />
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className={cn("block truncate text-[13.5px] text-ink", r.ai && "font-medium")}>{r.label}</span>
                    {r.sub && <span className="block truncate text-[11.5px] text-ink-4">{r.sub}</span>}
                  </span>
                  {r.keys && <Keys keys={r.keys} className="shrink-0 max-md:hidden" />}
                  {i === safeActive && !r.keys && <ShellIcon name="enter" size={14} className="shrink-0 text-ink-4 max-md:hidden" />}
                </div>
              </li>
            );
          })}
          {rows.length === 0 && <li className="px-3 py-10 text-center text-[13px] text-ink-4">{t("palette.empty")}</li>}
        </ul>
        <div className="flex items-center gap-4 border-t border-line bg-subtle px-4 py-2 text-[11.5px] text-ink-4 max-md:hidden">
          <span className="inline-flex items-center gap-1.5">
            <Keys keys="up" />
            <Keys keys="down" /> {t("palette.hintMove")}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Keys keys="enter" /> {t("palette.hintOpen")}
          </span>
          {aiEnabled && (
            <span className="ms-auto inline-flex items-center gap-1.5">
              <Keys keys="mod+enter" /> {t("palette.hintAsk")}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function PaletteOnly({ children }: { children: ReactNode }) {
  const t = useT("shell");
  const shell = useShell();
  useShortcutListener();
  useShortcut({ id: "palette", keys: "mod+k", group: "general", label: t("shortcuts.palette"), allowInInput: true, run: () => (shell.surface === "palette" ? shell.close() : shell.openPalette()) });
  return (
    <>
      {children}
      {shell.surface === "palette" && <CommandPalette />}
    </>
  );
}

/**
 * @deprecated Wrap screens in `AppShell` (components/shell/app-shell) instead. Kept so frames built before the
 * F0 shell landed (e.g. the dev catalogue) still get ⌘K.
 */
export function CommandPaletteProvider({ children }: { children: ReactNode }) {
  return (
    <ShellContextProvider>
      <PaletteOnly>{children}</PaletteOnly>
    </ShellContextProvider>
  );
}

/** @deprecated Use `useShell().openPalette`. */
export function useCommandPalette(): { open: () => void } {
  const shell = useShell();
  return { open: () => shell.openPalette() };
}
