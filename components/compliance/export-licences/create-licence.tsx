"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button, Dialog, CountryPicker, ProductPicker, PartyPicker } from "@/components/ui";
import { ErrorPanel } from "@/components/patterns";
import { useOpMutation } from "@/lib/api/core/hooks";
import type { Schema } from "@/lib/api/core/typed";
import { useDocuments } from "@/lib/api/documents/hooks";
import { useEntities } from "@/lib/api/entities/hooks";
import { useExportRegimes } from "@/lib/api/export-controls/regimes";
import { useErrorText } from "@/lib/i18n/errors";
import { useRisk } from "./shared";

const style = "block w-full min-w-0 rounded-md border p-2 text-sm";
const kinds = ["individual", "global", "general"] as const;
export function CreateLicence({close}: {close: () => void}) {
  const t = useRisk();
  const router = useRouter();
  const [linkDocument,setLinkDocument] = useState(false);
  const documents = useDocuments({}, {enabled:linkDocument});
  const entities = useEntities();
  const regimes = useExportRegimes({});
  const errorText = useErrorText();
  const create = useOpMutation("create_export_licence", {invalidate: [["export-licences"]]});
  const [products, setProducts] = useState<{key:string; product_id:string; code:string}[]>([]);
  const [manual,setManual] = useState<{key:string;name:string;country:string}[]>([]);
  const [parties, setParties] = useState<{key:string; party_id:string; name:string; country?:string}[]>([]);
  const [kind,setKind] = useState<Schema<"LicenceKind">>("individual");
  const [error,setError] = useState("");
  const busy = create.isPending;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const get = (key:string) => String(data.get(key) ?? "").trim();
    const split = (key:string, sep=",") => get(key).split(sep).map(x=>x.trim()).filter(Boolean);
    if (get("valid_to") && get("valid_from") > get("valid_to")) return setError(t("exportLicences.datesError"));
    if (products.some(p=>!p.product_id) || parties.some(p=>!p.party_id || !p.name))
      return setError(t("exportLicences.missingLink"));
    if (manual.some(row=>!row.name.trim() || !row.country))
      return setError(t("exportLicences.manualError"));
    setError("");
    try {
      const result = await create.mutateAsync({body:{
        document_id:linkDocument ? get("document_id") : null, entity_id:get("entity_id"), regime:get("regime"), authority:get("authority"), number:get("number"), kind,
        general_name:get("general_name")||null, valid_from:get("valid_from")||null, valid_to:get("valid_to")||null,
        currency:get("currency").toUpperCase()||null, value_cap:get("value_cap")||null,
        quantity_cap:get("quantity_cap")||null, quantity_unit:get("quantity_unit").toUpperCase()||null,
        countries:split("countries").map(c=>c.toUpperCase()), items:[
          ...split("items").map(code=>({code})),
          ...products.map(({product_id,code})=>({product_id,code:code.trim()||null})),
        ],
        end_users:[
          ...split("names","\n").map(name=>({name})),
          ...manual.map(({name,country})=>({name:name.trim(),country})),
          ...parties.map(({party_id,name,country})=>({party_id,name,country})),
        ],
      }});
      close();
      router.push("/compliance/export-licences/"+result.id);
    } catch (e) {setError(errorText(e));}
  }
  const input = (name:string,key:"authority"|"number"|"general"|"validFrom"|"validTo"|"valueCap"|"currency"|"quantityCap"|"unit"|"destinations"|"codes",type="text",required=false) =>
    <label>{t(`exportLicences.${key}`)}<input className={style} name={name} required={required} type={type} step={type==="number"?"any":undefined} min={type==="number"?"0":undefined}/></label>;
  const failed = entities.error ? entities : regimes.error ? regimes : null;
  return <Dialog open title={t("exportLicences.create")} onClose={close} dismissible={!busy}
    footer={<><Button disabled={busy} onClick={close}>{t("exportLicences.statement.cancel")}</Button>
      <Button variant="primary" loading={busy} disabled={(linkDocument && (documents.query.isError || !documents.items.length)) || !!failed || !entities.data || !regimes.data?.length} form="new-export-licence" type="submit">{t("exportLicences.saveLicence")}</Button></>}>
    {failed ? <ErrorPanel error={failed.error} onRetry={()=>void failed.refetch()}/> :
    regimes.data?.length === 0 ? <p role="status">{t("exportLicences.noRegimes")}</p> :
    <form id="new-export-licence" onSubmit={submit}>
      <fieldset disabled={busy} className="grid min-w-0 gap-3 text-sm sm:grid-cols-2">
        <label>{t("exportLicences.holder")}<select className={style} name="entity_id" required defaultValue=""><option value="">—</option>{entities.data?.items.map(e=><option key={e.id} value={e.id}>{e.legal_name}</option>)}</select></label>
        <label>{t("exportLicences.regime")}<select className={style} name="regime" required defaultValue=""><option value="">—</option>{regimes.data?.map(r=><option key={r.code} value={r.code}>{r.code} · {r.name}</option>)}</select></label>
        {input("authority","authority","text",true)}{input("number","number","text",true)}
        <label>{t("exportLicences.kindLabel")}<select className={style} name="kind" value={kind} onChange={e=>setKind(e.target.value as Schema<"LicenceKind">)}>{kinds.map(k=><option key={k} value={k}>{t(`exportLicences.kind.${k}`)}</option>)}</select></label>
        {kind==="general" && input("general_name","general","text",true)}
        {input("valid_from","validFrom","date")}{input("valid_to","validTo","date")}
        {input("value_cap","valueCap","number")}{input("currency","currency")}
        {input("quantity_cap","quantityCap","number")}{input("quantity_unit","unit")}
        <p className="col-span-full">{t("exportLicences.scopeHint")}</p>
        {input("countries","destinations")}{input("items","codes")}
        <label className="col-span-full">{t("exportLicences.names")}<textarea className={style} name="names"/></label>
        {manual.map(row=><div key={row.key} className="col-span-full grid min-w-0 gap-2 rounded-md border p-3">
          <label>{t("exportLicences.manualName")}<input className={style} name="manual_name" value={row.name}
            onChange={e=>{const name=e.target.value;setManual(rows=>rows.map(r=>r.key===row.key?{...r,name}:r))}}/></label>
          <CountryPicker label={t("exportLicences.manualCountry")} value={row.country}
            onChange={country=>setManual(rows=>rows.map(r=>r.key===row.key?{...r,country}:r))}/>
          <Button onClick={()=>setManual(rows=>rows.filter(r=>r.key!==row.key))}>{t("exportLicences.removeLink")}</Button>
        </div>)}
        <Button onClick={()=>setManual([...manual,{key:crypto.randomUUID(),name:"",country:""}])}>{t("exportLicences.addManual")}</Button>
        {products.map(row=><div key={row.key} className="col-span-full grid min-w-0 gap-2 rounded-md border p-3">
          <ProductPicker label={t("exportLicences.linkedProduct")} value={row.product_id}
            onChange={id=>setProducts(rows=>rows.map(r=>r.key===row.key?{...r,product_id:id}:r))}/>
          <label>{t("exportLicences.linkedCode")}<input className={style} value={row.code}
            onChange={e=>setProducts(rows=>rows.map(r=>r.key===row.key?{...r,code:e.target.value}:r))}/></label>
          <Button onClick={()=>setProducts(rows=>rows.filter(r=>r.key!==row.key))}>{t("exportLicences.removeLink")}</Button>
        </div>)}
        {parties.map(row=><div key={row.key} className="col-span-full grid min-w-0 gap-2 rounded-md border p-3">
          <PartyPicker label={t("exportLicences.linkedParty")} allowCreate={false} value={row.party_id}
            onChange={(id,option)=>setParties(rows=>rows.map(r=>r.key===row.key?
              {...r,party_id:id,name:option?.label??"",country:option?.hint}:r))}/>
          <Button onClick={()=>setParties(rows=>rows.filter(r=>r.key!==row.key))}>{t("exportLicences.removeLink")}</Button>
        </div>)}
        <Button onClick={()=>setProducts([...products,{key:crypto.randomUUID(),product_id:"",code:""}])}>{t("exportLicences.addProduct")}</Button>
        <Button onClick={()=>setParties([...parties,{key:crypto.randomUUID(),party_id:"",name:""}])}>{t("exportLicences.addParty")}</Button>
        <label className="col-span-full flex items-center gap-2">
          <input type="checkbox" checked={linkDocument} onChange={e=>setLinkDocument(e.target.checked)}/>
          {t("exportLicences.document")}
        </label>
        {linkDocument && <div className="col-span-full min-w-0">
          {documents.query.isSuccess && !documents.items.length && !documents.hasMore &&
            <p role="status">{t("exportLicences.noDocuments")}</p>}
          <select aria-label={t("exportLicences.document")} className={style} name="document_id" required defaultValue="">
            <option value="">—</option>
            {documents.items.map(doc=><option key={doc.id} value={doc.id}>
              {doc.original_filename} · {doc.doc_number ?? doc.created_at}
            </option>)}
          </select>
          {documents.query.error ? <ErrorPanel error={documents.query.error} onRetry={()=>void documents.query.refetch()}/> :
            documents.hasMore && <Button loading={documents.isLoadingMore} onClick={()=>void documents.loadMore()}>{t("exportLicences.moreDocuments")}</Button>}
        </div>}
      </fieldset>
    </form>}
    {error && <p role="alert" className="text-block-ink">{error}</p>}
  </Dialog>;
}
