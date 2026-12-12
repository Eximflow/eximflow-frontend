"use client";

import { useState } from "react";
import { Button, ConfirmDialog, ContextMenu, Dialog, DialogBody, Drawer, DropdownMenu, IconButton, KeyValueList, MoneyText, PartyChip, Popover, TextInput, Tooltip, useToast } from "@/components/ui";
import { IconCopy, IconDownload, IconEdit, IconExternal, IconMore, IconTrash } from "@/components/ui/icons";
import { useUiT } from "@/components/ui/i18n";
import { Row, Section, Specimen } from "./frame";

export function OverlaysSection() {
  const t = useUiT();
  const toast = useToast();
  const [dialog, setDialog] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [destroy, setDestroy] = useState(false);
  const [drawer, setDrawer] = useState<"sm" | "md" | "lg" | null>(null);
  const [name, setName] = useState("Demo Rheinfeld Chemie GmbH");
  const [archived, setArchived] = useState(false);
  const [checks, setChecks] = useState({ hs: true, weight: false });
  return (
    <Section id="overlays" title={t("catalogue.groups.overlays")} description={t("catalogue.desc.overlays")}>
      <Specimen title="Dialog · ConfirmDialog" note={t("catalogue.notes.dialog")}>
        <Row>
          <Button onClick={() => setDialog(true)}>Edit party</Button>
          <Button variant="danger" onClick={() => setConfirm(true)}>
            Archive party
          </Button>
          <Button variant="dangerSolid" onClick={() => setDestroy(true)}>
            Delete workspace data
          </Button>
        </Row>
        {archived && <span className="text-[12.5px] text-ink-4">Archived. Restore from the party’s History.</span>}
        <Dialog
          open={dialog}
          onClose={() => setDialog(false)}
          title="Edit party"
          description="Changes are recorded in History."
          footer={
            <>
              <Button variant="secondary" onClick={() => setDialog(false)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  setDialog(false);
                  toast(`Saved ${name}`);
                }}
              >
                Save party
              </Button>
            </>
          }
        >
          <DialogBody className="flex flex-col gap-4">
            <TextInput label="Legal name" value={name} onChange={setName} required />
            <TextInput label="Website" value="" onChange={() => {}} optional placeholder="rheinfeld.example" />
            <div>
              <Button variant="secondary" onClick={() => toast("VAT number looks valid", { tone: "info" })}>
                Check VAT number
              </Button>
            </div>
          </DialogBody>
        </Dialog>
        <ConfirmDialog
          open={confirm}
          onClose={() => setConfirm(false)}
          onConfirm={async () => {
            await new Promise((r) => setTimeout(r, 600));
            setConfirm(false);
            setArchived(true);
            toast("Archived Demo Rheinfeld Chemie", { undo: () => setArchived(false) });
          }}
          title="Archive Demo Rheinfeld Chemie?"
          confirmLabel="Archive party"
          tone="danger"
        >
          It leaves lists and pickers. Its 14 shipments and invoices stay as they are.
        </ConfirmDialog>
        <ConfirmDialog open={destroy} onClose={() => setDestroy(false)} onConfirm={() => setDestroy(false)} title="Delete all imported rows?" confirmLabel="Delete 1,204 rows" tone="danger" typeToConfirm="IMP-0042">
          This can’t be undone. Type the import reference to confirm.
        </ConfirmDialog>
      </Specimen>
      <Specimen title="Drawer" note="480 · 720 · 960 → full screen on phones">
        <Row>
          <Button onClick={() => setDrawer("sm")}>Preview (480)</Button>
          <Button onClick={() => setDrawer("md")}>Record (720)</Button>
          <Button onClick={() => setDrawer("lg")}>Review (960)</Button>
        </Row>
        <Drawer
          open={drawer !== null}
          onClose={() => setDrawer(null)}
          size={drawer ?? "sm"}
          title="EXP-0418 · Demo Rheinfeld Chemie"
          description="CIF Hamburg · 1 × 20' FCL"
          actions={<IconButton label="Open full page" icon={<IconExternal size={14} />} />}
          footer={
            <>
              <Button variant="secondary" onClick={() => setDrawer(null)}>
                Close
              </Button>
              <Button variant="primary" onClick={() => setDrawer(null)}>
                Approve documents
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-5 p-5">
            <KeyValueList
              items={[
                { key: "b", label: "Buyer", value: <PartyChip name="Demo Rheinfeld Chemie" country="DE" size="sm" /> },
                { key: "v", label: "Value", value: <MoneyText amount="42504" currency="EUR" /> },
                { key: "p", label: "Ports", value: "INNSA → DEHAM" },
                { key: "e", label: "ETD", value: "4 Dec 2026" },
              ]}
            />
            <p className="m-0 text-[13px] leading-5 text-ink-3">Drawers keep the list behind them. Esc closes; focus returns to the button that opened it.</p>
          </div>
        </Drawer>
      </Specimen>
      <Specimen title="Popover · Tooltip">
        <Row>
          <Popover trigger={<Button>Filter by checks</Button>} label="Checks">
            <div className="flex w-56 flex-col gap-2 text-[13px]">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={checks.hs} onChange={(e) => setChecks((c) => ({ ...c, hs: e.target.checked }))} /> HS code matches
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={checks.weight} onChange={(e) => setChecks((c) => ({ ...c, weight: e.target.checked }))} /> Weights match
              </label>
            </div>
          </Popover>
          <Tooltip content="Copy the reference" shortcut="mod+c">
            <Button icon={<IconCopy size={13} />}>Hover or focus me</Button>
          </Tooltip>
        </Row>
      </Specimen>
      <Specimen title="DropdownMenu · ContextMenu" note={t("catalogue.notes.menus")}>
        <Row>
          <DropdownMenu
            trigger={<IconButton label="More actions" icon={<IconMore size={16} />} variant="secondary" noTooltip />}
            items={[
              { key: "h", kind: "label", label: "Shipment" },
              { key: "e", label: "Edit", icon: <IconEdit size={13} />, shortcut: "e", onSelect: () => toast("Edit") },
              { key: "d", label: "Download documents", icon: <IconDownload size={13} />, onSelect: () => toast("Preparing ZIP") },
              { key: "m", label: "Move to", items: [{ key: "1", label: "Planning" }, { key: "2", label: "Pre-shipment" }, { key: "3", label: "On hold" }] },
              { key: "c", kind: "check", label: "Watch this shipment", checked: true, onCheckedChange: () => {} },
              { key: "s", kind: "separator" },
              { key: "a", label: "Archive", icon: <IconTrash size={13} />, tone: "danger", onSelect: () => setConfirm(true) },
            ]}
          />
        </Row>
        <ContextMenu
          items={[
            { key: "o", label: "Open", onSelect: () => toast("Open") },
            { key: "c", label: "Copy reference", icon: <IconCopy size={13} />, shortcut: "mod+c", onSelect: () => toast("Copied EXP-0418") },
            { key: "s", kind: "separator" },
            { key: "a", label: "Archive", tone: "danger", icon: <IconTrash size={13} />, onSelect: () => setConfirm(true) },
          ]}
        >
          <div tabIndex={0} className="flex h-20 items-center justify-center rounded-control border border-dashed border-ink-6 text-[13px] text-ink-4">
            Right-click, long-press or Shift+F10 here
          </div>
        </ContextMenu>
      </Specimen>
      <Specimen title="Toast" note={t("catalogue.notes.toast")}>
        <Row>
          <Button onClick={() => toast("Sent for you")}>Success</Button>
          <Button onClick={() => toast("Archived 3 parties", { undo: () => toast("Restored 3 parties", { tone: "info" }) })}>With undo</Button>
          <Button onClick={() => toast("Couldn’t send the reminder", { tone: "block", description: "The buyer’s mailbox rejected it. Check the address.", action: { label: "Open party", onClick: () => {} } })}>Error</Button>
          <Button onClick={() => toast("Exchange rates updated", { tone: "info" })}>Info</Button>
        </Row>
      </Specimen>
    </Section>
  );
}
