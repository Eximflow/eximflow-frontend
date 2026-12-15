"use client";

// PRD-03d Dangerous goods
import { useMemo, useState } from "react";
import { FormDraftButton } from "@/components/ai";
import type { DraftField } from "@/lib/api/ai-drafts";
import { useDraftOutcome } from "@/lib/api/ai-drafts/form-drafts";
import { useUiT } from "@/components/ui/i18n";
import { Button, Checkbox, ConfirmDialog, IconAlert, IconShield, MultiSelect, NumberInput, Pill, Segmented, Select, Skeleton, TextInput, useToast } from "@/components/ui";
import { useOp } from "@/lib/api/core/hooks";
import { useT } from "@/lib/i18n";
import { checkDangerousGoods, dgWrite, usesPackingGroup, type DGInfoRead, type ImdgClassRead, type ProductDetail } from "@/lib/api/products";
import { useDangerousGoods, useSaveDangerousGoods, useUpdateProduct } from "@/lib/api/products/hooks";
import { useApiFieldErrors, issuesByField, Section, useApiErrorText, useIssueText } from "../shared";
import { applyDgDraft, dgDraftCurrent, dgOutcomeNormaliser, stillSuggestedDg } from "../draft-adapters";

interface Form {
  un_number: string;
  proper_shipping_name: string;
  imdg_class: string;
  subsidiary_risks: string[];
  packing_group: "" | "I" | "II" | "III";
  flash_point_c: string;
  ems: string;
  marine_pollutant: boolean;
}

const formOf = (d: DGInfoRead | null | undefined): Form => ({
  un_number: d?.un_number ?? "",
  proper_shipping_name: d?.proper_shipping_name ?? "",
  imdg_class: d?.imdg_class ?? "",
  subsidiary_risks: d?.subsidiary_risks ?? [],
  packing_group: (d?.packing_group as Form["packing_group"]) ?? "",
  flash_point_c: d?.flash_point_c ?? "",
  ems: d?.ems ?? "",
  marine_pollutant: d?.marine_pollutant ?? false,
});

export function DangerousGoodsTab({ product: p, readOnly }: { product: ProductDetail; readOnly: boolean }) {
  const t = useT("products");
  const dg = useDangerousGoods(p.id);
  const [editing, setEditing] = useState(false);
  const [clearing, setClearing] = useState(false);
  const toast = useToast();
  const errorText = useApiErrorText("products");
  const update = useUpdateProduct(p.id);

  if (dg.isLoading) return <Skeleton className="h-64" rounded="card" />;
  const d = dg.data ?? null;

  if (!d && !editing) {
    return (
      <Section>
        <div className="flex flex-col items-start gap-2 px-5 py-8">
          {p.is_dg ? <IconAlert size={20} className="text-warn-ink" /> : <IconShield size={20} className="text-ink-4" />}
          <p className="m-0 text-[14px] font-medium text-ink">{p.is_dg ? t("list.dgGroup") : t("dg.notDg")}</p>
          <p className="m-0 max-w-prose text-[13px] text-ink-4">{p.is_dg ? t("dgTab.flaggedNoDetails") : t("dgTab.emptyBody")}</p>
          {!readOnly && (
            <Button size="sm" variant="primary" onClick={() => setEditing(true)}>
              {t("dgTab.add")}
            </Button>
          )}
        </div>
      </Section>
    );
  }

  if (editing || !d) return <DgForm product={p} initial={d} onDone={() => setEditing(false)} />;

  return (
    <>
      <Section
        id="prd-dg"
        title={
          <span className="inline-flex items-center gap-2">
            <IconAlert size={15} className="text-warn-ink" />
            {[t("dg.summary", { un: d.un_number, cls: d.subsidiary_risks.length ? `${d.imdg_class} (${d.subsidiary_risks.join(", ")})` : d.imdg_class }), d.packing_group ? t("dg.packingGroup", { pg: d.packing_group }) : null, d.marine_pollutant ? t("dg.marinePollutant") : null].filter(Boolean).join(" · ")}
          </span>
        }
        description={d.proper_shipping_name}
        actions={
          !readOnly ? (
            <>
              <Button size="sm" variant="ghost" onClick={() => setClearing(true)}>
                {t("dgTab.notDgAction")}
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
                {t("dgTab.edit")}
              </Button>
            </>
          ) : undefined
        }
      >
        <dl className="m-0 grid grid-cols-2 gap-x-6 gap-y-4 px-4 py-4 sm:grid-cols-4 md:px-5">
          <DgFact label={t("dgTab.un")} value={`UN${d.un_number}`} mono />
          <DgFact label={t("dgTab.class")} value={d.imdg_class} mono />
          <DgFact label={t("dgTab.subsidiary")} value={d.subsidiary_risks.length ? d.subsidiary_risks.join(", ") : "—"} mono />
          <DgFact label={t("dgTab.packingGroup")} value={d.packing_group ?? "—"} mono />
          <DgFact label={t("dgTab.flashPoint")} value={d.flash_point_c ? `${d.flash_point_c} °C` : "—"} mono />
          <DgFact label={t("dgTab.ems")} value={d.ems ?? "—"} mono />
          <DgFact label={t("dg.marinePollutant")} value={d.marine_pollutant ? <Pill tone="warn">{t("dgTab.yes")}</Pill> : t("dgTab.no")} />
        </dl>
      </Section>
      <ConfirmDialog
        open={clearing}
        onClose={() => setClearing(false)}
        title={t("dgTab.clearTitle")}
        confirmLabel={t("dgTab.clearConfirm")}
        tone="danger"
        busy={update.isPending}
        onConfirm={async () => {
          try {
            await update.mutateAsync({ body: { is_dg: false }, version: p.version });
            toast(t("dgTab.cleared"), { tone: "ok" });
            setClearing(false);
            void dg.refetch();
          } catch (err) {
            toast(errorText(err), { tone: "block" });
          }
        }}
      >
        <p className="m-0 text-[13.5px] text-ink-2">{t("dgTab.clearBody")}</p>
      </ConfirmDialog>
    </>
  );
}

function DgFact({ label, value, mono }: { label: string; value: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-[12px] text-ink-4">{label}</dt>
      <dd className={`m-0 text-[14px] text-ink ${mono ? "mono tabular" : ""}`}>{value}</dd>
    </div>
  );
}

function DgForm({ product: p, initial, onDone }: { product: ProductDetail; initial: DGInfoRead | null; onDone: () => void }) {
  const t = useT("products");
  const issueText = useIssueText("products");
  const errorText = useApiErrorText("products");
  const fieldErrorsOf = useApiFieldErrors("products");
  const toast = useToast();
  const ui = useUiT();
  const outcome = useDraftOutcome(dgOutcomeNormaliser);
  const [drafted, setDrafted] = useState<DraftField[]>([]);
  const save = useSaveDangerousGoods(p.id);
  const classes = useOp("list_imdg_classes" as never) as { data?: ImdgClassRead[] | { items: ImdgClassRead[] } };
  const classList = useMemo(() => {
    const raw = classes.data;
    return Array.isArray(raw) ? raw : (raw?.items ?? []);
  }, [classes.data]);
  const [f, setF] = useState<Form>(() => formOf(initial));
  const [submitted, setSubmitted] = useState(false);
  const [server, setServer] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const check = useMemo(() => checkDangerousGoods({ ...f, packing_group: f.packing_group || null, flash_point_c: f.flash_point_c || null, ems: f.ems || null }), [f]);
  const errs = { ...issuesByField(check.errors, issueText), ...server };
  const warns = issuesByField(check.warnings, issueText);
  const show = (k: keyof Form) => (submitted || (f[k] !== "" && !(Array.isArray(f[k]) && !(f[k] as string[]).length)) ? errs[k] : undefined);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const classOptions = classList.map((c) => ({ value: c.code, label: `${c.code} · ${c.name}`, description: c.description }));
  const pgUsed = f.imdg_class ? usesPackingGroup(f.imdg_class) : true;

  const submit = async () => {
    setSubmitted(true);
    setFormError(null);
    if (check.errors.length) return;
    try {
      const body = dgWrite({ un_number: f.un_number, proper_shipping_name: f.proper_shipping_name.trim(), imdg_class: f.imdg_class, subsidiary_risks: f.subsidiary_risks, packing_group: f.packing_group || null, flash_point_c: f.flash_point_c || null, ems: f.ems.trim() || null, marine_pollutant: f.marine_pollutant });
      await save.mutateAsync(body);
      outcome.saved(body);
      toast(t("dgTab.saved"), { tone: "ok" });
      onDone();
    } catch (err) {
      const fields = fieldErrorsOf(err);
      setServer(fields);
      if (!Object.keys(fields).length) setFormError(errorText(err));
    }
  };

  return (
    <Section
      id="prd-dg-form"
      title={initial ? t("dgTab.editTitle") : t("dgTab.addTitle")}
      description={t("dgTab.formHint")}
      actions={
        <FormDraftButton
          kind="product_dg"
          subject={{ type: "product", id: p.id }}
          outcome={outcome}
          size="sm"
          className="max-md:min-h-11 max-md:w-full"
          current={() => dgDraftCurrent(f)}
          apply={(picked) => {
            const r = applyDgDraft(picked, f);
            setF((x) => ({ ...x, ...r.patch }));
            setDrafted((prev) => [...prev.filter((x) => !r.applied.some((a) => a.path === x.path)), ...r.applied]);
            return r.applied;
          }}
        />
      }
    >
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        className="grid gap-4 px-4 py-4 sm:grid-cols-2 wide:grid-cols-4 md:px-5"
      >
        {stillSuggestedDg(drafted, f).length > 0 && (
          <p data-testid="dg-draft-suggested" className="col-span-full m-0 text-[12.5px] text-ink-3">
            {ui("ai.suggestedValue", { value: [...new Set(stillSuggestedDg(drafted, f).map((d) => d.label))].join(", ") })}
          </p>
        )}
        {formError && (
          <p role="alert" className="col-span-full m-0 rounded-control border border-block-line bg-block-tint px-3 py-2 text-[13px] text-block-ink">
            {formError}
          </p>
        )}
        <TextInput label={t("dgTab.un")} required mono value={f.un_number} onChange={(v) => set("un_number", v.replace(/\D/g, "").slice(0, 4))} error={show("un_number")} placeholder="1219" inputMode="numeric" leading={<span className="mono text-[12px] text-ink-4">{t("dgTab.unPrefix")}</span>} />
        <TextInput label={t("dgTab.psn")} required value={f.proper_shipping_name} onChange={(v) => set("proper_shipping_name", v.toUpperCase())} error={show("proper_shipping_name")} className="sm:col-span-1 wide:col-span-3" />
        <Select label={t("dgTab.class")} required value={f.imdg_class} onChange={(v) => set("imdg_class", v)} options={classOptions} error={show("imdg_class")} placeholder={t("dgTab.pickClass")} />
        <MultiSelect label={t("dgTab.subsidiary")} value={f.subsidiary_risks} onChange={(v) => set("subsidiary_risks", v)} options={classOptions.filter((o) => o.value !== f.imdg_class)} optional error={warns["subsidiary_risks.0"]} />
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium text-ink-2">{t("dgTab.packingGroup")}</span>
          <Segmented
            label={t("dgTab.packingGroup")}
            value={f.packing_group || "none"}
            onChange={(v) => set("packing_group", (v === "none" ? "" : v) as Form["packing_group"])}
            items={[
              { key: "none", label: t("dgTab.pgNone") },
              { key: "I", label: "I" },
              { key: "II", label: "II" },
              { key: "III", label: "III" },
            ]}
          />
          {warns.packing_group && <span className="text-[12px] text-warn-ink">{warns.packing_group}</span>}
          {!pgUsed && !warns.packing_group && <span className="text-[12px] text-ink-4">{t("dgTab.pgNotUsed")}</span>}
        </div>
        <div className="flex flex-col gap-1">
          <NumberInput label={t("dgTab.flashPoint")} value={f.flash_point_c} onChange={(v) => set("flash_point_c", v)} scale={1} suffix={<span className="text-[12px] text-ink-4">°C</span>} error={show("flash_point_c")} optional />
          {warns.flash_point_c && <span className="text-[12px] text-warn-ink">{warns.flash_point_c}</span>}
        </div>
        <div className="flex flex-col gap-1">
          <TextInput label={t("dgTab.ems")} mono value={f.ems} onChange={(v) => set("ems", v.toUpperCase())} placeholder="F-E, S-D" error={show("ems")} optional />
          {warns.ems && <span className="text-[12px] text-warn-ink">{warns.ems}</span>}
        </div>
        <div className="flex items-end pb-1">
          <Checkbox checked={f.marine_pollutant} onChange={(v) => set("marine_pollutant", v)} label={t("dg.marinePollutant")} />
        </div>
        <div className="col-span-full flex flex-wrap items-center justify-end gap-2 border-t border-line-soft pt-3">
          {check.warnings.length > 0 && <span className="me-auto text-[12.5px] text-warn-ink">{t("dgTab.warnings", { count: check.warnings.length })}</span>}
          <Button variant="ghost" onClick={onDone}>
            {t("form.cancel")}
          </Button>
          <Button type="submit" variant="primary" loading={save.isPending}>
            {t("dgTab.save")}
          </Button>
        </div>
      </form>
    </Section>
  );
}

