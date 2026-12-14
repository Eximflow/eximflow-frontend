// SHP-12 VGM
"use client";

import { useMemo, useState } from "react";
import { useMe } from "@/lib/api/me";
import { formatPercent } from "@/lib/format";
import { cn } from "@/lib/cn";
import type { ShipmentFacts } from "@/lib/api/shipment-ops/facts";
import { formatContainerNumber, typicalSpecs, type Container } from "@/lib/api/containers";
import { contentsGross, differenceShare, signatoryPrintName, tareIn, toVgmDeclare, tryComputeVgm, useDeclareVgm, validateVgmForm, type VgmMassUnit, type VgmMethod } from "@/lib/api/vgm";
import { displayMass } from "@/lib/api/vgm/logic";
import { convert } from "@/lib/api/shipment-ops/units";
import { plain } from "@/lib/api/shipment-ops/decimal";
import { DraftWithAiButton } from "@/components/ai";
import { Button, Callout, DateTimeInput, Dialog, NumberInput, Segmented, TextInput, useToast } from "@/components/ui";
import { errorCode, useOpsErrorText, useOpsT, useOpsWrite, qty } from "./shared";

interface Form {
  method: VgmMethod;
  unit: VgmMassUnit;
  verified_gross_mass: string;
  weighed_at: string | null;
  weighing_place: string;
  weighing_reference: string;
  cargo_mass: string;
  packing_mass: string;
  tare_mass: string;
  method_approval_reference: string;
  max_gross_mass: string;
  signatory_name: string;
  signatory_position: string;
  signed_at: string | null;
  submitted_at: string | null;
}

const trim0 = (v: string | null | undefined) => (v ? (v.includes(".") ? v : v) : "");

/** Declare a container's verified gross mass (SOLAS VI/2): method 1 (weighbridge) or method 2 (sum of parts). */
export function VgmDialog({ facts, container: c, onClose, onEditContainer }: { facts: ShipmentFacts; container: Container; onClose: () => void; onEditContainer: () => void }) {
  const t = useOpsT();
  const toast = useToast();
  const errorText = useOpsErrorText();
  const write = useOpsWrite(facts);
  const declare = useDeclareVgm(facts.id);
  const me = useMe();
  const prev = c.vgm_declaration;
  const spec = typicalSpecs(c.size_type);
  const [f, setF] = useState<Form>(() => {
    const unit: VgmMassUnit = prev?.mass_unit ?? "KGM";
    return {
      method: prev?.method ?? "method_2",
      unit,
      verified_gross_mass: trim0(prev?.method === "method_1" ? prev.verified_gross_mass : ""),
      weighed_at: prev?.weighed_at ?? null,
      weighing_place: prev?.weighing_place ?? "",
      weighing_reference: prev?.weighing_reference ?? "",
      cargo_mass: trim0(contentsGross(c.contents ?? [], unit)),
      packing_mass: trim0(prev?.packing_mass) || "",
      tare_mass: trim0(tareIn(c.tare_weight, c.weight_unit, unit)),
      method_approval_reference: prev?.method_approval_reference ?? "",
      max_gross_mass: trim0(prev?.max_gross_mass) || (spec ? trim0(unit === "KGM" ? spec.maxGrossKg : plain(convert(spec.maxGrossKg, "KGM", "LBR"))) : ""),
      signatory_name: prev?.signatory_name ?? me.data?.full_name ?? "",
      signatory_position: prev?.signatory_position ?? "",
      signed_at: new Date().toISOString(),
      submitted_at: null,
    };
  });
  const [tried, setTried] = useState(false);
  const [server, setServer] = useState<string | null>(null);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((p) => ({ ...p, [k]: v }));
  const unnumbered = !c.container_number;

  const contents = useMemo(() => contentsGross(c.contents ?? [], f.unit), [c.contents, f.unit]);
  const calc = tryComputeVgm({
    method: f.method,
    unit: f.unit,
    verified_gross_mass: f.verified_gross_mass || null,
    tare_mass: f.tare_mass || null,
    cargo_mass: f.cargo_mass || null,
    packing_mass: f.packing_mass || null,
    max_gross_mass: f.max_gross_mass || null,
    container_tare: tareIn(c.tare_weight, c.weight_unit, f.unit),
    contents_gross: contents,
  });
  const m1 = f.method === "method_1";
  const body = {
    ...f,
    mass_unit: f.unit,
    weighing_place: m1 ? f.weighing_place || null : null,
    weighing_reference: m1 ? f.weighing_reference || null : null,
    weighed_at: m1 ? f.weighed_at : null,
    method_approval_reference: m1 ? null : f.method_approval_reference || null,
    signatory: { name: f.signatory_name, position: f.signatory_position || null },
  };
  const errors = validateVgmForm(body as never);
  const fe = (k: keyof typeof errors) => (tried && errors[k] ? t(`vgmForm.error.${errors[k] as "must_be_positive" | "not_a_weight" | "method1_requires_vgm" | "approval_ref_method2_only" | "signatory_required" | "required" | "not_in_future"}`) : undefined);
  const share = calc.ok ? differenceShare(calc.result) : null;
  const unitLabel = f.unit === "KGM" ? "kg" : "lb";

  const changeUnit = (u: VgmMassUnit) => {
    if (u === f.unit) return;
    const conv = (v: string) => (v ? trim0(plain(convert(v, f.unit, u))) : v);
    setF((p) => ({ ...p, unit: u, verified_gross_mass: conv(p.verified_gross_mass), cargo_mass: conv(p.cargo_mass), packing_mass: conv(p.packing_mass), tare_mass: conv(p.tare_mass), max_gross_mass: conv(p.max_gross_mass) }));
  };

  const submit = async () => {
    setTried(true);
    setServer(null);
    if (unnumbered || Object.keys(errors).length || !calc.ok) return;
    const payload = toVgmDeclare({
      ...body,
      verified_gross_mass: f.method === "method_1" ? f.verified_gross_mass : calc.result.verified_gross_mass,
      weighed_at: f.method === "method_1" ? f.weighed_at : null,
      weighing_place: f.method === "method_1" ? f.weighing_place || null : null,
      weighing_reference: f.method === "method_1" ? f.weighing_reference || null : null,
      cargo_mass: f.method === "method_2" ? f.cargo_mass : f.cargo_mass || null,
    } as never);
    try {
      const r = await write.run((ifMatch) => declare.mutateAsync({ containerId: c.id, body: payload, opts: { ifMatch } }));
      if (r) {
        toast(f.submitted_at ? t("vgmForm.declaredSent") : t("vgmForm.declared"), { tone: "ok", description: r.data.approval_id ? t("vgmForm.awaitingApproval") : undefined });
        onClose();
      }
    } catch (e) {
      setServer(errorCode(e) === "container_number_required" ? t("vgm.error.container_number_required") : errorText(e));
    }
  };

  const number = c.container_number ? formatContainerNumber(c.container_number) : t("containers.unnumberedOne");
  return (
    <Dialog
      open
      onClose={() => !declare.isPending && onClose()}
      size="lg"
      title={t("vgmForm.title", { number })}
      description={prev ? t("vgmForm.supersedes") : t("vgmForm.body")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={declare.isPending}>
            {t("actions.cancel")}
          </Button>
          <Button variant="primary" onClick={submit} loading={declare.isPending} disabled={unnumbered}>
            {calc.ok ? t("vgmForm.declare", { mass: qty({ value: displayMass(calc.result.verified_gross_mass), unit: f.unit }) }) : t("vgmForm.declareShort")}
          </Button>
        </>
      }
    >
      <div className="grid gap-5 px-5 py-4 md:grid-cols-[minmax(0,1fr)_260px]">
        <div className="flex min-w-0 flex-col gap-5">
          {unnumbered && (
            <Callout tone="block" title={t("vgm.error.container_number_required")} action={<Button size="sm" onClick={onEditContainer}>{t("vgmForm.editContainer")}</Button>} />
          )}
          {server && <Callout tone="block">{server}</Callout>}

          <div className="flex flex-wrap items-end justify-between gap-3">
            <Segmented label={t("vgmForm.method")} value={f.method} onChange={(m) => set("method", m)} items={[{ key: "method_1", label: t("vgmForm.method1") }, { key: "method_2", label: t("vgmForm.method2") }]} />
            <div className="flex items-center gap-2">
              <Segmented label={t("vgmForm.unit")} size="sm" value={f.unit} onChange={changeUnit} items={[{ key: "KGM", label: "kg" }, { key: "LBR", label: "lb" }]} />
              <DraftWithAiButton
                formKind="weighbridge_ticket"
                feature="document_reading"
                subject={{ type: "shipment", id: facts.id }}
                current={{ container_id: c.id, container_number: c.container_number }}
                size="sm"
                label={t("ai.readTicket")}
                onApply={(v) =>
                  setF((p) => ({
                    ...p,
                    method: "method_1",
                    verified_gross_mass: v.verified_gross_mass ?? p.verified_gross_mass,
                    weighed_at: v.weighed_at ?? p.weighed_at,
                    weighing_place: v.weighing_place ?? p.weighing_place,
                    weighing_reference: v.weighing_reference ?? p.weighing_reference,
                  }))
                }
              />
            </div>
          </div>
          <p className="m-0 -mt-2 text-[12.5px] text-ink-4">{f.method === "method_1" ? t("vgmForm.method1Help") : t("vgmForm.method2Help")}</p>

          {f.method === "method_1" ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <NumberInput label={t("vgmForm.weighed")} value={displayMass(f.verified_gross_mass)} onChange={(v) => set("verified_gross_mass", v)} scale={4} min="0" suffix={unitLabel} required error={fe("verified_gross_mass")} />
              <DateTimeInput label={t("vgmForm.weighedAt")} value={f.weighed_at} onChange={(v) => set("weighed_at", v)} timeZone={facts.pol.timezone} error={fe("weighed_at")} />
              <TextInput label={t("vgmForm.place")} value={f.weighing_place} onChange={(v) => set("weighing_place", v)} optional />
              <TextInput label={t("vgmForm.ticket")} value={f.weighing_reference} onChange={(v) => set("weighing_reference", v)} mono optional />
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <NumberInput label={t("vgmForm.cargo")} value={displayMass(f.cargo_mass)} onChange={(v) => set("cargo_mass", v)} scale={4} min="0" suffix={unitLabel} hint={contents ? t("vgmForm.cargoFromContents") : t("vgmForm.cargoHint")} error={fe("cargo_mass")} />
              <NumberInput label={t("vgmForm.packing")} value={displayMass(f.packing_mass)} onChange={(v) => set("packing_mass", v)} scale={4} min="0" suffix={unitLabel} hint={t("vgmForm.packingHint")} error={fe("packing_mass")} optional />
              <NumberInput label={t("vgmForm.tare")} value={displayMass(f.tare_mass)} onChange={(v) => set("tare_mass", v)} scale={4} min="0" suffix={unitLabel} hint={t("vgmForm.tareHint")} error={fe("tare_mass")} />
              <TextInput label={t("vgmForm.approvalRef")} value={f.method_approval_reference} onChange={(v) => set("method_approval_reference", v)} mono optional hint={t("vgmForm.approvalHint")} />
            </div>
          )}
          <NumberInput label={t("vgmForm.maxGross")} value={displayMass(f.max_gross_mass)} onChange={(v) => set("max_gross_mass", v)} scale={4} min="0" suffix={unitLabel} hint={t("vgmForm.maxGrossHint")} error={fe("max_gross_mass")} optional />

          <fieldset className="m-0 flex flex-col gap-4 border-0 border-t border-hairline p-0 pt-4">
            <legend className="sr-only">{t("vgmForm.signatory")}</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextInput label={t("vgmForm.signatory")} value={f.signatory_name} onChange={(v) => set("signatory_name", v)} required error={fe("signatory_name")} hint={f.signatory_name.trim() ? t("vgmForm.printedAs", { name: signatoryPrintName(f.signatory_name) }) : undefined} autoComplete="name" />
              <TextInput label={t("vgmForm.position")} value={f.signatory_position} onChange={(v) => set("signatory_position", v)} optional />
              <DateTimeInput label={t("vgmForm.signedAt")} value={f.signed_at} onChange={(v) => set("signed_at", v)} error={fe("signed_at")} />
              <DateTimeInput label={t("vgmForm.sentAt")} value={f.submitted_at} onChange={(v) => set("submitted_at", v)} hint={t("vgmForm.sentHint")} error={fe("submitted_at")} />
            </div>
          </fieldset>
        </div>

        <aside aria-label={t("vgmForm.calculator")} className="flex h-fit flex-col gap-3 rounded-card border border-hairline bg-subtle p-4 md:sticky md:top-0" data-testid="vgm-calculator">
          <span className="eyebrow text-ink-4">{t("vgmForm.calculator")}</span>
          {f.method === "method_2" && (
            <dl className="m-0 flex flex-col gap-1.5 text-[13px]">
              <Row label={t("vgmForm.cargo")} value={f.cargo_mass || contents} unit={f.unit} />
              <Row label={t("vgmForm.packing")} value={f.packing_mass || "0"} unit={f.unit} sign="+" />
              <Row label={t("vgmForm.tare")} value={f.tare_mass || tareIn(c.tare_weight, c.weight_unit, f.unit)} unit={f.unit} sign="+" />
            </dl>
          )}
          <div className="border-t border-line pt-3">
            <div className="text-[12px] text-ink-4">{t("vgmForm.vgm")}</div>
            <div aria-live="polite" className={cn("text-[22px] font-semibold tabular-nums tracking-[-0.01em]", !calc.ok && "text-ink-4")} data-testid="vgm-result">
              {calc.ok ? qty({ value: calc.result.verified_gross_mass, unit: f.unit }, { decimals: 4 }) : "—"}
            </div>
          </div>
          {calc.ok && f.method === "method_1" && calc.result.expected_gross_mass && (
            <p className="m-0 text-[12.5px] text-ink-3">
              {t("vgmForm.expected", { mass: qty({ value: displayMass(calc.result.expected_gross_mass), unit: f.unit }) })}
              {share !== null && Math.abs(share) >= 0.0005 && <span className="block text-warn-ink">{t("vgmForm.differs", { share: formatPercent(Math.abs(share), 1) })}</span>}
            </p>
          )}
          {!calc.ok && (tried || calc.error.code === "vgm_exceeds_max_gross" || calc.error.code === "vgm_sum_mismatch" || calc.error.code === "vgm_not_above_tare") && (
            <p role="alert" className="m-0 text-[12.5px] text-block-ink">
              {calc.error.code === "vgm_sum_mismatch" ? t("vgm.error.vgm_sum_mismatch", { computed: calc.error.data.computed ?? "" }) : t(`vgm.error.${calc.error.code}`)}
            </p>
          )}
          {f.max_gross_mass && <p className="m-0 text-[12px] text-ink-4">{t("vgmForm.maxIs", { mass: qty({ value: displayMass(f.max_gross_mass), unit: f.unit }) })}</p>}
        </aside>
      </div>
      {write.dialog}
    </Dialog>
  );
}

function Row({ label, value, unit, sign }: { label: string; value: string | null; unit: string; sign?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <dt className="text-ink-3">
        {sign && <span className="me-1 text-ink-4">{sign}</span>}
        {label}
      </dt>
      <dd className="m-0 tabular-nums">{value ? qty({ value: displayMass(value), unit }) : "—"}</dd>
    </div>
  );
}
