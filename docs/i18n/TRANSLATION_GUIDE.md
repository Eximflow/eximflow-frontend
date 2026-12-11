# Translation guide

How EximFlow's web app is translated: for the translation tickets (three per locale) and anyone reviewing them. English (`messages/en/<namespace>.json`) is the source of truth for keys and meaning; every other locale falls back to English key by key, so a missing string shows English, never a blank.

Contents: [1. Workflow](#1-workflow) · [2. Tone](#2-tone) · [3. Never translate](#3-never-translate) · [4. Placeholders and plurals (ICU)](#4-placeholders-and-plurals-icu) · [5. Length](#5-length) · [6. Right to left](#6-right-to-left) · [7. Use the authority's own terms](#7-use-the-authoritys-own-terms) · [8. Glossary](#8-glossary)

---

## 1. Workflow

| Locale | Language | Folder | Script face | Used by |
|---|---|---|---|---|
| `zh-Hant` | Traditional Chinese | `messages/zh-Hant/` | Noto Sans TC | Hong Kong, Taiwan, Macau |
| `zh-Hans` | Simplified Chinese | `messages/zh-Hans/` | Noto Sans SC | China, Singapore |
| `ja` | Japanese | `messages/ja/` | Noto Sans JP | Japan |
| `ko` | Korean | `messages/ko/` | Noto Sans KR | Korea |
| `th` | Thai | `messages/th/` | Noto Sans Thai | Thailand |
| `vi` | Vietnamese | `messages/vi/` | Geist (Latin + Vietnamese) | Vietnam |
| `id` | Indonesian | `messages/id/` | Geist | Indonesia |
| `ms` | Malay | `messages/ms/` | Geist | Malaysia, Brunei |
| `pt-BR` | Brazilian Portuguese | `messages/pt-BR/` | Geist | Brazil (and every `pt-*` browser) |
| `tr` | Turkish | `messages/tr/` | Geist | Türkiye |
| `de` | German | `messages/de/` | Geist | Germany, Austria, Switzerland |

1. **One file per namespace.** Create `messages/<locale>/<namespace>.json` with the same keys as `messages/en/<namespace>.json` (same nesting). Leave a key out rather than copy English into it: English fills the gap at run time and `pnpm check:catalogues` counts what is left.
2. **Regenerate.** `pnpm gen:locales` rewrites `messages/<locale>/index.ts` (one import per file) and `lib/i18n/available.gen.ts`. Commit both.
3. **Check.** `pnpm check:catalogues` must pass. It fails on a key English doesn't have, a placeholder set that differs from English (§4), an empty string where English has text, and a missing or invalid `_meta.json`. Missing keys are only reported until the locale is complete.
4. **Complete = offered.** A locale appears in the language picker once it has a file for every English namespace (all 28 today). From then on a missing key fails `check:catalogues`, so the last translation ticket for a locale lands every key. Until then the locale still works for anyone whose `ef_locale` cookie names it, with English filling the gaps.
5. **Review status.** `messages/<locale>/_meta.json`:

   ```json
   { "source": "machine", "reviewed": [], "glossary_version": 1 }
   ```

   `source` is `"machine"` for anything written by a model (every locale today, including es/fr/ar) and `"human"` only when a fluent person has translated or reviewed **every** namespace. `reviewed` lists the namespaces a fluent person has checked. `glossary_version` is the version of §8 the translation followed. While `source` is `"machine"`, the language picker and Settings › Profile show "Machine-translated — review in progress" (`shell.language.machineTranslated`, `settings.language.machineTranslated`), translated into the locale like any other string.

### Adding English keys

A ticket that adds keys to an English namespace that German or Italian already covers must add the German (`messages/de/`) and Italian (`messages/it/`) keys in the same PR. The covered namespaces are listed in `COVERED` in `scripts/check-catalogues.mjs` (one list per coverage test in `lib/i18n/__tests__/`). `pnpm check:catalogues` fails first, per namespace, with the missing key names and the test that covers them; a translator subagent may write the text. Namespaces no coverage test covers still only get a count until the locale is complete.

## 2. Tone

- **Plain and direct.** Short sentences, everyday words, the polite-neutral register a good business app uses in that language (Japanese です/ます, Korean 합니다/해요 as the platform does, German *Sie*, Thai without particles like ครับ/ค่ะ, Indonesian/Malay formal *Anda*).
- **Buttons start with a verb and name the outcome**: "Approve & send", "Create shipment", never "Submit" or "OK". In languages where the verb goes last (Japanese, Korean, Turkish), keep it short and outcome-named: 「承認して送信」, 「승인 후 보내기」.
- **Never the word for "agent" for the software.** English says "AI", "AI analysis", "Suggested by AI" or names the job ("Document check", "Follow-ups"); do the same. Don't use 代理/代理人/智能体/エージェント/에이전트/ตัวแทน/đại lý/tác tử/agen/ajan/Agent for what the AI does. Purser is the only named assistant; nothing else says "I". For trade roles English also avoids "agent" (it says "customs broker", "forwarder"), so use the trade's own word for broker/forwarder.
- **Confidence and missing data** follow English: "97% confident" (number first where natural), "Not stated" for a field the document doesn't give.
- **Dates, numbers and money are not in the strings.** They come through `{at, date, …}`, `{n, number}` or the app's formatters, which follow the workspace's format locale. Don't write separators or currency symbols into a translation.

## 3. Never translate

Keep these exactly as in English, in Latin script, in every locale:

- **Product names:** EximFlow, Purser.
- **Incoterms® codes:** EXW, FCA, FAS, FOB, CFR, CIF, CPT, CIP, DAP, DPU, DDP (the *names* of the rules may be translated where the ICC publishes a translation; the codes never).
- **Document codes:** CI (commercial invoice), PI (proforma invoice), PL (packing list), BL / B/L (bill of lading), AWB, HBL/MBL, VGM, CoO, LC/L/C, SI (shipping instructions), PO, SO, GRN, e-BRC, SB (shipping bill), TDEC.
- **Codes and identifiers:** HS / HS code digits, ISO country and currency codes (IN, HK, USD, EUR), UN/LOCODEs (INNSA, HKHKG), container numbers, IEC, GSTIN, EORI, BIN, VAT numbers, SWIFT/BIC, IBAN.
- **Anything inside `{…}` and tag names inside `<…>`** (§4).

Where a code needs explaining, explain it around the code ("Mã HS", "HS コード", "HS 코드"), don't replace it.

## 4. Placeholders and plurals (ICU)

Strings are ICU MessageFormat (next-intl). `pnpm check:catalogues` compares each translation's placeholders with English's:

- **Simple arguments** `{name}`, `{count}`: keep the same names, move them wherever the grammar needs. Never translate the name inside the braces.
- **Formatted arguments** `{at, date, short}`, `{n, number}`: copy them exactly.
- **Plurals** `{count, plural, one {# item} other {# items}}`: keep the argument and the `plural` keyword, but use **your language's plural categories** (`zero`, `one`, `two`, `few`, `many`, `other`; Arabic uses all six, Russian-style languages `few`/`many`). `other` is required. Languages with a single form (Chinese, Japanese, Korean, Thai, Vietnamese, Indonesian, Malay) may keep only `other {…}` or write the plain argument: `{count} 件` is accepted where English has `{count, plural, …}`. `#` is the formatted count.
- **Selects** `{kind, select, ci {…} pl {…} other {…}}`: the case keys (`ci`, `pl`, `other`) come from code; keep **exactly** the same keys and translate only the text inside each case.
- **Rich text** `Read <b>the guide</b>`, `<link>…</link>`: keep every tag, with the same names; move them with the words they wrap.
- **Quoting:** a literal `{` or `}` is written `'{'`; a literal apostrophe is `''` only right before a brace (French *l'*, Malay *ke'* need nothing special).
- **No empty strings.** If English has text, the translation has text. (A handful of English keys are intentionally empty, e.g. `onboarding.steps.*.needed`; keep those empty.)

## 5. Length

The UI is designed for text up to **30% longer than English** (the `en-XA` pseudo-locale checks this on every screen). Labels in tables, tabs, buttons and status pills have the least room: prefer the shortest correct term, drop articles, use the conventional abbreviation of your market (e.g. German "Nr.", "inkl."). If a string can't fit without losing meaning, keep the meaning and note the key in the PR: layout is fixed in code, not by cutting words. CJK text is usually shorter than English but taller; don't pad it.

## 6. Right to left

Arabic and Hebrew render right to left (the `ar-XB` pseudo-locale tests mirroring). The layout mirrors itself; translators only need to:

- write the sentence in natural order and let the placeholders sit where the grammar puts them; the browser's bidi algorithm orders codes and numbers;
- keep Latin codes (HS, CI, USD, INNSA) in Latin script, not transliterated;
- keep Western digits: the app formats Arabic with `ar-…-u-nu-latn` (Gulf trade practice), so don't write Arabic-Indic digits in a string;
- not add direction marks (LRM/RLM) by hand; raise a bug if a mixed string reads wrong.

None of this ticket's new locales is right to left.

## 7. Use the authority's own terms

For customs, tax and trade terms, **prefer the wording the country's own customs or tax authority uses in its official material in that language** over a dictionary or model translation, and cite the page (URL and the date you read it) in the PR. Where the authority uses a term, leave the glossary cell (§8) empty: the authority's term is the answer and the PR's citation is the record. Fill a cell only when the authority has no material in that language for the term, and say so in the PR.

| Locale | Start with (official sources; verify the exact page you cite) |
|---|---|
| `zh-Hant` | Hong Kong Customs and Excise Department (C&ED), www.customs.gov.hk; Trade and Industry Department (TID) for the Trade Declaration (TDEC), www.tid.gov.hk; Taiwan's Customs Administration, web.customs.gov.tw |
| `zh-Hans` | General Administration of Customs of the PRC (GACC), www.customs.gov.cn; Singapore Customs, www.customs.gov.sg (English, for terms Singapore defines) |
| `ja` | Japan Customs (税関), www.customs.go.jp; National Tax Agency (国税庁) for consumption tax, www.nta.go.jp |
| `ko` | Korea Customs Service (관세청), www.customs.go.kr; National Tax Service (국세청) for VAT, www.nts.go.kr |
| `th` | Thai Customs Department (กรมศุลกากร), www.customs.go.th; Revenue Department (กรมสรรพากร) for VAT, www.rd.go.th |
| `vi` | Vietnam Customs (Hải quan Việt Nam), www.customs.gov.vn; General Department of Taxation, www.gdt.gov.vn |
| `id` | Directorate General of Customs and Excise (DJBC, Bea Cukai), www.beacukai.go.id; Directorate General of Taxes (DJP), www.pajak.go.id |
| `ms` | Royal Malaysian Customs Department (JKDM), www.customs.gov.my |
| `pt-BR` | Receita Federal do Brasil (Siscomex, Aduana), www.gov.br/receitafederal |
| `tr` | Ministry of Trade, customs (Ticaret Bakanlığı, Gümrükler), ticaret.gov.tr |
| `de` | German Customs (Zoll), www.zoll.de; EU Union Customs Code terms in German (EUR-Lex), eur-lex.europa.eu |

A term the authority defines precisely (e.g. HK's "Trade Declaration", Japan's 輸出申告, Korea's 수출신고, Brazil's DU-E, Indonesia's PEB) must use that exact term, even where a more natural phrase exists. When the authority writes a document type in English (HK and Singapore often do), keep the English term or code.

## 8. Glossary

**Glossary version 1.** One row per core term. A cell stays empty when the term is taken from the authority's own material (§7, cited in the PR); a translation ticket fills a cell only when the authority has no material for the term in that language. Change a row's meaning only with a new glossary version (bump `glossary_version` in the `_meta.json` of locales that adopt it).

| Term (en) | Meaning in EximFlow | zh-Hant | zh-Hans | ja | ko | th | vi | id | ms | pt-BR | tr | de | it |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| shipment | One movement of goods from shipper to consignee (one booking, one or more containers) | 貨運 (unverified) | | | | | | | | | | Sendung (unverified) | Spedizione (unverified) |
| consignee | The party the goods are delivered to, named on the transport document | 收貨人 (unverified) | | | | | | | | | | Empfänger (unverified) | Destinatario (unverified) |
| shipper | The party that hands the goods to the carrier (usually the exporter) | 發貨人 (unverified) | | | | | | | | | | Ablader (unverified) | Caricatore (mittente) (unverified) |
| notify party | The party the carrier tells when goods arrive (often the buyer or its broker) | 通知人 (unverified) | | | | | | | | | | Meldeadresse (unverified) | Notify party (unverified) |
| bill of lading (B/L) | The carrier's receipt and title document for sea freight; code BL stays | 提單 (B/L) (unverified) | | | | | | | | | | Konnossement (B/L) (unverified) | Polizza di carico (B/L) (unverified) |
| commercial invoice | The seller's invoice for customs and payment; code CI stays | 商業發票 (unverified) | | | | | | | | | | Handelsrechnung (unverified) | Fattura commerciale (unverified) |
| packing list | Packages, contents, weights and dimensions; code PL stays | 裝箱單 (unverified) | | | | | | | | | | Packliste (unverified) | Packing list (unverified) |
| letter of credit (L/C) | A bank's undertaking to pay against complying documents; code LC stays | 信用證 (L/C) (unverified) | | | | | | | | | | Akkreditiv (L/C) (unverified) | Lettera di credito (L/C) (unverified) |
| customs declaration | The export or import declaration lodged with customs (shipping bill, bill of entry, export declaration) | 報關單 (unverified) | | | | | | | | | | Zollanmeldung (Ausfuhr- oder Einfuhranmeldung) (unverified) | Dichiarazione doganale (unverified) |
| Trade Declaration (HK TDEC) | Hong Kong's import/export Trade Declaration lodged with the Trade and Industry Department; keep "TDEC" | 貿易報關 (TDEC) (unverified) | | | | | | | | | | Handelserklärung (HK-TDEC) (unverified) | Dichiarazione commerciale (HK-TDEC) (unverified) |
| proforma invoice | A quotation in invoice form sent before the sale; code PI stays | 形式發票 (unverified) | | | | | | | | | | Proforma-Rechnung (unverified) | Fattura proforma (unverified) |
| purchase order | The buyer's order to a supplier; code PO stays | 採購單 (unverified) | | | | | | | | | | Bestellung (unverified) | Ordine di acquisto (unverified) |
| sales order | The seller's confirmed order from a customer; code SO stays | 銷售訂單 (unverified) | | | | | | | | | | Verkaufsauftrag (unverified) | Ordine di vendita (unverified) |
| approval | A person's decision that lets an action leave the company (send, file, pay) | 審批 (unverified) | | | | | | | | | | Freigabe (unverified) | Approvazione (unverified) |
| workspace | One company's EximFlow account: its people, data and settings | 工作區 (unverified) | | | | | | | | | | Arbeitsbereich (unverified) | Spazio di lavoro (unverified) |
| realisation of export proceeds | Receiving the export payment into the exporter's bank within the legal period | 出口收益變現 (unverified) | | | | | | | | | | Realisierung des Exporterlöses (unverified) | Realizzazione dei proventi d'esportazione (unverified) |
| drawback | Refund of duties paid on inputs used in exported goods | 退還關稅 (drawback) (unverified) | | | | | | | | | | Zollrückvergütung (unverified) | Restituzione di dazi (drawback) (unverified) |
| duty | Customs duty charged on imported (or exported) goods | 關稅 (unverified) | | | | | | | | | | Zoll (unverified) | Dazio (unverified) |
| VAT / GST | Value-added tax or goods and services tax; use the local tax's own name (消費税, 부가가치세, VAT/ภาษีมูลค่าเพิ่ม, PPN, SST, ICMS/IPI, KDV, Umsatzsteuer) | 使用當地稅項的名稱（增值稅、消費稅等） (unverified) | | | | | | | | | | Umsatzsteuer (USt) (unverified) | IVA (unverified) |
| HS code | Harmonized System commodity code; "HS" and the digits stay | HS 編碼 (unverified) | | | | | | | | | | HS-Code (unverified) | Codice HS (unverified) |
| Incoterm | The ICC trade term on a sale (FOB, CIF…); codes stay | Incoterm (unverified) | | | | | | | | | | Incoterm (unverified) | Incoterm (unverified) |
| container | A shipping container (20′, 40′, 40′HC); container numbers stay | 貨櫃 (unverified) | | | | | | | | | | Container (unverified) | Container (unverified) |
| port of loading / discharge | Where goods are loaded on / unloaded from the vessel (POL / POD) | 裝貨港 / 卸貨港 (POL / POD) (unverified) | | | | | | | | | | Verladehafen / Löschhafen (POL / POD) (unverified) | Porto di carico / scarico (POL / POD) (unverified) |
| certificate of origin | The document proving where goods were made; code CoO stays | 產地證明書 (CoO) (unverified) | | | | | | | | | | Ursprungszeugnis (unverified) | Certificato di origine (CoO) (unverified) |
| customs broker | The licensed party that lodges declarations for the trader (never "agent" in the UI) | 報關行 (unverified) | | | | | | | | | | Zollbeauftragter (unverified) | Spedizioniere doganale (unverified) |
| freight forwarder | The party that arranges carriage for the shipper | 貨運代理 (unverified) | | | | | | | | | | Spediteur (unverified) | Spedizioniere (unverified) |
| buyer / supplier | The other side of a sale / of a purchase | 買家 / 供應商 (unverified) | | | | | | | | | | Käufer / Lieferant (unverified) | Acquirente / Fornitore (unverified) |
| party | Any company or person EximFlow records (buyer, supplier, bank, broker…) | 客戶及夥伴 (unverified) | | | | | | | | | | Geschäftspartner (unverified) | Soggetto (unverified) |
| task | A piece of work assigned to a person, with a due date | 任務 (unverified) | | | | | | | | | | Aufgabe (unverified) | Attività (unverified) |
| AI | The software's assistance; never "agent" (§2) | 人工智能 (unverified) | | | | | | | | | | KI (unverified) | IA (unverified) |
| lot | A quantity of stock received or made together, with its own number; batch is the producer's own term | 批次 (unverified) | | | | | | | | | | Los (unverified) | Lotto (unverified) |
| quality control (QC) | The inspection that releases or holds a lot; code QC stays | 質量控制 (QC) (unverified) | | | | | | | | | | Qualitätskontrolle (QK) (unverified) | Controllo qualità (QC) (unverified) |
| discrepancy | A difference the bank finds between documents and the letter of credit | 不符之處 (unverified) | | | | | | | | | | Abweichung (unverified) | Discrepanza (unverified) |
| bill of exchange (draft) | The payment order drawn under a letter of credit or collection; code DRAFT stays | 匯票 (Draft) (unverified) | | | | | | | | | | Wechsel (Tratte) (unverified) | Cambiale (tratta) (unverified) |
| forward contract | A bank deal fixing a currency rate for a future date | 遠期合約 (unverified) | | | | | | | | | | Devisentermingeschäft (unverified) | Contratto a termine (forward) (unverified) |
| bank facility | A credit limit a bank sanctions against exports (packing credit, PCFC, bill discounting) | 銀行信貸 (unverified) | | | | | | | | | | Bankkreditlinie (unverified) | Linea di credito bancaria (unverified) |
| realisation certificate | The issuer's certificate that export proceeds were realised | 收益變現證明 (unverified) | | | | | | | | | | Realisierungsbescheinigung (unverified) | Certificato di realizzazione (unverified) |
| incentive claim | A claim for an export incentive programme on a shipment | 獎勵計劃申請 (unverified) | | | | | | | | | | Förderungsantrag (unverified) | Richiesta di incentivo (unverified) |
| time bar | The last date by which a claim may be lodged or notified | 時效期限 (unverified) | | | | | | | | | | Ausschlussfrist (unverified) | Termine di decadenza (unverified) |
| export declaration (shipping bill) | The customs filing that declares goods for export; code SB stays | 出口報關 (SB) (unverified) | | | | | | | | | | Ausfuhranmeldung (unverified) | Dichiarazione di esportazione (SB) (unverified) |
