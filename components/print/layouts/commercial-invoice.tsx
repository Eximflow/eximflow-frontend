"use client";

// PRN-04 Commercial invoice
import { BankBlock, Cell, Declarations, Grid, KV, PartyBody, SignatureBlock } from "../blocks";
import { commercialTotals, DocHead, incotermText, makeLayout, pad, refCells, tradeTable, tradeTotals, transportCells } from "./shared";

export const CommercialInvoice = makeLayout<"commercial-invoice">((d, ctx) => {
  const totals = commercialTotals(d);
  const tail = [
    tradeTotals(d, totals, ctx, {
      aside: (
        <div className="pr-grid pr-grid-3" style={{ marginTop: "3mm" }}>
          <Cell label={ctx.t("doc.label.packages")}>
            <KV>{d.packages}</KV>
          </Cell>
          <Cell label={ctx.t("doc.label.netWeight")}>
            <KV>
              <span className="pr-num">{ctx.kg(d.netKg)} {ctx.t("doc.unit.kg")}</span>
            </KV>
          </Cell>
          <Cell label={ctx.t("doc.label.grossWeight")}>
            <KV>
              <span className="pr-num">{ctx.kg(d.grossKg)} {ctx.t("doc.unit.kg")}</span>
            </KV>
          </Cell>
        </div>
      ),
    }),
  ];
  if (d.marks)
    tail.push(
      <Grid key="marks" cols={1}>
        <Cell label={ctx.t("doc.label.marks")}>
          <div className="pr-pre pr-mono pr-small">{d.marks}</div>
        </Cell>
      </Grid>,
    );
  if (d.bank) tail.push(<BankBlock key="bank" bank={d.bank} ctx={ctx} />);
  if (d.declarations.length) tail.push(<Declarations key="decl" items={d.declarations} ctx={ctx} />);
  tail.push(<SignatureBlock key="sign" signatory={d.signatory} issuer={d.issuer} ctx={ctx} />);
  return {
    title: ctx.t("kinds.commercial-invoice"),
    number: d.number,
    head: (
      <>
        <DocHead d={d} ctx={ctx} />
        <Grid cols={3}>
          <Cell label={ctx.t("doc.label.buyer")}>
            <PartyBody party={d.party} ctx={ctx} />
          </Cell>
          <Cell label={ctx.t("doc.label.consignee")}>
            <PartyBody party={d.consignee} ctx={ctx} />
          </Cell>
          <Cell label={ctx.t("doc.label.notify")}>{d.notify ? <PartyBody party={d.notify} ctx={ctx} /> : <KV>{ctx.t("doc.label.sameAsConsignee")}</KV>}</Cell>
        </Grid>
        <Grid cols={4}>
          {pad(
            [
              <Cell key="inc" label={ctx.t("doc.label.incoterm")}>
                <KV>{incotermText(d)}</KV>
              </Cell>,
              <Cell key="pay" label={ctx.t("doc.label.payment")}>
                <KV>{d.paymentTerms}</KV>
              </Cell>,
              <Cell key="coo" label={ctx.t("doc.label.countryOfOrigin")}>
                <KV>{ctx.country(d.countryOfOrigin)}</KV>
              </Cell>,
              <Cell key="cod" label={ctx.t("doc.label.countryOfDestination")}>
                <KV>{ctx.country(d.countryOfDestination)}</KV>
              </Cell>,
              ...(transportCells(d.transport, ctx, ["pol", "pod", "vessel", "bl"]) ?? []),
              ...refCells(d.references, ctx),
            ],
            4,
          )}
        </Grid>
      </>
    ),
    table: tradeTable(d, totals, ctx, { hs: true, origin: false }),
    tail,
  };
}, "CommercialInvoice");
