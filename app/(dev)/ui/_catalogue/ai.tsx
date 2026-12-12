"use client";

import { useState } from "react";
import { AiActivityItem, AiLabel, AiMark, ApprovalCard, AutonomyBadge, Confidence, DraftWithAiButton, EvidenceLink, ExplainPopover, SuggestionField, type AiSuggestion } from "@/components/ai";
import { Button, KeyValueList, PortPicker, TextInput, useToast } from "@/components/ui";
import { useUiT } from "@/components/ui/i18n";
import { Row, Section, Specimen } from "./frame";

const H = 3_600_000;
const ago = (h: number) => new Date(Date.now() - h * H).toISOString();

const EVIDENCE = { document_id: "doc_rfq_rheinfeld", page: 1, bbox: [0.12, 0.41, 0.58, 0.45] as [number, number, number, number], quote: "please quote CIF Hamburg, delivery in January", source_label: "RFQ email, 28 Nov" };

const POD: AiSuggestion = { value: "DEHAM", display: "Hamburg (DEHAM)", confidence: 0.96, evidence: [EVIDENCE], reasoning: "The buyer asked for CIF Hamburg in the second paragraph of the enquiry.", provenance: { model: "eximflow-extract", prompt_version: "rfq@7", run_id: "run_8f21c4" } };
const CONTACT: AiSuggestion = { value: "k.vogel@rheinfeld.example", confidence: 0.78, evidence: [{ document_id: "msg_rfq", source_label: "Email signature", quote: "Katrin Vogel · Head of Purchasing" }], reasoning: "Taken from the signature of the latest email; the CRM has a different address. Check this." };

export function AiSection() {
  const t = useUiT();
  const toast = useToast();
  const [form, setForm] = useState<Record<string, string>>({ buyer_id: "", incoterm: "", pod: "", quantity: "", currency: "USD", valid_until: "" });
  const [pod, setPod] = useState("");
  const [email, setEmail] = useState("");
  const [port, setPort] = useState("");
  return (
    <Section id="ai" title={t("catalogue.groups.ai")} description={t("catalogue.desc.ai")}>
      <Specimen title="AiMark · AiLabel · Confidence">
        <Row>
          <AiMark size={12} />
          <AiMark size={16} />
          <AiMark size={20} title="AI" />
          <AiLabel />
          <AiLabel>Suggested by AI</AiLabel>
          <AiLabel>Read by AI</AiLabel>
        </Row>
        <Row>
          <Confidence value={0.97} />
          <Confidence value={0.82} />
          <Confidence value={0.91} bar />
          <Confidence value={0.64} bar />
        </Row>
      </Specimen>
      <Specimen title="EvidenceLink · ExplainPopover">
        <EvidenceLink evidence={EVIDENCE} onOpen={() => toast("Opens the RFQ at page 1 with the quote highlighted", { tone: "info" })} />
        <EvidenceLink evidence={{ document_id: "msg_wa_88", source_label: "WhatsApp from Omar Haddad", quote: "Payment will reach by Friday" }} onOpen={() => toast("Opens the message with the quote highlighted", { tone: "info" })} />
        <Row>
          <span className="text-[13px] text-ink-2">Port of discharge: Hamburg</span>
          <ExplainPopover explanation={{ reasoning: POD.reasoning, confidence: POD.confidence, evidence: POD.evidence, provenance: POD.provenance }} />
        </Row>
      </Specimen>
      <Specimen title="SuggestionField" note={t("catalogue.notes.suggestion")}>
        <SuggestionField label="Port of discharge" value={pod} onChange={setPod} suggestion={POD} mono onAccept={() => toast("Accepted. Save the form to keep it.", { tone: "info" })} />
        <SuggestionField label="Buyer email" value={email || "purchasing@rheinfeld.example"} onChange={setEmail} suggestion={CONTACT} />
        <SuggestionField label="Port (picker)" value={port} onChange={setPort} suggestion={POD} render={(p) => <PortPicker id={p.id} value={port} onChange={setPort} invalid={p.invalid} />} />
        <SuggestionField label="With AI off" value="" onChange={() => {}} suggestion={null} placeholder="A plain input" />
      </Specimen>
      <Specimen title="DraftWithAiButton · review" note={t("catalogue.notes.draft")}>
        <Row>
          <DraftWithAiButton formKind="quotation" current={form} currentDisplay={{ currency: "USD" }} onApply={(values) => setForm((f) => ({ ...f, ...values }))} />
          <Button variant="ghost" size="sm" onClick={() => setForm({ buyer_id: "", incoterm: "", pod: "", quantity: "", currency: "USD", valid_until: "" })}>
            Reset form
          </Button>
        </Row>
        <div className="grid grid-cols-2 gap-3">
          {Object.entries(form).map(([k, v]) => (
            <TextInput key={k} label={k} value={v} onChange={(x) => setForm((f) => ({ ...f, [k]: x }))} />
          ))}
        </div>
      </Specimen>
      <Specimen title="ApprovalCard" note={t("catalogue.notes.approval")} wide className="grid gap-4 lg:grid-cols-2">
        <ApprovalCard
          title="Send payment reminder for INV-26-0091"
          source="Collections desk"
          recipient={{ name: "Demo Rheinfeld Chemie", country: "DE", channel: "Email", detail: "Katrin Vogel" }}
          amount={{ amount: "29752.80", currency: "EUR" }}
          why="70% balance is 6 days past due. The buyer promised payment by 28 Nov in their last email."
          policy={{ level: "always_ask" }}
          confidence={0.93}
          evidence={[{ document_id: "msg_promise", source_label: "Email from Katrin Vogel, 21 Nov", quote: "We will release the balance by 28 November." }]}
          preview="Dear Katrin, a gentle reminder that the balance of EUR 29,752.80 on INV-26-0091 was due on 26 November…"
          undoSeconds={10}
          onApprove={() => new Promise((r) => setTimeout(r, 500))}
          onEdit={() => toast("Opens the email editor")}
          onReject={() => {}}
        />
        <ApprovalCard
          title="Pay freight invoice to Azure Line"
          source="Logistics desk"
          recipient={{ name: "Azure Line Shipping", country: "DK", channel: "Bank transfer" }}
          amount={{ amount: "1850", currency: "USD" }}
          why="Freight for EXP-0418, matched to the booking and the BL draft."
          risks={[{ key: "bank_change" }, { key: "above_limit" }]}
          policy={{ level: "never" }}
          approveLabel="Approve payment"
          onApprove={() => {}}
          onReject={() => {}}
        />
      </Specimen>
      <Specimen title="AiActivityItem · AutonomyBadge">
        <div className="divide-y divide-hairline">
          <AiActivityItem item={{ id: "1", kind: "read", source: "Document reading", text: "Read the BL draft from Azure Line and filled 14 fields", at: ago(0.3), confidence: 0.94, outcome: "approved", by: "Sofia" }} />
          <AiActivityItem item={{ id: "2", kind: "proposed", source: "Logistics desk", text: "Proposed moving the cut-off reminder to 06:00 IST", at: ago(2), outcome: "pending", reasoning: "Trucking from the factory takes 9 hours; the current reminder leaves 4." }} />
          <AiActivityItem item={{ id: "3", kind: "drafted", source: "Collections desk", text: "Drafted a reminder to Demo Noor Al Khaleej", at: ago(20), outcome: "rejected", by: "Priya" }} />
        </div>
        <Row>
          <AutonomyBadge level="always_ask" withHint />
          <AutonomyBadge level="ask_if_unsure" withHint />
          <AutonomyBadge level="act_then_tell" withHint />
          <AutonomyBadge level="never" withHint />
        </Row>
        <KeyValueList layout="rows" items={[{ key: "a", label: "First contact with a new recipient", value: <AutonomyBadge level="never" /> }]} />
      </Specimen>
    </Section>
  );
}
