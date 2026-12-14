import { DemoRecord } from "@/components/reports/demo-record";
import { notFound } from "next/navigation";
import { ShipmentRecord } from "@/components/shipments/record/shipment-record";
import { PreloadNamespaces } from "@/lib/i18n";
import { isShipmentKey, normaliseRef } from "./ref";

/** #133: the record frame and its plan tab (NextStepsPanel → "ai") load these together on a client navigation. */
const RECORD_NAMESPACES = ["shipments", "ai"] as const;

/**
 * SHP-03 Shipment file: the record frame (header, status tracks, tab bar, rail, dialogs) around every tab.
 * Malformed keys are rejected here, above this segment's loading.tsx, so the 404 is a real one.
 */
export default async function ShipmentLayout(props: LayoutProps<"/shipments/[id]">) {
  const { id } = await props.params;
  if (!isShipmentKey(id)) notFound();
  return (
    <>
      <PreloadNamespaces namespaces={RECORD_NAMESPACES} />
      <DemoRecord report="shipment-register" id={id}>
        <ShipmentRecord routeKey={normaliseRef(id)}>{props.children}</ShipmentRecord>
      </DemoRecord>
    </>
  );
}
