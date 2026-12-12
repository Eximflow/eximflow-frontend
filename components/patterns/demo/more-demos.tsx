"use client";

// Reference implementations for create flows (W-03), sub-resource panels (W-06/07/08, tasks), PackForm and
// system states (W-11/12, §5.10). Dev catalogue only.
import { useQuery } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { mockError, mockResponse } from "@/lib/api/core";
import type { Subject } from "@/lib/api/core/keys";
import { cn } from "@/lib/cn";
import { useToast } from "@/components/ui/toast";
import { CreateDrawer, CreatePage, useCreateFlow } from "../form/create";
import { RecordForm, type FieldSpec } from "../form/form";
import { PackForm } from "../form/pack-form";
import { GridEditor } from "../grid/grid-editor";
import { usePatternsT } from "../i18n";
import { HistoryDrawer } from "../panels/history";
import { FilesPanel } from "../panels/files";
import { CommentsPanel } from "../panels/comments";
import { TasksPanel } from "../panels/tasks";
import { useOptimisticMutation } from "../states/optimistic";
import { ErrorPanel, FormSkeleton, GridSkeleton, ListEmpty, ListPageSkeleton, MaintenancePage, NoAccess, RateLimitPage, RecordPageSkeleton } from "../states/states";
import { blankLine, lineTotals, useLineColumns, type Line } from "./grid-demo";
import { BUYERS } from "./orders";

let created = 0;

function Section({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("flex flex-col gap-3", className)}>
      <h2 className="m-0 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-ink-4">{title}</h2>
      {children}
    </section>
  );
}

// ---------- create ----------

export function CreateDemo() {
  const t = usePatternsT();
  const toast = useToast();
  const router = useRouter();
  const params = useSearchParams();
  const [drawer, setDrawer] = useState(false);
  const fromOrder = params.get("from"); // prefill from context: ?from=SO-26-0142
  const columns = useLineColumns();
  const [lines, setLines] = useState<Line[]>(() => (fromOrder ? [{ ...blankLine(), id: "ln_prefill_1", product: "PVA-1788", description: "Polyvinyl alcohol 17-88, granules", hs_code: "390530", quantity: "18.400", unit: "MT", unit_price: "1450.00" }] : [{ ...blankLine(), id: "ln_new_1" }]));

  const contactFields: FieldSpec[] = [
    { name: "full_name", label: t("createDemo.name"), type: "text", required: true, autoComplete: "name" },
    { name: "title", label: t("createDemo.jobTitle"), type: "text" },
    { name: "email", label: t("createDemo.email"), type: "email", autoComplete: "email" },
    { name: "phone", label: t("createDemo.phone"), type: "phone", help: t("createDemo.phoneHelp"), autoComplete: "tel" },
    { name: "is_primary", label: t("createDemo.primary"), type: "checkbox", span: 2 },
  ];
  const quoteFields: FieldSpec[] = [
    { name: "buyer", label: t("createDemo.buyer"), type: "select", required: true, options: BUYERS.map((b) => ({ value: b.id, label: `${b.name} · ${b.country}` })) },
    { name: "valid_until", label: t("createDemo.validUntil"), type: "date", required: true },
    { name: "incoterm", label: t("createDemo.incoterm"), type: "select", options: ["EXW", "FCA", "FOB", "CFR", "CIF", "DAP"].map((v) => ({ value: v, label: v })), required: true },
    { name: "currency", label: t("createDemo.currency"), type: "select", options: ["USD", "EUR", "AED", "BRL"].map((v) => ({ value: v, label: v })), required: true },
    { name: "notes", label: t("createDemo.notes"), type: "textarea", span: 2 },
  ];
  const flow = useCreateFlow({
    fields: quoteFields,
    initial: fromOrder ? { buyer: "pty_rhein", incoterm: "CIF", currency: "USD" } : { currency: "USD" },
    draftKey: "patterns-demo:quotation:new",
    create: async (_v, key) => {
      await mockResponse(null, 500);
      if (!lines.some((l) => l.description)) throw mockError(422, "Add at least one line", undefined, "Validation failed");
      created += 1;
      return { id: `qt_demo_${created}`, ref: `QT-26-${String(120 + created).padStart(4, "0")}`, href: "/ui/patterns/record" + `?key=${key.slice(0, 8)}` };
    },
  });

  return (
    <div className="flex flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line-soft px-4 py-3 md:px-6">
        <span className="text-[13px] text-ink-3">{t("createDemo.intro")}</span>
        <button type="button" onClick={() => setDrawer(true)} className="ml-auto h-9 rounded-control border border-control bg-panel px-3 text-[13px] text-ink-2 hover:bg-subtle touch:h-11">
          {t("createDemo.newContact")}
        </button>
        {!fromOrder && (
          <button type="button" onClick={() => router.push("/ui/patterns/create?from=SO-26-0142")} className="h-9 rounded-control px-3 text-[13px] text-action hover:bg-action-tint touch:h-11">
            {t("createDemo.prefill")}
          </button>
        )}
      </div>
      <CreatePage title={t("createDemo.newQuotation")} noun={t("createDemo.quotation")} back={{ label: t("createDemo.quotations"), href: "/ui/patterns/list" }} flow={flow} onCreated={(r) => toast(t("createDemo.wouldOpen", { ref: r.ref ?? "" }), { tone: "info" })}>
        {fromOrder && <p className="m-0 rounded-control bg-action-tint px-3 py-2 text-[13px] text-ink-2">{t("createDemo.prefilled", { ref: fromOrder })}</p>}
        <RecordForm fields={quoteFields} form={flow.form} summary={flow.summary} disabled={flow.busy} />
        <Section title={t("createDemo.lines")}>
          <GridEditor label={t("createDemo.lines")} columns={columns} rows={lines} onChange={setLines} newRow={blankLine} totals={(r) => lineTotals(t, r)} />
        </Section>
      </CreatePage>
      <CreateDrawer
        open={drawer}
        onClose={() => setDrawer(false)}
        noun={t("createDemo.contact")}
        intro={<p className="m-0 text-[13px] text-ink-3">{t("createDemo.forParty", { party: "Demo Chemie GmbH" })}</p>}
        fields={contactFields}
        initial={{ party_id: "pty_rhein" }}
        keepOnAnother={["party_id"]}
        create={async (v) => {
          await mockResponse(null, 400);
          if (String(v.email ?? "").endsWith("@taken.example")) throw mockError(422, "Validation failed", undefined, "Validation failed");
          created += 1;
          return { id: `ct_${created}`, ref: String(v.full_name) };
        }}
      />
    </div>
  );
}

// ---------- panels ----------

export function PanelsDemo() {
  const t = usePatternsT();
  const [history, setHistory] = useState(false);
  const subject: Subject = { type: "shipment", id: "shp_demo_0418" };
  return (
    <div className="grid gap-6 px-4 py-5 md:px-6 xl:grid-cols-2">
      <Section title={t("panelsDemo.files")}>
        <FilesPanel subject={subject} />
      </Section>
      <Section title={t("panelsDemo.tasks")}>
        <TasksPanel subject={subject} />
      </Section>
      <Section title={t("panelsDemo.comments")}>
        <div className="rounded-card border border-hairline bg-panel p-4">
          <CommentsPanel subject={subject} />
        </div>
      </Section>
      <Section title={t("panelsDemo.history")}>
        <div className="flex flex-col items-start gap-2 rounded-card border border-hairline bg-panel p-4">
          <p className="m-0 text-[13px] text-ink-3">{t("panelsDemo.historyIntro")}</p>
          <button type="button" onClick={() => setHistory(true)} className="h-9 rounded-control border border-control bg-panel px-3 text-[13px] text-ink-2 hover:bg-subtle touch:h-11">
            {t("panelsDemo.openHistory")}
          </button>
        </div>
      </Section>
      <HistoryDrawer open={history} onClose={() => setHistory(false)} subject={subject} title={t("panelsDemo.historyTitle")} />
    </div>
  );
}

// ---------- PackForm ----------

const COUNTRIES = [
  { code: "IN", label: "India" },
  { code: "US", label: "United States" },
  { code: "DE", label: "Germany (EU)" },
  { code: "AE", label: "United Arab Emirates" },
  { code: "KE", label: "Kenya" },
  { code: "VN", label: "Vietnam" },
];

export function FormsDemo() {
  const t = usePatternsT();
  const toast = useToast();
  const [country, setCountry] = useState("IN");
  const [section, setSection] = useState<"registrations" | "tax_ids">("registrations");
  return (
    <div className="flex flex-col gap-5 px-4 py-5 md:px-6">
      <div className="flex flex-col gap-1">
        <h1 className="m-0 text-[20px] font-semibold">{t("formsDemo.title")}</h1>
        <p className="m-0 max-w-2xl text-[13.5px] text-ink-3">{t("formsDemo.intro")}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-[13px] text-ink-3">
          {t("formsDemo.country")}
          <select value={country} onChange={(e) => setCountry(e.target.value)} className="h-9 rounded-control border border-control bg-panel px-2 text-[13px] text-ink touch:h-11">
            {COUNTRIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <div role="radiogroup" aria-label={t("formsDemo.section")} className="flex rounded-control bg-canvas p-[3px]">
          {(["registrations", "tax_ids"] as const).map((s) => (
            <button key={s} type="button" role="radio" aria-checked={section === s} onClick={() => setSection(s)} className={cn("h-8 rounded-md px-3 text-[13px] max-md:h-10", section === s ? "bg-panel font-medium shadow-tab" : "text-ink-3")}>
              {t(`formsDemo.${s}`)}
            </button>
          ))}
        </div>
      </div>
      <div className="max-w-3xl rounded-card border border-hairline bg-panel p-5">
        <PackForm country={country} section={section} required={country === "IN" ? ["IEC"] : []} onSave={async () => void toast(t("formsDemo.saved"))} />
      </div>
    </div>
  );
}

// ---------- system states ----------

function OptimisticDemo() {
  const t = usePatternsT();
  const [fail, setFail] = useState(false);
  const q = useQuery({ queryKey: ["patterns-demo", "star"], queryFn: () => mockResponse({ starred: false }, 0), staleTime: Infinity });
  const m = useOptimisticMutation<boolean, { starred: boolean }, { starred: boolean }>({
    queryKey: ["patterns-demo", "star"],
    mutationFn: async (v) => {
      await mockResponse(null, 700);
      if (fail) throw mockError(503, "The service didn't answer.");
      return { starred: v };
    },
    apply: (old, v) => ({ ...old, starred: v }),
    invalidate: [],
  });
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-card border border-hairline bg-panel p-4 text-[13px]">
      <button type="button" aria-pressed={q.data?.starred} onClick={() => m.mutate(!q.data?.starred)} className={cn("h-9 rounded-control border px-3 touch:h-11", q.data?.starred ? "border-action bg-action-tint text-action" : "border-control bg-panel text-ink-2")}>
        {q.data?.starred ? t("statesDemo.following") : t("statesDemo.follow")}
      </button>
      <label className="flex items-center gap-2 text-ink-3">
        <input type="checkbox" checked={fail} onChange={(e) => setFail(e.target.checked)} className="accent-action" />
        {t("statesDemo.makeFail")}
      </label>
      <span className="text-ink-4">{t("statesDemo.optimisticHint")}</span>
    </div>
  );
}

export function StatesDemo() {
  const t = usePatternsT();
  const [page, setPage] = useState<null | "rate" | "maintenance">(null);
  const [until] = useState(() => new Date(Date.now() + 25 * 60_000).toISOString());
  if (page)
    return (
      <div className="flex flex-col">
        <button type="button" onClick={() => setPage(null)} className="m-4 h-9 self-start rounded-control border border-control bg-panel px-3 text-[13px] touch:h-11">
          ← {t("statesDemo.back")}
        </button>
        {page === "rate" ? <RateLimitPage retryAfter={12} onRetry={() => setPage(null)} /> : <MaintenancePage until={until} />}
      </div>
    );
  return (
    <div className="grid gap-6 px-4 py-5 md:px-6 xl:grid-cols-2">
      <Section title={t("statesDemo.optimistic")} className="xl:col-span-2">
        <OptimisticDemo />
      </Section>
      <Section title={t("statesDemo.empty")}>
        <div className="rounded-card border border-hairline bg-panel">
          <ListEmpty title={t("demo.emptyTitle")} body={t("demo.emptyBody")} primary={{ label: t("demo.new"), onClick: () => undefined }} importAction={{ label: t("list.importExcel"), onClick: () => undefined }} />
        </div>
      </Section>
      <Section title={t("statesDemo.filteredEmpty")}>
        <div className="rounded-card border border-hairline bg-panel">
          <ListEmpty title="" filtered onClearFilters={() => undefined} />
        </div>
      </Section>
      <Section title={t("statesDemo.error")}>
        <div className="rounded-card border border-hairline bg-panel">
          <ErrorPanel error={mockError(503, undefined, undefined, "Service unavailable")} onRetry={() => undefined} />
        </div>
      </Section>
      <Section title={t("statesDemo.noAccess")}>
        <div className="rounded-card border border-hairline bg-panel">
          <NoAccess permission="finance:read" />
        </div>
      </Section>
      <Section title={t("statesDemo.rateLimited")}>
        <div className="rounded-card border border-hairline bg-panel">
          <ErrorPanel error={mockError(429, undefined, { retry_after: 20 }, "Too many requests")} onRetry={() => undefined} />
        </div>
      </Section>
      <Section title={t("statesDemo.pages")}>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setPage("rate")} className="h-9 rounded-control border border-control bg-panel px-3 text-[13px] touch:h-11">
            {t("statesDemo.rateLimitPage")}
          </button>
          <button type="button" onClick={() => setPage("maintenance")} className="h-9 rounded-control border border-control bg-panel px-3 text-[13px] touch:h-11">
            {t("statesDemo.maintenancePage")}
          </button>
        </div>
      </Section>
      <Section title={t("statesDemo.listSkeleton")} className="xl:col-span-2">
        <ListPageSkeleton rows={4} />
      </Section>
      <Section title={t("statesDemo.recordSkeleton")}>
        <RecordPageSkeleton />
      </Section>
      <Section title={t("statesDemo.gridSkeleton")}>
        <GridSkeleton rows={4} columns={5} />
        <FormSkeleton fields={3} />
      </Section>
    </div>
  );
}
