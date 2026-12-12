"use client";

import { useState } from "react";
import type { Money, Quantity } from "@/lib/api/core/types";
import {
  Checkbox,
  Combobox,
  DateInput,
  DateRange,
  DateTimeInput,
  EmailInput,
  Field,
  FileDrop,
  MoneyInput,
  MultiSelect,
  NumberInput,
  PercentInput,
  PhoneInput,
  QuantityInput,
  RadioGroup,
  Segmented,
  Select,
  Slider,
  Switch,
  TextInput,
  Textarea,
  type DateRangeValue,
  type Option,
} from "@/components/ui";
import { IconSearch } from "@/components/ui/icons";
import { useUiT } from "@/components/ui/i18n";
import { useToast } from "@/components/ui/toast";
import { Row, Section, Specimen } from "./frame";

const STAGES: Option[] = [
  { value: "enquiry", label: "Enquiry" },
  { value: "quoted", label: "Quoted" },
  { value: "confirmed", label: "Confirmed" },
  { value: "shipped", label: "Shipped" },
  { value: "paid", label: "Paid" },
];

const TAGS: Option[] = ["Hazardous", "Reefer", "Priority", "LC", "Sample", "Repeat buyer", "Partial shipment", "Transshipment"].map((x) => ({ value: x.toLowerCase().replace(/\s/g, "-"), label: x }));

const BUYERS: Option[] = [
  { value: "rheinfeld", label: "Demo Rheinfeld Chemie GmbH", hint: "DE" },
  { value: "noor", label: "Demo Noor Al Khaleej Trading", hint: "AE" },
  { value: "vale", label: "Demo Vale Verde Alimentos", hint: "BR" },
  { value: "savanna", label: "Demo Fresh Produce", hint: "KE" },
  { value: "mekong", label: "Mekong Textile JSC", hint: "VN" },
  { value: "harbor", label: "Demo Harbor Imports", hint: "US" },
];

export function InputsSection() {
  const t = useUiT();
  const toast = useToast();
  const [text, setText] = useState("Demo Rheinfeld Chemie");
  const [notes, setNotes] = useState("Buyer asked for 25 kg bags on wooden pallets, max 1.2 m high.");
  const [num, setNum] = useState("1250");
  const [pct, setPct] = useState("30");
  const [bad, setBad] = useState("12.345");
  const [money, setMoney] = useState<Money>({ amount: "42504", currency: "EUR" });
  const [jpy, setJpy] = useState<Money>({ amount: "1250000", currency: "JPY" });
  const [qty, setQty] = useState<Quantity>({ value: "18.4", unit: "TNE" });
  const [date, setDate] = useState<string | null>(null);
  const [dt, setDt] = useState<string | null>(() => new Date(Date.now() + 30 * 3600_000).toISOString());
  const [marks] = useState(() => ({ [new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10)]: "warn" as const }));
  const [zone, setZone] = useState("Asia/Kolkata");
  const [range, setRange] = useState<DateRangeValue>({ from: null, to: null });
  const [phone, setPhone] = useState("+496215550142");
  const [email, setEmail] = useState("k.vogel@rheinfeld.example");
  const [stage, setStage] = useState("quoted");
  const [buyer, setBuyer] = useState("rheinfeld");
  const [options, setOptions] = useState(BUYERS);
  const [tags, setTags] = useState<string[]>(["reefer", "lc"]);
  const [check, setCheck] = useState(true);
  const [mixed, setMixed] = useState<boolean | "indeterminate">("indeterminate");
  const [radio, setRadio] = useState<"sea" | "air" | "road">("sea");
  const [mode, setMode] = useState<"lcl" | "fcl">("fcl");
  const [on, setOn] = useState(true);
  const [seg, setSeg] = useState<"list" | "board" | "calendar">("list");
  const [slider, setSlider] = useState([70]);
  const [range2, setRange2] = useState([20, 60]);

  return (
    <Section id="inputs" title={t("catalogue.groups.inputs")} description={t("catalogue.desc.inputs")}>
      <Specimen title="TextInput · Textarea · EmailInput">
        <TextInput label="Buyer reference" value={text} onChange={setText} clearable hint="As it appears on their purchase order" />
        <TextInput label="Search" labelHidden value="" onChange={() => {}} placeholder="Search parties" leading={<IconSearch size={14} />} />
        <TextInput label="Container number" value="MSCU 12345" onChange={() => {}} mono error="Container numbers have 4 letters and 7 digits (ISO 6346)" />
        <TextInput label="Read only" value="EXP-0418" onChange={() => {}} disabled />
        <Textarea label="Packing instructions" value={notes} onChange={setNotes} maxLength={240} optional />
        <EmailInput label="Contact email" value={email} onChange={setEmail} required />
      </Specimen>
      <Specimen title="NumberInput · PercentInput" note={t("catalogue.notes.exact")}>
        <NumberInput label="Bags per pallet" value={num} onChange={setNum} steppers min="0" max="5000" hint="↑ / ↓ step, Shift × 10" />
        <PercentInput label="Advance" value={pct} onChange={setPct} />
        <NumberInput label="Too many decimals" value={bad} onChange={setBad} scale={2} />
      </Specimen>
      <Specimen title="MoneyInput" note={t("catalogue.notes.money")}>
        <MoneyInput label="Invoice total" value={money} onChange={setMoney} base={{ currency: "INR", rate: "89.42", date: "28 Nov" }} />
        <MoneyInput label="Price in yen (no decimals)" value={jpy} onChange={setJpy} hint="Try typing 1250000.5" />
        <MoneyInput label="Locked currency" value={{ amount: "1850", currency: "USD" }} onChange={() => {}} currencyLocked />
        <MoneyInput label="Hidden for this role" value={{ amount: "", currency: "USD" }} onChange={() => {}} hidden />
      </Specimen>
      <Specimen title="QuantityInput" note={t("catalogue.notes.quantity")}>
        <QuantityInput label="Net weight" value={qty} onChange={setQty} scale={3} hint="Switch MT → kg: the value converts exactly" />
        <QuantityInput label="Volume" value={{ value: "33.2", unit: "MTQ" }} onChange={() => {}} />
      </Specimen>
      <Specimen title="DateInput · DateTimeInput · DateRange" note={t("catalogue.notes.dates")}>
        <DateInput label="ETD" value={date} onChange={setDate} hint="Type 2/12, “tomorrow”, “+3”, or pick" marks={marks} />
        <DateTimeInput label="Cut-off at Mundra" value={dt} onChange={setDt} timeZone={zone} onTimeZoneChange={setZone} />
        <DateRange label="Period" value={range} onChange={setRange} />
      </Specimen>
      <Specimen title="PhoneInput · Select" note="E.164">
        <PhoneInput label="WhatsApp" value={phone} onChange={setPhone} hint={phone || "—"} />
        <Select label="Stage" value={stage} onChange={setStage} options={STAGES} />
        <Select label="Disabled" value="paid" onChange={() => {}} options={STAGES} disabled />
      </Specimen>
      <Specimen title="Combobox · MultiSelect" note={t("catalogue.notes.combobox")}>
        <Combobox
          label="Buyer"
          value={buyer}
          onChange={(v) => setBuyer(v)}
          options={options}
          create={{
            label: (q) => `Add “${q}” as a buyer`,
            onCreate: (q) => {
              const o = { value: q.toLowerCase(), label: q, hint: "—" };
              setOptions((list) => [o, ...list]);
              setBuyer(o.value);
              toast(`Added ${q}`);
            },
          }}
        />
        <MultiSelect label="Tags" value={tags} onChange={setTags} options={TAGS} hint="Backspace removes the last tag" />
      </Specimen>
      <Specimen title="Checkbox · RadioGroup · Switch">
        <Row>
          <Checkbox checked={check} onChange={setCheck} label="Dangerous goods" description="Requires a DG declaration and IMDG class" />
        </Row>
        <Row>
          <Checkbox checked={mixed} onChange={(v) => setMixed(v)} label="Select all rows" />
          <Checkbox checked={false} onChange={() => {}} label="Disabled" disabled />
          <Checkbox checked={false} onChange={() => {}} label="Accept the terms" invalid />
        </Row>
        <RadioGroup label="Mode" value={radio} onChange={setRadio} orientation="horizontal" options={[{ value: "sea", label: "Sea" }, { value: "air", label: "Air" }, { value: "road", label: "Road" }]} />
        <RadioGroup
          label="Load"
          variant="cards"
          value={mode}
          onChange={setMode}
          options={[
            { value: "fcl", label: "Full container (FCL)", description: "One shipper, sealed at origin" },
            { value: "lcl", label: "Shared container (LCL)", description: "Consolidated at a CFS" },
          ]}
        />
        <Row>
          <Switch checked={on} onChange={setOn} label="Live tracking" description="Carrier updates every 2 hours" />
          <Switch checked={false} onChange={() => {}} label="Disabled" disabled size="sm" />
        </Row>
      </Specimen>
      <Specimen title="Segmented · Slider" note={t("catalogue.notes.slider")}>
        <Segmented label="View" value={seg} onChange={setSeg} items={[{ key: "list", label: "List", count: 42 }, { key: "board", label: "Board" }, { key: "calendar", label: "Calendar" }]} />
        <Segmented size="sm" label="Density" value={seg} onChange={setSeg} items={[{ key: "list", label: "Day" }, { key: "board", label: "Week" }, { key: "calendar", label: "Month" }]} />
        <Slider label="Confidence threshold" value={slider} onChange={setSlider} format={(v) => `${v}%`} />
        <Slider label="Transit days" value={range2} onChange={setRange2} min={0} max={90} format={(v) => `${v} d`} />
      </Specimen>
      <Specimen title="FileDrop" note={t("catalogue.notes.fileDrop")}>
        <FileDrop onFiles={(f) => toast(`${f.length} file(s) ready`)} accept=".pdf,image/*" maxSize={10 * 1024 * 1024} hint="PDF or images up to 10 MB" />
        <FileDrop onFiles={() => {}} compact title="Attach the signed BL" />
        <Field label="Field wrapper" hint="Any control can sit in a Field" error={undefined}>
          <input className="h-9 rounded-control border border-control bg-panel px-3 text-[13.5px]" aria-label="Custom control" />
        </Field>
      </Specimen>
    </Section>
  );
}
