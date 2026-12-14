"use client";

// SH-03 (lookup half): "Type a number" field in the top bar. GET /lookup for exact numbers, GET /search for the rest.
import { useRouter } from "next/navigation";
import { useDeferredValue, useId, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { looksLikeRef, useLookup, useQuickSearch, type SearchHit } from "@/lib/api/search";
import { ShellIcon } from "./nav-icons";
import { useShell } from "./shell-context";
import { pushRecent } from "./shell-state";
import { keyParts, useIsApple } from "./shortcuts";
import { subjectHref } from "./subject-links";
import { useT } from "./i18n";

interface Option {
  key: string;
  label: string;
  sub: string;
  href: string;
  exact?: boolean;
  mono?: boolean;
  hit?: SearchHit;
}

export function HitText({ text, query }: { text: string; query: string }) {
  const q = query.trim();
  const i = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark className="rounded-[3px] bg-action-tint px-px text-ink">{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  );
}

export function RecordLookup() {
  const t = useT("shell");
  const router = useRouter();
  const shell = useShell();
  const [value, setValue] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const q = useDeferredValue(value.trim());
  const refLike = looksLikeRef(q);
  const lookup = useLookup(q, open && refLike);
  const search = useQuickSearch(q, { enabled: open, limit: 6 });
  const mac = useIsApple();

  const options = useMemo<Option[]>(() => {
    if (q.length < 2) return [];
    const exact = (lookup.data?.matches ?? []).map<Option>((h) => ({
      key: `x-${h.subject_type}-${h.subject_id}`,
      label: h.subject.label,
      sub: `${h.subject.type_label} · ${h.matched_on_label} ${h.matched_text}`,
      href: subjectHref(h.subject_type, h.subject_id, h.subject.label) ?? `/search?q=${encodeURIComponent(q)}`,
      exact: true,
      hit: h,
    }));
    const seen = new Set(exact.map((o) => o.key.slice(2)));
    const rest = (search.data?.items ?? [])
      .filter((h) => !seen.has(`${h.subject_type}-${h.subject_id}`))
      .map<Option>((h) => ({
        key: `s-${h.subject_type}-${h.subject_id}`,
        label: h.subject.label,
        sub: h.matched_on === "reference" ? `${h.subject.type_label} · ${h.matched_on_label} ${h.matched_text}` : h.subject.type_label,
        href: subjectHref(h.subject_type, h.subject_id, h.subject.label) ?? `/search?q=${encodeURIComponent(q)}`,
        hit: h,
      }));
    return [...exact, ...rest, { key: "all", label: t("lookup.searchAll", { q }), sub: "", href: `/search?q=${encodeURIComponent(q)}` }];
  }, [q, lookup.data, search.data, t]);

  const loading = q.length >= 2 && (search.isFetching || lookup.isFetching) && options.length <= 1;

  const go = (o: Option | undefined) => {
    if (!o) return;
    if (o.hit) pushRecent({ href: o.href, label: o.label, kind: "record" });
    setOpen(false);
    setValue("");
    input.current?.blur();
    router.push(o.href);
  };

  return (
    <div className="relative w-[220px] wide:w-[300px] max-shell:hidden">
      <ShellIcon name="hash" size={14} className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-ink-4" />
      <input
        ref={input}
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            setActive((i) => Math.min(i + 1, options.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
          } else if (e.key === "Enter") {
            e.preventDefault();
            const exact = options.filter((o) => o.exact);
            go(exact.length === 1 && active === 0 ? exact[0] : options[active]);
          } else if (e.key === "Escape") {
            if (value) setValue("");
            else input.current?.blur();
            setOpen(false);
          }
        }}
        role="combobox"
        aria-expanded={open && options.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && options[active] ? `${listId}-${active}` : undefined}
        aria-label={t("lookup.label")}
        placeholder={t("lookup.placeholder")}
        spellCheck={false}
        autoComplete="off"
        className="h-8 touch:h-11 w-full rounded-control border border-control bg-panel/80 pe-12 ps-8 pointer-coarse:pe-3 text-[13px] text-ink outline-none transition-[border-color,box-shadow,background-color] placeholder:text-ink-5 hover:border-ink-6 focus:border-action focus:bg-panel focus:shadow-[0_0_0_3px_color-mix(in_oklab,var(--color-action)_14%,transparent)]"
      />
      <button
        type="button"
        tabIndex={-1}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => shell.openPalette(value)}
        aria-label={`${t("topbar.openPalette")} – ${keyParts("mod+k", mac)[0].join(mac ? "" : "+")}`}
        className="absolute end-1.5 top-1/2 flex touch:hidden h-5 -translate-y-1/2 items-center gap-0.5 rounded-[5px] border border-line bg-subtle px-1.5 font-sans text-[10.5px] font-medium text-ink-4 hover:text-ink"
      >
        {keyParts("mod+k", mac)[0].join(mac ? "" : "+")}
      </button>
      {open && q.length >= 2 && (
        <div className="absolute inset-x-0 top-[calc(100%+6px)] z-[70] min-w-[340px] overflow-hidden rounded-card border border-line bg-panel shadow-[0_16px_40px_-12px_rgb(15_21_32/0.28)] motion-safe:animate-pop wide:min-w-[380px]">
          {loading ? (
            <div className="flex flex-col gap-1.5 p-2" aria-busy="true">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-10 animate-pulse rounded-control bg-subtle" />
              ))}
            </div>
          ) : (
            <ul id={listId} role="listbox" aria-label={t("lookup.results")} className="m-0 max-h-[calc(var(--dvh)*0.6)] list-none overflow-auto p-1">
              {options.map((o, i) => (
                <li
                  key={o.key}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => go(o)}
                  className={cn("flex cursor-pointer items-center gap-2.5 rounded-control px-2.5 py-2", i === active && "bg-hover", o.key === "all" && "mt-1 border-t border-line pt-2.5")}
                >
                  <ShellIcon name={o.key === "all" ? "search" : o.exact ? "enter" : "doc"} size={14} className={cn("shrink-0", o.exact ? "text-action" : "text-ink-4")} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] text-ink">
                      <HitText text={o.label} query={q} />
                    </span>
                    {o.sub && <span className="mono block truncate text-[11.5px] text-ink-4">{o.sub}</span>}
                  </span>
                  {o.exact && <span className="shrink-0 rounded-[5px] bg-action-tint px-1.5 py-px text-[10.5px] font-semibold text-action">{t("lookup.exact")}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
