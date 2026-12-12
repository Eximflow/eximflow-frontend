"use client";

import {
  Avatar,
  AvatarGroup,
  Badge,
  Banner,
  Button,
  Callout,
  Card,
  Countdown,
  DiffView,
  DocPips,
  Dot,
  EmptyState,
  ErrorState,
  Flag,
  HiddenForRole,
  KeyValueList,
  MoneyText,
  NotStated,
  PartyChip,
  PersonChip,
  PhasePill,
  Pill,
  QuantityText,
  RefChip,
  Ring,
  RouteBar,
  Skeleton,
  SkeletonText,
  Stat,
  StatusLabel,
  Tag,
  Timeline,
  TrackLanes,
} from "@/components/ui";
import { IconCheck, IconDoc, IconMail, IconShip } from "@/components/ui/icons";
import { useUiT } from "@/components/ui/i18n";
import { Row, Section, Specimen } from "./frame";

const H = 3_600_000;
const ago = (h: number) => new Date(Date.now() - h * H).toISOString();
const ahead = (h: number) => new Date(Date.now() + h * H).toISOString();

export function DisplaySection() {
  const t = useUiT();
  return (
    <Section id="display" title={t("catalogue.groups.display")} description={t("catalogue.desc.display")}>
      <Specimen title="Badge · Pill · Tag · StatusLabel · Dot">
        <Row label="Badge">
          <Badge>12</Badge>
          <Badge tone="solid">3</Badge>
          <Badge tone="block">2</Badge>
          <Badge tone="warn">5</Badge>
        </Row>
        <Row label="Pill">
          <Pill tone="block">Blocking</Pill>
          <Pill tone="warn">Needs attention</Pill>
          <Pill tone="ok">Verified</Pill>
          <Pill tone="info">In review</Pill>
          <Pill>Draft</Pill>
        </Row>
        <Row label="Tag">
          <Tag>DG 3</Tag>
          <Tag>Reefer</Tag>
          <Tag mono>HS 080132</Tag>
        </Row>
        <Row label="StatusLabel · Dot">
          <StatusLabel tone="ok">Sailed</StatusLabel>
          <StatusLabel tone="warn">Docs pending</StatusLabel>
          <StatusLabel tone="block" live>
            Cut-off missed
          </StatusLabel>
          <Dot tone="info" label="Live" />
        </Row>
      </Specimen>
      <Specimen title="PhasePill · TrackLanes · DocPips · RouteBar" note={t("catalogue.notes.tracks")}>
        <Row>
          <PhasePill phase="planning" />
          <PhasePill phase="pre_shipment" />
          <PhasePill phase="in_transit" />
          <PhasePill phase="post_shipment" />
          <PhasePill phase="closed" />
          <PhasePill phase="on_hold" />
        </Row>
        <TrackLanes
          lanes={[
            { key: "ops", steps: 6, done: 4, tone: "ok", status: "Gate-in done" },
            { key: "documents", steps: 5, done: 2, tone: "warn", status: "BL draft awaited" },
            { key: "money", steps: 4, done: 1, tone: "neutral", status: "Advance received" },
            { key: "regulatory", steps: 3, done: 1, tone: "block", status: "Export declaration query" },
          ]}
        />
        <TrackLanes compact lanes={[{ key: "ops", steps: 6, done: 4 }, { key: "documents", steps: 5, done: 2, tone: "warn" }, { key: "money", steps: 4, done: 1 }, { key: "regulatory", steps: 3, done: 1, tone: "block" }]} />
        <Row>
          <DocPips pips={[2, 2, 1, 0, 3]} label="3/5" names={["Invoice", "Packing list", "BL", "CoO", "Insurance"]} />
          <div className="w-60">
            <RouteBar pol="INNSA" pod="DEHAM" progress={0.62} />
          </div>
        </Row>
      </Specimen>
      <Specimen title="MoneyText · QuantityText" note={t("catalogue.notes.moneyText")}>
        <Row>
          <MoneyText amount="12450" currency="USD" />
          <MoneyText amount="-3200.5" currency="EUR" />
          <MoneyText amount="-3200.5" currency="EUR" accounting />
          <MoneyText amount="1250000" currency="JPY" />
          <MoneyText amount="18.125" currency="BHD" />
        </Row>
        <Row>
          <MoneyText amount="42504" currency="EUR" base={{ amount: "3800707.68", currency: "INR", rate: "89.42", date: "28 Nov" }} baseInline size="lg" />
          <MoneyText amount="1843000" currency="USD" compact size="xl" />
        </Row>
        <Row>
          <MoneyText amount={null} currency="USD" />
          <MoneyText amount="900" currency="USD" hidden />
        </Row>
        <Row>
          <QuantityText value="18.4" unit="TNE" digits={3} />
          <QuantityText value="80" unit="XDR" />
          <QuantityText value="1" unit="XPX" />
          <QuantityText value="33.2" unit="MTQ" />
          <QuantityText value="2400" unit="H87" />
        </Row>
      </Specimen>
      <Specimen title="Countdown" note={t("catalogue.notes.countdown")}>
        <Row>
          <Countdown to={ahead(80)} />
          <Countdown to={ahead(30)} placeTimeZone="Asia/Kolkata" placeLabel="Mundra" />
          <Countdown to={ahead(4.2)} variant="clock" />
          <Countdown to={ago(5)} />
        </Row>
      </Specimen>
      <Specimen title="RefChip · PartyChip · Flag · Avatar">
        <Row>
          <RefChip value="EXP-0418" href="#display" />
          <RefChip value="MSCU 123456-7" />
          <RefChip value="SB 7338701" size="sm" />
        </Row>
        <Row>
          <PartyChip name="Demo Rheinfeld Chemie" country="DE" role="Customer" href="#display" />
          <PartyChip name="Demo Noor Al Khaleej" country="AE" role="Consignee" outside />
          <PartyChip name="Vale Verde" country="BR" size="sm" />
        </Row>
        <Row>
          {["IN", "DE", "AE", "BR", "KE", "VN", "US", "JP", "CL", "SA"].map((c) => (
            <Flag key={c} country={c} size={20} title={c} />
          ))}
        </Row>
        <Row>
          <Avatar name="Priya Kapoor" size="lg" />
          <Avatar name="Daniel Okafor" size="md" />
          <Avatar name="Omar Haddad" size="sm" outside />
          <AvatarGroup names={["Priya Kapoor", "Arjun Mehta", "Sofia Romero", "Daniel Okafor", "Lena Fischer", "Karim Nasser"]} max={4} />
          <PersonChip name="Sofia Romero" detail="Operations" />
        </Row>
      </Specimen>
      <Specimen title="KeyValueList" note={t("catalogue.notes.kv")}>
        <KeyValueList
          items={[
            { key: "buyer", label: "Buyer", value: <PartyChip name="Demo Rheinfeld Chemie" country="DE" size="sm" /> },
            { key: "inco", label: "Incoterm", value: "CIF Hamburg" },
            { key: "bl", label: "BL number", value: "MEDU8812345", mono: true },
            { key: "lc", label: "LC number", value: null },
            { key: "margin", label: "Margin", value: "18.2%", hidden: true },
            { key: "value", label: "Order value", value: <MoneyText amount="42504" currency="EUR" /> },
          ]}
        />
        <KeyValueList layout="rows" items={[{ key: "a", label: "Containers", value: "1 × 20' FCL" }, { key: "b", label: "Net weight", value: <QuantityText value="18400" unit="KGM" /> }]} />
      </Specimen>
      <Specimen title="Timeline">
        <Timeline
          events={[
            { id: "1", at: ago(0.4), title: "BL draft received from Azure Line", actor: "Read by AI from email", ai: true },
            { id: "2", at: ago(3), title: "Gate-in at Nhava Sheva", body: "Container MSCU 123456-7, seal 0042117", tone: "ok", icon: <IconShip size={12} /> },
            { id: "3", at: ago(26), title: "Invoice INV-26-0091 sent", actor: "Priya Kapoor", icon: <IconMail size={12} /> },
            { id: "4", at: ago(52), title: "Packing list finalised", actor: "Sofia Romero", icon: <IconDoc size={12} /> },
          ]}
        />
      </Specimen>
      <Specimen title="DiffView" note={t("catalogue.notes.diff")}>
        <DiffView
          changes={[
            { field: "pod", label: "Port of discharge", before: "Rotterdam (NLRTM)", after: "Hamburg (DEHAM)" },
            { field: "qty", label: "Quantity", before: "18.000 MT", after: "18.400 MT" },
            { field: "lc", label: "LC number", before: "", after: "LC-0021", mono: true },
          ]}
        />
      </Specimen>
      <Specimen title="Stat" wide className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Receivables due" value="$1.84M" delta={{ value: "12%", direction: "up", good: false, period: "vs last month" }} trend={[12, 14, 13, 15, 17, 16, 18, 19, 18, 20, 22, 21]} />
        <Stat label="Shipments in transit" value="37" delta={{ value: "4", direction: "up", good: true, period: "this week" }} trend={[22, 24, 25, 27, 26, 29, 30, 31, 33, 34, 36, 37]} />
        <Stat label="Docs ready" value="84%" delta={{ value: "0", direction: "flat" }} hint="On 41 shipments" />
        <Stat label="Loading…" value="" loading />
      </Specimen>
      <Specimen title="Ring · Skeleton">
        <Row>
          <Ring pct={84} label="84% of documents ready" />
          <Ring pct={45} label="45% collected" tone="warn" size={56} />
          <Ring pct={100} label="All checks passed" tone="ok" size={56}>
            <IconCheck size={18} className="text-ok" />
          </Ring>
        </Row>
        <Card className="flex items-center gap-3 p-4">
          <Skeleton className="size-9" rounded="full" />
          <div className="flex-1">
            <SkeletonText lines={2} />
          </div>
        </Card>
      </Specimen>
      <Specimen title="EmptyState · ErrorState · missing values">
        <EmptyState drawing="ship" title="No shipments yet" action={<Button variant="primary">New shipment</Button>} compact>
          Create one from a confirmed order, or import your open shipments from Excel.
        </EmptyState>
        <ErrorState error={new Error("The server didn’t answer. Check your connection and try again.")} onRetry={() => {}} />
        <Row>
          <NotStated />
          <HiddenForRole />
        </Row>
      </Specimen>
      <Specimen title="Callout · Banner" wide>
        <Callout tone="info" title="Rates refresh at 18:00 IST">
          Base-currency amounts use today’s reference rate until then.
        </Callout>
        <Callout tone="warn" title="Cut-off in 30 hours" action={<Button size="sm">Book trucking</Button>}>
          The container isn’t gated in yet at Mundra.
        </Callout>
        <Callout tone="block" title="Shipping bill rejected">
          Customs flagged the HS code on line 2. Correct it and resubmit.
        </Callout>
        <Callout tone="ok">All 5 documents match the order.</Callout>
        <Banner tone="warn" onDismiss={() => {}} action={<Button size="sm" variant="secondary">Reconnect</Button>}>
          You’re offline. Changes are saved on this device and sync when you’re back.
        </Banner>
      </Specimen>
    </Section>
  );
}
