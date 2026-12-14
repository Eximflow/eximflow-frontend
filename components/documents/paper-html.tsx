"use client";

import { useLayoutEffect, useRef } from "react";
import { cn } from "@/lib/cn";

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
  return `<style>:host{all:initial;display:block}.paper-body{position:relative;min-height:100%;background:var(--color-paper);color:black}${styles}@media print{tr,.signature,.totals{break-inside:avoid}}</style><div class="paper-body"${dir ? ` dir="${dir}"` : ""}${lang ? ` lang="${lang}"` : ""}>${doc.body.innerHTML}</div>`;
}

/** Document HTML on white paper in a shadow root: its styles can't leak into the app, and nothing in it runs. */
export function PaperHtml({ html, title, className, style }: { html: string; title: string; className?: string; style?: React.CSSProperties }) {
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
