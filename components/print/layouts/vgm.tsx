"use client";

// PRN-07 VGM declaration (SOLAS VI/2)
import { Cell, Declarations, Grid, KV, PartyBody, Section, SignatureBlock, Statement } from "../blocks";
import { DocHead, makeLayout, Num, portText } from "./shared";

export const Vgm = makeLayout<"vgm">((d, ctx) => {
  const kg = (v?: string) => (v ? <Num>{ctx.num(v, 0)} {ctx.t("doc.unit.kg")}</Num> : "—");
  return {
    title: ctx.t("kinds.vgm"),
    number: d.number,
    head: (
      <>
        <DocHead d={d} ctx={ctx} subtitle={ctx.t("doc.vgm.subtitle")} />
        <Grid cols={3}>
          <Cell label={ctx.t("doc.label.shipper")} span={2}>
            <PartyBody party={d.shipper} ctx={ctx} />
          </Cell>
          <Cell label={ctx.t("doc.vgm.method")}>
            <KV>{ctx.t(`doc.vgm.method${d.method}`)}</KV>
            <div className="pr-small pr-muted">{ctx.t(`doc.vgm.method${d.method}Detail`)}</div>
          </Cell>
          <Cell label={ctx.t("doc.label.booking")}>
            <KV mono>{d.bookingNumber}</KV>
          </Cell>
          <Cell label={ctx.t("doc.label.vessel")}>
            <KV>
              {d.vessel} / {d.voyage}
            </KV>
          </Cell>
          <Cell label={ctx.t("doc.label.pol")}>
            <KV>{portText(d.pol)}</KV>
          </Cell>
        </Grid>
      </>
    ),
    table: {
      columns: [
        { key: "ctr", label: ctx.t("doc.col.container"), width: 18 },
        { key: "type", label: ctx.t("doc.col.type"), width: 9 },
        { key: "seal", label: ctx.t("doc.col.seal"), width: 14 },
        { key: "cargo", label: ctx.t("doc.vgm.cargo"), width: 15, align: "end" },
        { key: "tare", label: ctx.t("doc.vgm.tare"), width: 13, align: "end" },
        { key: "vgm", label: ctx.t("doc.vgm.vgm"), width: 16, align: "end" },
        { key: "max", label: ctx.t("doc.vgm.maxGross"), width: 15, align: "end" },
      ],
      rows: d.containers.map((c) => ({
        ctr: <span className="pr-mono pr-strong">{c.number}</span>,
        type: c.type,
        seal: <span className="pr-mono">{c.seal}</span>,
        cargo: kg(c.cargoKg),
        tare: kg(c.tareKg),
        vgm: (
          <span className="pr-strong" data-testid="vgm">
            {kg(c.vgmKg)}
          </span>
        ),
        max: kg(d.maxGrossKg),
      })),
    },
    tail: [
      ...(d.weighbridge
        ? [
            <Section key="wb" label={ctx.t("doc.vgm.weighbridge")}>
              <div className="pr-grid pr-grid-3">
                <Cell label={ctx.t("doc.vgm.station")}>
                  <KV>{d.weighbridge.name}</KV>
                </Cell>
                <Cell label={ctx.t("doc.vgm.certificate")}>
                  <KV mono>{d.weighbridge.certificate}</KV>
                </Cell>
                <Cell label={ctx.t("doc.vgm.weighed")}>
                  <KV>{ctx.date(d.weighbridge.date)}</KV>
                </Cell>
              </div>
            </Section>,
          ]
        : []),
      <Statement key="st">
        <p>{ctx.t("doc.vgm.statement", { company: d.shipper.name })}</p>
      </Statement>,
      ...(d.declarations.length ? [<Declarations key="decl" items={d.declarations} ctx={ctx} />] : []),
      <SignatureBlock key="sign" signatory={d.signatory} issuer={d.issuer} ctx={ctx} label={ctx.t("doc.vgm.signatory")} />,
    ],
  };
}, "Vgm");
