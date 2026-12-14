"use client";

// LIC-01…03 dialogs — record a licence under a relief programme of an enabled pack, link lines by hand or from a customs
// declaration, record the closing application and the closing.
import { useState } from "react";
import { Button, Callout, Checkbox, CurrencyPicker, DateInput, MoneyInput, NumberInput, Segmented, Select, TextInput, useToast } from "@/components/ui";
import { useCustomsDeclaration, useCustomsDeclarations } from "@/lib/api/customs";
import { useCountryPack } from "@/lib/api/me";
import {
  isOverEntitlementProblem,
  licenceLinkProblem,
  useCreateLicence,
  useLicenceRelief,
  useLinkLicence,
  useLinkLicenceDeclaration,
  useReliefProgrammes,
  useTransitionLicence,
  type Licence,
  type LicenceItemIn,
} from "@/lib/api/incentives";
import { useErrorText } from "@/lib/i18n/errors";
import { packTerm } from "@/lib/packs";
import { Dialog, moneyLabel, useMoneyT, useProceedsT, useRuleText, useWorkspaceDay } from "../shared";

// ---------------------------------------------------------------- new licence

interface ItemDraft {
  description: string;
  hs_code: string;
  unit: string;
  quantity: string;
  value: string;
}
const blankItem = (): ItemDraft => ({ description: "", hs_code: "", unit: "", quantity: "", value: "" });

/** AC2: only the relief programmes of enabled packs; the licence is recorded under the pack that owns the programme. */
export function CreateLicenceDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const tm = useMoneyT();
  const t = useProceedsT();
  const errorText = useErrorText();
  const toast = useToast();
  const { today, baseCurrency } = useWorkspaceDay();
  const relief = useReliefProgrammes();
  const create = useCreateLicence();
  const [chosen, setChosen] = useState("");
  const [number, setNumber] = useState("");
  const [issued, setIssued] = useState<string | null>(today);
  const [validUntil, setValidUntil] = useState<string | null>(null);
  const [eoDue, setEoDue] = useState<string | null>(null);
  const [currency, setCurrency] = useState("");
  const [dutySaved, setDutySaved] = useState("");
  const [eoRequired, setEoRequired] = useState("");
  const [items, setItems] = useState<ItemDraft[]>([blankItem()]);
  const [error, setError] = useState<string | null>(null);
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setChosen("");
      setNumber("");
      setIssued(today);
      setValidUntil(null);
      setEoDue(null);
      setCurrency("");
      setDutySaved("");
      setEoRequired("");
      setItems([blankItem()]);
      setError(null);
    }
  }
  const key = (p: { pack_code: string; code: string }) => `${p.pack_code}:${p.code}`;
  const programmes = relief.programmes;
  const programme = programmes.find((p) => key(p) === chosen) ?? programmes[0] ?? null;
  const cur = currency || baseCurrency;
  const set = (n: number, patch: Partial<ItemDraft>) => setItems((xs) => xs.map((x, i) => (i === n ? { ...x, ...patch } : x)));
  const ready = !!programme && !!number.trim() && !!issued && !!validUntil && !!eoDue && !!dutySaved && !!eoRequired && items.every((i) => i.description.trim() && i.unit.trim() && i.value);
  async function submit() {
    if (!ready || !programme) return;
    setError(null);
    try {
      await create.mutateAsync({
        number: number.trim(),
        programme_code: programme.code,
        pack_code: programme.pack_code,
        issued_on: issued!,
        import_valid_until: validUntil!,
        eo_due_on: eoDue!,
        currency: cur,
        duty_saved: dutySaved,
        eo_required_value: eoRequired,
        items: items.map<LicenceItemIn>((i) => ({ description: i.description.trim(), hs_code: i.hs_code.trim() || null, unit: i.unit.trim(), allowed_quantity: i.quantity || null, allowed_value: i.value })),
      });
      toast(tm("licences.create.created"), { tone: "ok" });
      onClose();
    } catch (e) {
      setError(errorText(e));
    }
  }
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="md"
      title={tm("licences.new")}
      description={tm("licences.create.description")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={submit} loading={create.isPending} disabled={!ready}>
            {tm("licences.create.confirm")}
          </Button>
        </>
      }
    >
      <form noValidate className="flex flex-col gap-3" onSubmit={(e) => (e.preventDefault(), void submit())}>
        {!relief.loading && programmes.length === 0 && <Callout tone="info">{tm("licences.create.noProgrammes")}</Callout>}
        <Select
          label={tm("licences.programme")}
          required
          value={programme ? key(programme) : ""}
          onChange={setChosen}
          options={programmes.map((p) => ({ value: key(p), label: p.name, hint: p.pack_name }))}
        />
        {programme && <p className="m-0 text-[12.5px] text-ink-4">{tm("licences.create.closesWith", { closing: programme.relief.closing })}</p>}
        <TextInput label={tm("licences.create.number", { label: programme?.relief.authorisation_label.replace(/\s+number\s*$/i, "") ?? t("licence.one") })} required mono value={number} onChange={setNumber} />
        <div className="grid gap-3 sm:grid-cols-3">
          <DateInput label={t("licence.issued")} required value={issued} onChange={setIssued} />
          <DateInput label={t("licence.importValidity")} required value={validUntil} onChange={setValidUntil} />
          <DateInput label={t("licence.eoDue")} required value={eoDue} onChange={setEoDue} />
        </div>
        <div className="grid gap-3 sm:grid-cols-[8rem_minmax(0,1fr)_minmax(0,1fr)]">
          <CurrencyPicker label={tm("common.currency")} value={cur} onChange={setCurrency} />
          <MoneyInput label={tm("licences.dutySaved")} required currencyLocked value={{ amount: dutySaved, currency: cur }} onChange={(m) => setDutySaved(m.amount)} />
          <MoneyInput label={tm("licences.create.eoRequired")} required currencyLocked value={{ amount: eoRequired, currency: cur }} onChange={(m) => setEoRequired(m.amount)} />
        </div>
        <fieldset className="m-0 flex flex-col gap-3 border-0 p-0" aria-label={tm("licences.create.items")}>
          <legend className="mb-1 p-0 text-[12.5px] font-medium text-ink-2">{tm("licences.create.items")}</legend>
          {items.map((it, n) => (
            <div key={n} className="flex flex-col gap-2 rounded-card border border-line-soft p-3">
              <TextInput label={tm("licences.create.itemDescription")} required value={it.description} onChange={(v) => set(n, { description: v })} />
              <div className="grid gap-2 sm:grid-cols-4">
                <TextInput label={tm("licences.create.itemHs")} optional mono value={it.hs_code} onChange={(v) => set(n, { hs_code: v })} />
                <TextInput label={tm("licences.create.itemUnit")} required value={it.unit} onChange={(v) => set(n, { unit: v })} />
                <NumberInput label={t("licence.quantity")} optional scale={3} value={it.quantity} onChange={(v) => set(n, { quantity: v })} />
                <MoneyInput label={t("licence.value")} required currencyLocked value={{ amount: it.value, currency: cur }} onChange={(m) => set(n, { value: m.amount })} />
              </div>
              {items.length > 1 && (
                <Button variant="ghost" onClick={() => setItems((xs) => xs.filter((_, i) => i !== n))}>
                  {tm("licences.create.removeItem")}
                </Button>
              )}
            </div>
          ))}
          <Button variant="secondary" onClick={() => setItems((xs) => [...xs, blankItem()])}>
            {tm("licences.create.addItem")}
          </Button>
        </fieldset>
        {error && <Callout tone="block">{error}</Callout>}
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------- link by hand

/** LIC-03 Link an export line (fulfils the obligation) or an import line (uses entitlement) by hand. */
export function LinkDialog({ licence: l, kind: initial, onClose }: { licence: Licence; kind: "import" | "export"; onClose: () => void }) {
  const t = useProceedsT();
  const ruleText = useRuleText();
  const errorText = useErrorText();
  const toast = useToast();
  const pack = useCountryPack(l.pack_code).data ?? null;
  const { today } = useWorkspaceDay();
  const link = useLinkLicence();
  const [kind, setKind] = useState(initial);
  const [ref, setRef] = useState("");
  const [date, setDate] = useState<string | null>(today);
  const [line, setLine] = useState("1");
  const [item, setItem] = useState(l.items[0]?.id ?? "");
  const [qty, setQty] = useState("");
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const doc = packTerm(l.pack_code, kind === "export" ? "exportDeclaration" : "importDeclaration", pack);
  const body = { kind, document_ref: ref.trim(), document_date: date ?? "", line_no: Number(line) || 1, item_id: kind === "import" ? item : null, quantity: kind === "import" && qty ? qty : null, value };
  const ready = !!ref.trim() && !!date && !!value;
  const p = ready ? licenceLinkProblem(l, body) : null;
  // Going past an entitlement is accepted by the server and flagged; the form only warns.
  const blocking = p && !isOverEntitlementProblem(p);
  async function submit() {
    if (!ready || blocking) return;
    setError(null);
    try {
      await link.mutateAsync({ id: l.id, version: l.version, body });
      toast(t("licence.linked"), { tone: "ok" });
      onClose();
    } catch (e) {
      setError(errorText(e));
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      title={t("licence.link")}
      description={t("licence.linkDescription", { number: l.number })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={submit} loading={link.isPending} disabled={!ready || !!blocking}>
            {t("licence.linkConfirm")}
          </Button>
        </>
      }
    >
      <form noValidate className="flex flex-col gap-3" onSubmit={(e) => (e.preventDefault(), void submit())}>
        <Segmented
          label={t("licence.linkKind")}
          value={kind}
          onChange={setKind}
          items={[
            { key: "export", label: t("licence.exportLine", { term: packTerm(l.pack_code, "exportDeclaration", pack) }) },
            { key: "import", label: t("licence.importLine", { term: packTerm(l.pack_code, "importDeclaration", pack) }) },
          ]}
        />
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,10rem)_6rem]">
          <TextInput label={t("licence.documentRef", { term: doc })} required mono value={ref} onChange={setRef} />
          <DateInput label={t("licence.documentDate")} required value={date} onChange={setDate} />
          <NumberInput label={t("licence.lineNo")} required value={line} onChange={setLine} min="1" scale={0} />
        </div>
        {kind === "import" && (
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,10rem)]">
            <Select label={t("licence.item")} required value={item} onChange={setItem} options={l.items.map((i) => ({ value: i.id, label: i.description, hint: i.hs_code ?? undefined }))} />
            <NumberInput label={t("licence.quantity")} optional value={qty} onChange={setQty} scale={3} suffix={l.items.find((i) => i.id === item)?.unit} />
          </div>
        )}
        <MoneyInput label={t("licence.value")} required currencyLocked value={{ amount: value, currency: l.currency }} onChange={(m) => setValue(m.amount)} />
        {p && <Callout tone={blocking ? "block" : "warn"}>{ruleText(p)}</Callout>}
        {error && <Callout tone="block">{error}</Callout>}
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------- link from a customs declaration

/** LIC-03 Pick a filed declaration and its lines; each becomes a link with the line's own value. */
export function DeclarationLinkDialog({ licence: l, onClose }: { licence: Licence; onClose: () => void }) {
  const t = useProceedsT();
  const tm = useMoneyT();
  const errorText = useErrorText();
  const toast = useToast();
  const link = useLinkLicenceDeclaration();
  const declarations = useCustomsDeclarations({});
  const filed = declarations.items.filter((d) => d.status === "filed" || d.status === "cleared" || d.status === "completed");
  const [chosen, setChosen] = useState("");
  const [picked, setPicked] = useState<number[]>([]);
  const [item, setItem] = useState(l.items[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const decl = useCustomsDeclaration(chosen || null).data ?? null;
  const isImport = decl?.trade_direction === "import";
  const lines = decl?.lines ?? [];
  async function submit() {
    if (!chosen) return;
    setError(null);
    try {
      await link.mutateAsync({
        id: l.id,
        version: l.version,
        body: { customs_declaration_id: chosen, line_nos: picked.length ? picked : null, item_id: isImport ? item : null },
      });
      toast(tm("licences.fromDeclaration.linked"), { tone: "ok" });
      onClose();
    } catch (e) {
      setError(errorText(e));
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      title={tm("licences.fromDeclaration.title")}
      description={tm("licences.fromDeclaration.description", { number: l.number })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={submit} loading={link.isPending} disabled={!chosen || (isImport && !item)}>
            {tm("licences.fromDeclaration.confirm")}
          </Button>
        </>
      }
    >
      <form noValidate className="flex flex-col gap-3" onSubmit={(e) => (e.preventDefault(), void submit())}>
        {!declarations.query.isLoading && filed.length === 0 && <Callout tone="info">{tm("licences.fromDeclaration.none")}</Callout>}
        <Select
          label={tm("licences.fromDeclaration.declaration")}
          required
          value={chosen}
          onChange={(v) => (setChosen(v), setPicked([]))}
          options={filed.map((d) => ({ value: d.id, label: `${d.number ?? d.id.slice(0, 8)} · ${d.type_name}`, hint: d.trade_direction }))}
        />
        {decl && lines.length > 0 && (
          <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0" aria-label={tm("licences.fromDeclaration.lines")}>
            <legend className="mb-1 p-0 text-[12.5px] font-medium text-ink-2">{tm("licences.fromDeclaration.lines")}</legend>
            <p className="m-0 text-[12px] text-ink-4">{picked.length === 0 ? tm("licences.fromDeclaration.allLines") : tm("licences.fromDeclaration.someLines", { count: picked.length })}</p>
            {lines.map((x) => (
              <Checkbox
                key={x.line_no}
                checked={picked.includes(x.line_no)}
                onChange={(on) => setPicked(on ? [...picked, x.line_no] : picked.filter((n) => n !== x.line_no))}
                label={`${t("licence.lineNo")} ${x.line_no} · ${x.description}${x.value ? ` · ${moneyLabel(x.value, decl.currency)}` : ""}`}
              />
            ))}
          </fieldset>
        )}
        {isImport && <Select label={t("licence.item")} required value={item} onChange={setItem} options={l.items.map((i) => ({ value: i.id, label: i.description, hint: i.hs_code ?? undefined }))} />}
        {error && <Callout tone="block">{error}</Callout>}
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------- closing

/** LIC-02 "Record closure application", then "Record closure": the reference and date are the authority's; nothing is filed from here. */
export function TransitionDialog({ licence: l, to, onClose }: { licence: Licence; to: "closure_applied" | "closed"; onClose: () => void }) {
  const t = useProceedsT();
  const tm = useMoneyT();
  const errorText = useErrorText();
  const toast = useToast();
  const { today } = useWorkspaceDay();
  const relief = useLicenceRelief(l);
  const transition = useTransitionLicence();
  const [reference, setReference] = useState("");
  const [on, setOn] = useState<string | null>(today);
  const [error, setError] = useState<string | null>(null);
  const ready = !!reference.trim() && !!on;
  const applying = to === "closure_applied";
  async function submit() {
    if (!ready) return;
    setError(null);
    try {
      await transition.mutateAsync({ id: l.id, version: l.version, body: { to, reference: reference.trim(), on: on! } });
      toast(tm(applying ? "licences.closure.appliedToast" : "licences.closure.closedToast"), { tone: "ok" });
      onClose();
    } catch (e) {
      setError(errorText(e));
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={tm(applying ? "licences.closure.applyTitle" : "licences.closure.closeTitle")}
      description={tm("licences.closure.description")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={submit} loading={transition.isPending} disabled={!ready}>
            {tm(applying ? "licences.closure.confirmApply" : "licences.closure.confirmClose")}
          </Button>
        </>
      }
    >
      <form noValidate className="flex flex-col gap-3" onSubmit={(e) => (e.preventDefault(), void submit())}>
        {relief && <p className="m-0 text-[12.5px] text-ink-4">{tm("licences.closure.closing", { closing: relief.closing })}</p>}
        <TextInput label={tm("licences.closure.reference")} required mono value={reference} onChange={setReference} />
        <DateInput label={tm("licences.closure.on")} required value={on} onChange={setOn} max={today} />
        {error && <Callout tone="block">{error}</Callout>}
      </form>
    </Dialog>
  );
}
