"use client";

// PRN-11 Shipment advice
import { Cell, Grid, KV, Section, SignatureBlock, Statement, addressLines } from "../blocks";
import { DocHead, makeLayout, Num, transportCells } from "./shared";

export const ShipmentAdvice = makeLayout<"shipment-advice">((d, ctx) => ({
  title: ctx.t("kinds.shipment-advice"),
  number: d.number,
  head: (
    <>
      <DocHead d={d} ctx={ctx} />
      <div className="pr-block pr-letter-to">
        <span className="pr-cap">{ctx.t("doc.letter.to")}</span>
        <div className="pr-strong">{d.to.name}</div>
        {addressLines(d.to.address, ctx).map((l, i) => (
          <div key={i}>{l}</div>
        ))}
        {d.to.contact?.name && <div>{ctx.t("doc.letter.attn", { name: d.to.contact.name })}</div>}
      </div>
      <div className="pr-block pr-letter-subject">
        {ctx.t(d.audience === "insurer" ? "doc.advice.subjectInsurer" : "doc.advice.subject", { invoice: d.invoiceRef, policy: d.policyRef ?? "" })}
      </div>
      <Statement>
        <p>{ctx.t(d.audience === "insurer" ? "doc.advice.bodyInsurer" : "doc.advice.body", { invoice: d.invoiceRef, lc: d.lcRef ?? "", policy: d.policyRef ?? "" })}</p>
      </Statement>
    </>
  ),
  tail: [
    <Grid key="tr" cols={4}>
      {transportCells(d.transport, ctx, ["vessel", "bl", "pol", "pod", "etd", "eta", "carrier", "final"])}
    </Grid>,
    <Grid key="goods" cols={4}>
      <Cell label={ctx.t("doc.advice.goods")} span={2}>
        <KV>{d.goods}</KV>
      </Cell>
      <Cell label={ctx.t("doc.label.packages")}>
        <KV>{d.packages}</KV>
      </Cell>
      <Cell label={ctx.t("doc.label.grossWeight")}>
        <KV>
          <Num>{ctx.kg(d.grossKg)} {ctx.t("doc.unit.kg")}</Num>
        </KV>
      </Cell>
      <Cell label={ctx.t("doc.advice.invoiceValue")}>
        <KV>
          <Num>
            {ctx.amount(d.value.amount, d.value.currency)} {d.value.currency}
          </Num>
        </KV>
      </Cell>
      <Cell label={ctx.t("doc.ref.commercialInvoice")}>
        <KV mono>{d.invoiceRef}</KV>
      </Cell>
      {d.lcRef || d.policyRef ? (
        <Cell label={ctx.t(d.lcRef ? "doc.ref.lc" : "doc.ref.policy")}>
          <KV mono>{d.lcRef ?? d.policyRef}</KV>
        </Cell>
      ) : (
        <div className="pr-cell" />
      )}
      <div className="pr-cell" />
    </Grid>,
    <Section key="ctr" label={ctx.t("doc.label.containers")}>
      <table className="pr-table">
        <thead>
          <tr>
            <th>{ctx.t("doc.col.container")}</th>
            <th>{ctx.t("doc.col.type")}</th>
            <th>{ctx.t("doc.col.seal")}</th>
            <th className="pr-end">{ctx.t("doc.col.packages")}</th>
            <th className="pr-end">{ctx.t("doc.col.grossKg")}</th>
          </tr>
        </thead>
        <tbody>
          {d.containers.map((c) => (
            <tr key={c.number}>
              <td>
                <span className="pr-mono pr-strong">{c.number}</span>
              </td>
              <td>{c.type}</td>
              <td>
                <span className="pr-mono">{c.seal}</span>
              </td>
              <td className="pr-end">
                <Num>{c.packages}</Num>
              </td>
              <td className="pr-end">
                <Num>{ctx.kg(c.grossKg ?? "0")}</Num>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>,
    <Statement key="close">
      <p>{ctx.t("doc.advice.closing")}</p>
    </Statement>,
    <SignatureBlock key="sign" signatory={d.signatory} issuer={d.issuer} ctx={ctx} />,
  ],
}), "ShipmentAdvice");
