"use client";

// BM-117 Destination requirements on the compliance tab: references to record, registrations a party must hold and
// statements that will print, grouped by kind. The documents the destination asks for stay on the Documents tab.
import { useState, type FormEvent } from "react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { Button, IconCheck, Pill, TextInput, useToast } from "@/components/ui";
import { useErrorText } from "@/lib/i18n/errors";
import { isApiError } from "@/lib/api/core/errors";
import { relatedHref, useShipmentRequirements, type RequiredDocument } from "@/lib/api/shipments";
import { blockingStage, destinationCount, destinationGroups, registrationHeld, useRecordReference } from "@/lib/api/shipments/requirements-reference";
import { looseT, useShipT } from "../i18n";
import { useShipmentRecord } from "../record/context";
import { Section, SectionState } from "../tabs/section";

export function DestinationRequirements() {
  const t = useShipT();
  const ctx = useShipmentRecord();
  const q = useShipmentRequirements(ctx.id);
  const groups = destinationGroups(q.data?.documents ?? []);
  const total = destinationCount(groups);
  const empty = !q.isLoading && !q.error && total === 0;

  return (
    <Section className="lg:col-span-2" title={t("compliance.dest.title")} count={total || undefined} description={t("compliance.dest.description")} id="destination-requirements">
      <div data-testid="destination-requirements">
        <SectionState loading={q.isLoading} error={q.error} onRetry={() => q.refetch()} />
        {empty && <p className="m-0 text-[13px] text-ink-4">{t("compliance.dest.empty")}</p>}
        <div className="flex flex-col gap-5">
          {groups.reference.length > 0 && (
            <Group title={t("compliance.dest.references")}>
              {groups.reference.map((d) => (
                <ReferenceRow key={d.document_type_code} row={d} />
              ))}
            </Group>
          )}
          {groups.registration.length > 0 && (
            <Group title={t("compliance.dest.registrations")}>
              {groups.registration.map((d) => (
                <RegistrationRow key={d.document_type_code} row={d} />
              ))}
            </Group>
          )}
          {groups.statement.length > 0 && (
            <Group title={t("compliance.dest.statements")}>
              {groups.statement.map((d) => (
                <StatementRow key={d.document_type_code} row={d} />
              ))}
            </Group>
          )}
        </div>
      </div>
    </Section>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="m-0 mb-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-4">{title}</h3>
      <ul className="m-0 flex list-none flex-col divide-y divide-hairline p-0">{children}</ul>
    </div>
  );
}

/** The row's meta line: who provides it, where the rule comes from and the stage it blocks. */
function Meta({ row }: { row: RequiredDocument }) {
  const t = useShipT();
  const l = looseT(t);
  const stage = blockingStage(row);
  return (
    <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink-4">
      <span>{l(`documents.provider.${row.provider}`, row.provider)}</span>
      {row.sources.length > 0 && <span>{t("compliance.dest.source", { source: row.sources.join(", ") })}</span>}
      {stage && <span className="font-medium text-block-ink">{t("compliance.dest.blocks", { stage: l(`compliance.dest.stage.${stage}`, stage) })}</span>}
      {row.fact_status === "to_verify" && (
        <Pill tone="warn" className="font-medium" >
          {t("compliance.dest.verify")}
        </Pill>
      )}
    </div>
  );
}

function RowShell({ row, status, tone, children }: { row: RequiredDocument; status: string; tone: "ok" | "warn" | "neutral"; children?: React.ReactNode }) {
  return (
    <li className="py-3" data-requirement={row.document_type_code}>
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="min-w-0">
          <div className="text-[13.5px] font-medium text-ink">{row.name}</div>
          <Meta row={row} />
          {row.fact_status === "to_verify" && row.fact_verify && <p className="m-0 mt-1 text-[12px] text-warn-ink">{row.fact_verify}</p>}
        </div>
        <Pill tone={tone} icon={tone === "ok" ? <IconCheck size={11} /> : undefined}>
          {status}
        </Pill>
      </div>
      {children}
    </li>
  );
}

function ReferenceRow({ row }: { row: RequiredDocument }) {
  const t = useShipT();
  const ctx = useShipmentRecord();
  const toast = useToast();
  const errorText = useErrorText();
  const record = useRecordReference(ctx.id);
  const [value, setValue] = useState("");
  const recorded = !!row.reference_value;
  const label = row.reference_label ?? row.name;
  const error = record.error ? (isApiError(record.error) && record.error.status === 422 ? record.error.message : errorText(record.error)) : undefined;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!value.trim() || record.isPending) return;
    record.mutate(
      { code: row.document_type_code, value },
      {
        onSuccess: () => {
          setValue("");
          toast(t("compliance.dest.recorded", { label }), { tone: "ok" });
        },
      },
    );
  }

  return (
    <RowShell row={row} status={recorded ? t("compliance.dest.statusRecorded") : t("compliance.dest.statusNotRecorded")} tone={recorded ? "ok" : "warn"}>
      {recorded ? (
        <p className="m-0 mt-2 text-[13px] text-ink-2">
          {label}: <span className="mono">{row.reference_value}</span>
        </p>
      ) : ctx.canWrite && !ctx.readOnly ? (
        <form onSubmit={submit} className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-start" noValidate>
          <div className="min-w-0 sm:w-72">
            <TextInput label={label} labelHidden mono placeholder={label} value={value} onChange={(v) => {
                if (record.error) record.reset();
                setValue(v);
              }} error={error} invalid={!!error} autoComplete="off" />
          </div>
          <Button type="submit" variant="secondary" loading={record.isPending} disabled={!value.trim()}>
            {t("compliance.dest.enter")}
          </Button>
        </form>
      ) : null}
    </RowShell>
  );
}

function RegistrationRow({ row }: { row: RequiredDocument }) {
  const t = useShipT();
  const ctx = useShipmentRecord();
  const held = registrationHeld(row);
  // Our own registrations live in settings; a buyer's or supplier's is kept on that party's record.
  const own = row.provider === "us";
  const d = ctx.detail;
  const partyId = { buyer: d.customer_id, supplier: d.shipper_id, broker: d.cha_id, forwarder: d.forwarder_id }[row.provider as string] ?? null;
  const href = own ? "/settings/registrations" : partyId ? `${relatedHref.party(partyId)}/files` : null;
  return (
    <RowShell row={row} status={held ? t("compliance.dest.held") : t("compliance.dest.missing")} tone={held ? "ok" : "warn"}>
      {href && (
        <Link href={href} className={cn("mt-1.5 inline-flex min-h-8 items-center text-[12.5px] text-action hover:underline touch:min-h-11")}>
          {own ? t("compliance.dest.openRegistrations") : t("compliance.dest.openKyc")}
        </Link>
      )}
    </RowShell>
  );
}

function StatementRow({ row }: { row: RequiredDocument }) {
  const t = useShipT();
  if (row.status === "waived") {
    return <RowShell row={row} status={t("docStatus.waived")} tone="neutral">{null}</RowShell>;
  }
  return (
    <RowShell row={row} status={t("compliance.dest.willPrint")} tone="neutral">
      {row.statement_text && <blockquote className="m-0 mt-2 border-s-2 border-line ps-3 text-[13px] italic text-ink-2">{row.statement_text}</blockquote>}
    </RowShell>
  );
}
