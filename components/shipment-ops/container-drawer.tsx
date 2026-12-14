// SHP-09 Container
"use client";

import { useMemo, useState } from "react";
import { ApiError } from "@/lib/api/core/errors";
import type { ShipmentFacts } from "@/lib/api/shipment-ops/facts";
import { currentBooking, useBookings } from "@/lib/api/bookings";
import {
  MAX_SEALS,
  TYPE_ALIASES,
  TYPE_CODES,
  describeContainerType,
  formatContainerNumber,
  parseSeals,
  toContainerCreate,
  typicalSpecs,
  useCreateContainer,
  useUpdateContainer,
  validateContainerForm,
  withCheckDigit,
  type Container,
  type ContainerCreateInput,
} from "@/lib/api/containers";
import { DraftWithAiButton } from "@/components/ai";
import { Button, Callout, Combobox, Drawer, NumberInput, Segmented, Switch, TextInput, useToast } from "@/components/ui";
import { IconClose } from "@/components/ui/icons";
import { errorCode, useOpsErrorText, useOpsT, useOpsWrite, type OpsT, trimZeros } from "./shared";

type Values = Partial<ContainerCreateInput> & { seal_draft?: string };

const COMMON_TYPES = ["22G1", "42G1", "45G1", "L5G1", "22R1", "42R1", "45R1", "22U1", "42U1", "22P1", "42P1", "22T1"];

function numberText(t: OpsT, code: string | undefined, expected: number | null, actual: string): string | undefined {
  switch (code) {
    case "format":
      return t("container.number.format");
    case "category":
      return t("container.number.category");
    case "check_digit":
      return t("container.number.check_digit", { expected: expected ?? 0, actual });
    case "container_exists":
      return t("container.number.container_exists");
    case "required":
      return t("container.number.required");
    default:
      return undefined;
  }
}

function sealText(t: OpsT, code: string | undefined): string | undefined {
  if (!code) return undefined;
  return t(`containerForm.seal.${code as "too_many_seals" | "seal_empty" | "seal_too_long" | "seal_duplicate"}`, { max: MAX_SEALS });
}

export function ContainerDrawer({ facts, container, others, onClose }: { facts: ShipmentFacts; container: Container | null; others: Container[]; onClose: () => void }) {
  const t = useOpsT();
  const toast = useToast();
  const errorText = useOpsErrorText();
  const write = useOpsWrite(facts);
  const create = useCreateContainer(facts.id);
  const update = useUpdateContainer(facts.id);
  const bookings = useBookings(facts.id);
  const booking = bookings.data ? currentBooking(bookings.data) : null;
  const [v, setV] = useState<Values>(() =>
    container
      ? {
          container_number: container.container_number ? formatContainerNumber(container.container_number) : "",
          size_type: container.size_type ?? "",
          seal_numbers: container.seal_numbers,
          tare_weight: trimZeros(container.tare_weight),
          weight_unit: container.weight_unit ?? "KGM",
          is_reefer: container.is_reefer,
          reefer_temp_c: container.reefer_temp_c ?? "",
          booking_id: container.booking_id,
        }
      : { container_number: "", size_type: "", seal_numbers: [], weight_unit: "KGM", is_reefer: false, booking_id: null },
  );
  const [tried, setTried] = useState(false);
  const [server, setServer] = useState<{ fields: Record<string, string>; message: string | null }>({ fields: {}, message: null });
  const set = <K extends keyof Values>(k: K, x: Values[K]) => setV((p) => ({ ...p, [k]: x }));
  // A seal can still be in the input when Save or the keyboard shortcut is used.
  const values = { ...v, seal_numbers: [...(v.seal_numbers ?? []), ...parseSeals(v.seal_draft ?? "")] };
  const result = validateContainerForm(values, others.filter((o) => o.id !== container?.id));
  const type = describeContainerType(v.size_type);
  const spec = typicalSpecs(type?.code);
  const busy = create.isPending || update.isPending;

  const typeOptions = useMemo(() => {
    const codes = [...new Set([...COMMON_TYPES, ...Object.keys(TYPE_CODES).map((k) => `22${k}`).filter((c) => describeContainerType(c))])];
    const aliases = Object.entries(TYPE_ALIASES);
    return codes.map((code) => {
      const d = describeContainerType(code)!;
      const alias = aliases.filter(([, c]) => c === code).map(([a]) => a);
      return { value: code, label: `${code} · ${d.description}`, hint: alias[0], keywords: alias.join(" "), group: COMMON_TYPES.includes(code) ? t("containerForm.common") : t("containerForm.other") };
    });
  }, [t]);

  // The number check runs live once the person has typed 11 characters (or after a save attempt).
  const rawNumber = (v.container_number ?? "").replace(/[\s-]/g, "");
  const showNumber = tried || rawNumber.length >= 11;
  const numberError = showNumber ? numberText(t, result.errors.container_number, result.expectedCheckDigit, rawNumber.slice(10, 11)) : undefined;
  const fix = result.errors.container_number === "check_digit" ? withCheckDigit(rawNumber.slice(0, 10).toUpperCase()) : null;

  const addSeals = (text: string) => {
    const next = [...(v.seal_numbers ?? []), ...parseSeals(text)];
    setV((p) => ({ ...p, seal_numbers: next, seal_draft: "" }));
  };

  const submit = async () => {
    setTried(true);
    setServer({ fields: {}, message: null });
    if (Object.keys(result.errors).length) return;
    const body = toContainerCreate({ ...values, booking_id: v.booking_id ?? booking?.id ?? null });
    try {
      const r = await write.run((ifMatch) => (container ? update.mutateAsync({ containerId: container.id, body, opts: { ifMatch } }) : create.mutateAsync({ body, opts: { ifMatch } })));
      if (r) {
        toast(container ? t("containerForm.saved") : t("containerForm.added", { number: body.container_number ? formatContainerNumber(body.container_number) : t("containers.unnumberedOne") }), { tone: "ok" });
        onClose();
      }
    } catch (e) {
      const code = errorCode(e);
      if (code === "container_exists") setServer({ fields: { container_number: t("container.number.container_exists") }, message: null });
      else if (e instanceof ApiError && e.kind === "validation") setServer({ fields: e.fieldErrors, message: null });
      else setServer({ fields: {}, message: errorText(e) });
    }
  };

  return (
    <Drawer
      open
      onClose={() => !busy && onClose()}
      size="sm"
      title={container ? t("containerForm.titleEdit") : t("containerForm.titleAdd")}
      description={facts.ref}
      actions={
        <DraftWithAiButton
          formKind="container_release"
          feature="document_reading"
          subject={{ type: "shipment", id: facts.id }}
          current={v as Record<string, unknown>}
          size="sm"
          label={t("ai.readContainer")}
          onApply={(vals) =>
            setV((p) => ({
              ...p,
              ...(vals.container_number ? { container_number: vals.container_number } : {}),
              ...(vals.size_type ? { size_type: vals.size_type } : {}),
              ...(vals.tare_weight ? { tare_weight: vals.tare_weight, weight_unit: "KGM" } : {}),
              ...(vals.seal_numbers ? { seal_numbers: parseSeals(vals.seal_numbers) } : {}),
            }))
          }
        />
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t("actions.cancel")}
          </Button>
          <Button variant="primary" onClick={submit} loading={busy}>
            {container ? t("containerForm.save") : t("containerForm.add")}
          </Button>
        </>
      }
    >
      <form
        noValidate
        className="flex flex-col gap-5 px-5 py-5"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
            e.preventDefault();
            void submit();
          }
        }}
      >
        {server.message && <Callout tone="block">{server.message}</Callout>}
        <div className="flex flex-col gap-1.5">
          <TextInput
            label={t("containerForm.number")}
            value={v.container_number ?? ""}
            onChange={(x) => set("container_number", x.toUpperCase())}
            mono
            autoComplete="off"
            spellCheck={false}
            placeholder={t("containerForm.numberPlaceholder")}
            error={numberError ?? server.fields.container_number}
            hint={!numberError && result.warnings.includes("check_digit_ten") ? <span className="text-warn-ink">{t("container.number.check_digit_ten")}</span> : !numberError && showNumber && rawNumber.length === 11 ? <span className="text-ok-ink">{t("containerForm.numberOk")}</span> : t("containerForm.numberHint")}
            optional
          />
          {fix && (
            <button type="button" onClick={() => set("container_number", formatContainerNumber(fix))} className="self-start text-[12.5px] font-medium text-action hover:underline touch:min-h-11">
              {t("containerForm.useFix", { number: formatContainerNumber(fix) })}
            </button>
          )}
        </div>

        <Combobox
          label={t("containerForm.type")}
          value={type?.code ?? v.size_type ?? ""}
          onChange={(x) => {
            const d = describeContainerType(x);
            setV((p) => ({ ...p, size_type: x, is_reefer: d ? d.isReefer || (p.is_reefer && d.isReefer) : p.is_reefer }));
          }}
          options={typeOptions}
          create={{ label: (q) => t("containerForm.useType", { code: q.toUpperCase() }), onCreate: (q) => set("size_type", q.toUpperCase()) }}
          error={tried && result.errors.size_type ? t(`container.type.${result.errors.size_type as "required" | "type_format" | "type_unknown"}`, { code: v.size_type ?? "" }) : undefined}
          hint={type ? type.description : t("containerForm.typeHint")}
          listMinWidth={340}
        />

        <div className="flex flex-col gap-2">
          <TextInput
            label={t("containerForm.seals")}
            value={v.seal_draft ?? ""}
            onChange={(x) => {
              if (/[\n,;]/.test(x)) addSeals(x);
              else set("seal_draft", x);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (v.seal_draft ?? "").trim()) {
                e.preventDefault();
                addSeals(v.seal_draft ?? "");
              }
            }}
            onPaste={(e) => {
              const text = e.clipboardData.getData("text");
              if (/[\n,;]/.test(text)) {
                e.preventDefault();
                addSeals(text);
              }
            }}
            mono
            hint={t("containerForm.sealsHint", { max: MAX_SEALS })}
            error={tried ? sealText(t, result.errors.seal_numbers) : undefined}
            optional
          />
          {(v.seal_numbers ?? []).length > 0 && (
            <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label={t("containerForm.seals")}>
              {(v.seal_numbers ?? []).map((s, i) => (
                <li key={`${s}-${i}`} className="mono inline-flex items-center gap-1 rounded-chip border border-line bg-subtle py-0.5 ps-2 pe-0.5 text-[12.5px]">
                  {s}
                  <button type="button" aria-label={t("containerForm.removeSeal", { seal: s })} onClick={() => set("seal_numbers", (v.seal_numbers ?? []).filter((_, j) => j !== i))} className="flex size-5 items-center justify-center rounded-sm text-ink-4 hover:bg-hover hover:text-ink max-md:size-8">
                    <IconClose size={11} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
          <NumberInput
            label={t("containerForm.tare")}
            value={String(v.tare_weight ?? "")}
            onChange={(x) => set("tare_weight", x)}
            scale={3}
            min="0"
            hint={spec ? t("containerForm.typicalTare", { kg: spec.tareKg, max: spec.maxGrossKg }) : t("containerForm.tareHint")}
            error={tried && result.errors.tare_weight ? t("containerForm.notWeight") : undefined}
            optional
          />
          <Segmented label={t("containerForm.unit")} value={(v.weight_unit ?? "KGM") as "KGM" | "LBR"} onChange={(x) => set("weight_unit", x)} items={[{ key: "KGM", label: "kg" }, { key: "LBR", label: "lb" }]} className="mt-[26px]" />
        </div>

        <div className="flex flex-col gap-3 rounded-control border border-hairline p-3">
          <Switch checked={!!v.is_reefer} onChange={(x) => set("is_reefer", x)} label={t("containerForm.reefer")} description={t("containerForm.reeferHelp")} />
          {v.is_reefer && (
            <NumberInput
              label={t("containerForm.temp")}
              value={String(v.reefer_temp_c ?? "")}
              onChange={(x) => set("reefer_temp_c", x)}
              scale={1}
              min="-70"
              max="40"
              suffix="°C"
              required
              error={tried && result.errors.reefer_temp_c ? (result.errors.reefer_temp_c === "required" ? t("containerForm.tempRequired") : t("containerForm.tempRange")) : undefined}
            />
          )}
          {result.warnings.includes("reefer_type_mismatch") && <p className="m-0 text-[12.5px] text-warn-ink">{t("containerForm.reeferMismatch")}</p>}
        </div>

        {booking && (
          <p className="m-0 text-[12.5px] text-ink-4">
            {t("containerForm.onBooking", { number: booking.booking_number ?? booking.booking_request_ref ?? "" })}
          </p>
        )}
        <button type="submit" hidden />
      </form>
      {write.dialog}
    </Drawer>
  );
}
