// INB-03 Link thread: to exactly one shipment or sales order, or mark it as not needing a link.
"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n";
import { formatConfidence } from "@/lib/format";
import { useErrorText } from "@/lib/i18n/errors";
import { useAiFeature } from "@/lib/api/me";
import type { ApiError } from "@/lib/api/core";
import { Button, Dialog, TextInput, useToast } from "@/components/ui";
import { AiMark } from "@/components/ai";
import { IconSearch, IconShip, IconClipboard } from "@/components/ui/icons";
import { confidentCandidate, linkBodyError, type ThreadLinkBody } from "@/lib/api/inbox";
import { useLinkTargets, useLinkThread, useThread, useThreadAnalysis } from "@/lib/api/inbox/hooks";
import { useDebounced } from "@/components/patterns";

interface Choice {
  kind: "shipment" | "order";
  id: string;
  label: string;
  line: string;
  score?: number;
  reasons?: string[];
}

export function LinkDialog({ threadId, onClose }: { threadId: string; onClose: () => void }) {
  const t = useT("inbox");
  const toast = useToast();
  const errorText = useErrorText();
  const ai = useAiFeature("smart_inbox");
  const thread = useThread(threadId);
  const analysis = useThreadAnalysis(threadId, { enabled: ai.enabled });
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 200);
  const targets = useLinkTargets(dq);
  const link = useLinkThread();
  const best = analysis.data ? confidentCandidate(analysis.data) : null;
  const [picked, setPicked] = useState<string | null>(null);
  const chosen = picked ?? (!q && best ? best.target_id : null);

  const suggested: Choice[] = q ? [] : (analysis.data?.latest?.link_candidates ?? [])
    .slice()
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((c) => ({ kind: c.target_type === "shipment" ? "shipment" : "order", id: c.target_id, label: c.label, line: c.reasons.join(" · "), score: c.score, reasons: c.reasons }));
  const others: Choice[] = q !== dq ? [] : (targets.data ?? []).filter((x) => !suggested.some((s) => s.id === x.id)).map((x) => ({ kind: x.kind, id: x.id, label: x.label, line: x.line }));
  const all = [...suggested, ...others];
  const selected = all.find((c) => c.id === chosen) ?? null;

  const run = (body: ThreadLinkBody, label: string) => {
    const err = linkBodyError(body);
    if (err || !thread.data) return;
    link.mutate(
      { id: threadId, body, version: thread.data.version },
      {
        onSuccess: () => {
          toast(body.ignore ? t("link.ignored") : t("link.done", { label }), { tone: "ok" });
          onClose();
        },
        onError: (e) => {
          if ((e as ApiError).status === 412) onClose();
          toast((e as ApiError).code === "link_target_missing" ? t("link.missing") : errorText(e), { tone: "block" });
        },
      },
    );
  };

  const option = (c: Choice, ai?: boolean) => {
    const Icon = c.kind === "shipment" ? IconShip : IconClipboard;
    const on = chosen === c.id;
    return (
      <li key={c.id}>
        <button
          type="button"
          role="radio"
          aria-checked={on}
          onClick={() => setPicked(c.id)}
          onDoubleClick={() => run(c.kind === "shipment" ? { shipment_id: c.id, order_id: null, ignore: false } : { order_id: c.id, shipment_id: null, ignore: false }, c.label)}
          className={cn("flex w-full items-center gap-3 rounded-control border px-3 py-2.5 text-start transition-colors max-md:min-h-14", on ? "border-action bg-action-tint/50" : "border-line-soft hover:border-line hover:bg-subtle")}
        >
          <span className={cn("flex size-4 shrink-0 items-center justify-center rounded-full border-[1.5px]", on ? "border-action" : "border-ink-5")}>{on && <span className="size-2 rounded-full bg-action" />}</span>
          <Icon size={14} className="shrink-0 text-ink-4" />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="mono text-[13px] text-ink">{c.label}</span>
            <span className="truncate text-[12px] text-ink-4">{c.line}</span>
          </span>
          {ai && c.score !== undefined && (
            <span className="inline-flex items-center gap-1 text-[12px] text-ink-4">
              <AiMark size={11} />
              {formatConfidence(c.score)}
            </span>
          )}
        </button>
      </li>
    );
  };

  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      title={t("link.title")}
      description={thread.data?.subject ?? undefined}
      footer={
        <>
          <Button variant="ghost" onClick={() => run({ ignore: true, shipment_id: null, order_id: null }, "")} loading={link.isPending && !!link.variables?.body.ignore}>
            {t("link.ignore")}
          </Button>
          <Button
            variant="primary"
            disabled={!selected}
            loading={link.isPending && !link.variables?.body.ignore}
            onClick={() => selected && run(selected.kind === "shipment" ? { shipment_id: selected.id, order_id: null, ignore: false } : { order_id: selected.id, shipment_id: null, ignore: false }, selected.label)}
          >
            {selected ? t("link.submitTo", { label: selected.label }) : t("link.submit")}
          </Button>
        </>
      }
    >
      <div data-screen="INB-03" className="flex flex-col gap-4 px-5 py-4">
        <TextInput label={t("link.search")} labelHidden value={q} onChange={(value) => { setPicked(null); setQ(value); }} placeholder={t("link.searchPlaceholder")} leading={<IconSearch size={14} />} autoFocus clearable />
        {suggested.length > 0 && !q && (
          <section className="flex flex-col gap-1.5">
            <h3 className="eyebrow m-0 flex items-center gap-1.5">
              <AiMark size={11} />
              {t("link.suggested")}
            </h3>
            <ul role="radiogroup" aria-label={t("link.suggested")} className="m-0 flex list-none flex-col gap-1.5 p-0">
              {suggested.map((c) => option(c, true))}
            </ul>
          </section>
        )}
        <section className="flex flex-col gap-1.5">
          <h3 className="eyebrow m-0">{q ? t("link.results") : t("link.recent")}</h3>
          {q !== dq || targets.isLoading ? (
            <span className="skeleton h-12 w-full" />
          ) : others.length === 0 ? (
            <p className="m-0 text-[13px] text-ink-3">{t("link.none")}</p>
          ) : (
            <ul role="radiogroup" aria-label={t("link.results")} className="m-0 flex max-h-[300px] list-none flex-col gap-1.5 overflow-y-auto p-0">
              {others.slice(0, 30).map((c) => option(c))}
            </ul>
          )}
        </section>
        <p className="m-0 text-[12px] text-ink-4">{t("link.partyNote")}</p>
      </div>
    </Dialog>
  );
}
