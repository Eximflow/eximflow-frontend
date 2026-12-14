# K · Letters of credit and bank

*Module spec, 2 Dec 2026 (stage 1 of the parallel build). The build checklist for LC-01…LC-06 and BNK-01…BNK-05. Data layer: `lib/api/lc` and `lib/api/bank-submissions` (done, tested); strings: `messages/en/lc.json` (bank strings under `bank.*` and `facilities.*`). Read with [FRONTEND_PLAN.md](../../FRONTEND_PLAN.md) §5, §7, §12 and [frontend-patterns.md](../../frontend-patterns.md).*

## What this module is

A buyer's letter of credit arrives as SWIFT MT700 text (or a PDF of it). EximFlow reads it into terms, splits the documents (46A) and conditions (47A) into clauses, flags soft clauses and UCP 600 risks, lets a person scrutinise every clause (OK / ask to amend / accept the risk), records MT707 amendments, links the LC to orders and shipments, and tracks drawings against its balance within the tolerance (UCP 600 art. 30). Bills lodged with banks (under LC, D/P, D/A, or direct) are followed to acceptance, maturity and settlement, with the bank's discrepancies and their resolution. **Nothing here moves money or talks to a bank**: people record what the bank did. Anything sent to a buyer (an amendment request) goes through the messages composer and its approval/undo window.

Navigation: *Ship › Letters of credit* (`/letters-of-credit`), *Ship › Bank submissions* (`/bank-submissions`), *Settings › Bank facilities* (`/settings/bank-facilities`). Screen ids at the top of each component (`// LC-03c Scrutiny`).

## Data layer (built)

`import { … } from "@/lib/api/lc"` and `"@/lib/api/bank-submissions"`

| Hook | Operation (`operationId` · path) | Screens |
|---|---|---|
| `useLettersOfCredit(query)` (cursor list) | `list_letters_of_credit` · `GET /letters-of-credit?status=&shipment_id=` | LC-01 |
| `useLetterOfCredit(id)` (with `transitions`) | `get_letter_of_credit` · `GET /letters-of-credit/{id}` | LC-03, LC-03a/b |
| `useCreateLetterOfCredit()` | `create_letter_of_credit` · `POST /letters-of-credit` (`mt700` or terms; Idempotency-Key) | LC-02 |
| `useUpdateLetterOfCredit(id)` (optimistic) | `update_letter_of_credit` · `PATCH …/{id}` (If-Match) | LC-03a |
| `useTransitionLetterOfCredit(id)` (optimistic, rolls back) | `transition_letter_of_credit` · `POST …/{id}/transitions` (If-Match) | LC-03 |
| `useLcScrutiny(id)` / `useSaveLcScrutiny(id)` (optimistic) | `get_lc_scrutiny` / `put_lc_scrutiny` · `GET/PUT …/{id}/scrutiny` (scrutiny's own If-Match, `W/"0"` first) | LC-03c, LC-04 |
| `useLcAmendments(id)` / `useAddLcAmendment(id)` / `useDecideLcAmendment(id)` (optimistic) | `list_lc_amendments`, `add_lc_amendment`, `accept_lc_amendment`, `reject_lc_amendment` · `…/{id}/amendments[/{aid}/accept|reject]` | LC-03d, LC-05 |
| `useLinkLetterOfCredit(id)` / `useUnlinkLetterOfCredit(id)` (optimistic) | `link_letter_of_credit` · `POST …/{id}/links`; `unlink_letter_of_credit` · `DELETE …/{id}/links/{link_id}` | LC-06 |
| `useLcUtilisation(id)` | `get_lc_utilisation` · `GET …/{id}/utilisation` | LC-03e |
| `useBankSubmissions(query)` (cursor list) | `list_bank_submissions` · `GET /bank-submissions?route=&status=&lc_id=&shipment_id=&overdue=` | BNK-01, LC-03f |
| `useBankSubmission(id)` | `get_bank_submission` · `GET /bank-submissions/{id}` | BNK-01…04 |
| `useCreateBankSubmission()` | `create_bank_submission` · `POST /bank-submissions` | BNK-02 |
| `useUpdateBankSubmission(id)` (optimistic) | `update_bank_submission` · `PATCH …/{id}` (If-Match) | BNK-01 record |
| `useTransitionBankSubmission(id)` (optimistic) | `transition_bank_submission` · `POST …/{id}/transitions` (If-Match) | BNK-01 |
| `useAcceptBankSubmission(id)` (optimistic) | `accept_bank_submission` · `POST …/{id}/acceptance` (If-Match) | BNK-04 |
| `useAddBankDiscrepancy(id)` / `useUpdateBankDiscrepancy(id)` (optimistic) | `add_bank_discrepancy`, `update_bank_discrepancy` · `…/{id}/discrepancies[/{did}]` | BNK-03 |
| `useBankFacilities()`, `useBankFacility(id)`, `useCreateBankFacility()`, `useUpdateBankFacility(id)`, `useArchiveBankFacility()`, `useAddDrawdown(id)`, `useRepayDrawdown(id)` | **MOCK** `/bank-facilities` CRUD + `/bank-facilities/{id}/drawdowns[/{did}/repay]` — not in openapi.json (API_PLAN §9 "new", P2) | BNK-05 |

Pure logic:
- `lib/api/lc/mt700.ts` — a port of the backend parser: `parseMt700` / `tryParseMt700` (live preview while pasting), `parseMt707`, `splitClauses`, `parseDocumentClause` (originals/copies, "in triplicate", 2/3 B/L, full set, consignee/notify/freight, insurance coverage and ICC clauses, issuer, soft clauses), `parseConditionClause` (discrepancy fee, must show LC no., docs before issue date, third-party documents, vessel age, quantity tolerance, language, not acceptable, applicant-controlled).
- `lib/api/lc/logic.ts` — `transitionRefusal` / `allowedTargets` / `drawingCounts`, `utilisation` (tolerance and art. 30(c), exact, rounded to the currency's minor units) / `drawnTotals` / `drawingRefusal`, `presentationDeadline` / `lcCountdowns` / `dayTone`, `scrutinyClauses` (flags: soft clause, presentation period < 21 days, window short, expiry/latest shipment passed, transhipment prohibited) / `scrutinySummary` / `scrutinyIssues` / `scrutinyPutBody` / `amendmentRequest`, `amendmentChanges` / `applyAmendment`, `TERM_GROUPS` / `termsPatch` / `termIssues`, `requiredDocuments`, `presentationCheck` (a pre-presentation discrepancy check), `lcRow` / `totalsByCurrency` / `matchesFilter`.
- `lib/api/bank-submissions/logic.ts` — `MOVES` / `moveRefusal` / `allowedMoves` / `moveForm` / `isUsance` / `canAccept`, `editableFields` / `lockedFields`, `tenorBasis` / `suggestedMaturity` / `acceptanceRefusal`, `discrepancyMoves` / `newDiscrepancyRefusal` / `discrepancyUpdateRefusal` / `discrepancyFees`, `presentationWarnings`, `newBillIssues` / `prefillAmount` / `routeForPaymentMethod`, `coveringLetter`, `bucketOf` / `submissionRow` / `registerSummary` / `shortfall`, `facilityFigures` / `drawdownStatus` / `drawdownRefusal` / `drawdownDue`.
- `lib/api/lc/decimal.ts` — exact BigInt decimals (`add`, `mul`, `div`, `round`, `money(currency)`, `percentOf`, `plusPercent`), shared with customs.

Mock mode: 9 LCs (UAE, Japan, Korea, Netherlands, Germany, Brazil, Australia, Vietnam; most pasted MT700s parsed by the same parser), 3 MT707 amendments, scrutiny decisions (one stale), 9 bills (LC, D/P, D/A, direct; draft → settled, one overdue, one refused, discrepancies), 3 facilities. Every rule of the backend services is enforced (see each `mock.ts` header). Stream: `letter_of_credit.*`, `bank_submission.*` (each also nudges `letters-of-credit`), `bank_facility.*`; registered invalidations keep utilisation and LC moves fresh when a bill moves.

Roles: LC reads `trade:read`, LC writes `trade:write`. Bank submissions: read `trade:read`, write `trade:write` **or** `finance:write` (finance staff lodge bills). Facilities (mock): read `finance:read` or `trade:read`, write `finance:write`.

## Shared states

As module J: pattern skeletons, `ErrorPanel`, ConflictDialog on 412 (LC terms, scrutiny, bills, discrepancies each carry their own version), `has_dependents` 409 → `DependentsList` with bill refs linking to `/bank-submissions/{id}` (cancel LC, unlink a covered shipment), ended LC (expired, closed, cancelled) read-only with a banner, AI off → manual paths, phone sheets and cards, RTL with LC numbers, SWIFT tags and amounts LTR. Ended LCs and terminal bills (settled, refused, cancelled) show no actions except notes.

---

## LC-01 · Letters of credit (register) — Page `/letters-of-credit`

**Purpose.** All LCs with what is left to draw and how much time is left.

**Layout.** `ListPage` (screen `LC-01`). Quick filters (`register.filters`): Active · Expiring soon · Under review · Ended · All. Columns (`lcRow`): LC number (ref chip, mono) · Applicant (first line of 50) · Issuing bank (first line of 51a) · Amount (`MoneyText`) · Utilised (amount + thin bar, `utilisedPct`) · Balance · Latest shipment (date + `days` countdown with `dayTone`) · Expiry (date + countdown) · Status (`StatusLabel`) · attention dots (`register.attention.*`). Footer: `totalsByCurrency` (amount and balance per currency). Board by status (review states → accepted → utilised → ended), read-only.

**Data.** `useLettersOfCredit({ status })`, rows via `lcRow(lc, today)`; filters other than status apply client-side with `matchesFilter`.

**Interactions.** Row opens LC-03. Primary "Add letter of credit" → LC-02. Export.

**Acceptance.** Al Noor's LC shows USD 189,675.00 with 126,450.00 utilised and 72,708.75 balance (5 % tolerance); Paulista's shows "Expires soon" and "Latest shipment date has passed"; totals per currency are exact.

## LC-02 · New letter of credit — Dialog

**Purpose.** Paste the MT700 to pre-fill, or enter the terms by hand.

**Layout.** Large dialog (full screen on phone) with a segmented control: *Paste MT700* | *Enter by hand*. Paste: monospace textarea; beside it a live preview from `tryParseMt700(text)` — LC number, amount and currency, expiry, latest shipment, tolerance, partial/transhipment, the documents (type chips with originals/copies) and conditions (kind chips), soft clauses highlighted (`create.riskyFound`), parse warnings (warn tone). Unreadable text shows the parser's reason (`create.unreadable`). By hand: the `TERM_GROUPS` form (required: LC number, expiry, currency, amount; `termIssues` inline). Both: link to a sales order or shipment (pickers; becomes LC-06 links).

**Data.** `useCreateLetterOfCredit().mutate({ mt700 } | terms + sales_order_id/shipment_id)`. Never both sources (the API refuses). 409 `number_taken` → field error on LC number.

**AI twin.** `document_reading`: drop the LC PDF/scan instead; AI reads it into the paste box (or the manual form) with evidence; the person reviews, then saves. Off: paste or type.

**Acceptance.** Pasting the Korean LC previews 4 documents with the inspection certificate flagged as buyer-controlled; saving opens LC-03 with status "Received"; a duplicate LC number is refused on the field.

## LC-03 · LC record — Page `/letters-of-credit/[id]`

**Purpose.** One LC with its countdowns and next actions.

**Layout.** `RecordPage` (screen `LC-03`): header — LC number chip, applicant, issuing bank, status, key facts (amount, balance, utilised %), countdowns from `lcCountdowns(lc, today, shippedOn)` (latest shipment, or the presentation deadline once shipped (21 days or 48's period, never after expiry), and expiry) with tones. Primary action by status: received/draft → "Start review"; under review with amend decisions → "Ask the buyer to amend" (LC-04); amendment requested → "Record amendment" (LC-05); accepted → "New bank submission" (BNK-02 prefilled). Secondary: the moves in `lc.transitions` (`transitions.to.*`; cancel asks a reason), Link (LC-06), more menu (Copy link, Print, History). Tabs: Terms · Required documents · Scrutiny · Amendments · Utilisation · Presentations (counts on tabs). Right rail: deadlines, linked orders/shipments, AI activity, comments.

**Data.** `useLetterOfCredit(id)`; moves `useTransitionLetterOfCredit(id)`; refusals map `transitions.refusals.*`; `has_dependents` → list of bills.

**Acceptance.** Al Noor offers Utilised but not Close (a bill is still with the bank); cancelling it lists BS-26-0011 and BS-26-0015; Southern Cross (past expiry) offers "Mark expired", then only Close.

## LC-03a · Terms — Tab

MT700 fields grouped by `TERM_GROUPS` (parties, amount and tolerance, dates, shipment, goods, documents required, additional conditions, charges and instructions), each with its SWIFT tag as a caption. Inline edit per field (`InlineField`), multi-line fields in a section drawer. Save with `useUpdateLetterOfCredit(id).mutate({ body: termsPatch(original, edited), version })`. `termIssues` before sending; server 422 `lc_dates` on the date field. Editing 46A/47A shows `terms.staleWarning` (the clauses are re-read and decisions on changed clauses go stale). Ended LC: read-only. Shows `parse_warnings` at the top when present. Acceptance: changing the port of loading saves only that field; latest shipment after expiry is refused.

## LC-03b · Required documents — Tab `/letters-of-credit/[id]/documents`

`requiredDocuments(lc)`: one card per 46A clause — document type (catalogue name from I), originals/copies, full set, issuer, structured requirements (consignee, notify, freight, coverage %, ICC clause), the verbatim wording, soft-clause flag, and the 47A conditions that bind it. "Add to shipment checklists" pushes them to the linked shipments' document checklists (shipments/documents module; until their endpoint exists, the button links to the shipment documents tab). Acceptance: the Busan LC shows "Inspection certificate · Controlled by the buyer" and the charter-party condition under the B/L.

## LC-03c · Scrutiny — Tab `/letters-of-credit/[id]/scrutiny`

**Purpose.** Clause-by-clause decision: OK / ask to amend (with wording) / accept the risk (with a comment).

**Layout.** Progress (`scrutiny.progress` from `summary`), filter (All · Flagged · Undecided · Stale). A list of clause rows: tag chip, label, verbatim text (mono, LTR), flags (`scrutiny.flags.*`, warn/block tone), decision segmented control, comment and proposed wording when needed, "changed since" badge for stale. Sticky footer: Save decisions; "Ask the buyer to amend N clauses" (LC-04) when any amend.

**Data.** `useLcScrutiny(id)`; save `useSaveLcScrutiny(id).mutate({ body: scrutinyPutBody(items, edits), version: scrutiny.version })` — PUT replaces all decisions, so `scrutinyPutBody` sends the current ones back. `scrutinyIssues` before sending (`scrutiny.issues.*`).

**Interactions.** Keyboard: J/K clause, 1/2/3 decision, ⌘S save.

**AI twin.** `document_check`: each flagged clause gets "Suggested by AI: ask to amend — wording …" with the reason (soft clause, short presentation period); accept per clause fills the decision; nothing saves itself. Off: the deterministic flags only (they come from the API either way).

**Acceptance.** Busan LC: 3 amend, 2 OK, 1 stale (44C); deciding 47A.1 as accept-risk without a comment is refused; saving keeps earlier decisions' authors.

## LC-03d · Amendments — Tab `/letters-of-credit/[id]/amendments`

List of amendments (number, date, status chip, changes as from → to rows using the term labels, `unsupported_tags` as "Apply these by hand"). Pending ones: Accept / Reject with a note (LC-05 actions). Accepting changes the terms (and re-reads clauses if 46B/47B replaced them). Data: `useLcAmendments(id)`, `useDecideLcAmendment(id)`. Acceptance: Veldhuis amendment 1 shows latest shipment and expiry moving and 47B to apply by hand; accepting updates the header countdowns.

## LC-03e · Utilisation — Tab `/letters-of-credit/[id]/utilisation`

Figures from `useLcUtilisation(id)`: amount, tolerance, maximum with tolerance, least full drawing (art. 30(c) when partials aren't allowed), drawn, settled, balance, utilised %, countdowns. Drawings table (bill ref → BNK record, route, status, amount, counts as drawn, submitted, accepted, maturity, settled). Linked orders and shipments. Acceptance: Al Noor maximum 199,158.75; a draft bill doesn't count as drawn.

## LC-03f · Presentations — Tab `/letters-of-credit/[id]/presentations`

The BNK-01 table filtered `useBankSubmissions({ lc_id })`, plus "New presentation" (BNK-02 with route LC and this LC). Before presenting, "Check before presenting" runs `presentationCheck` (late shipment, after expiry, late presentation, amount over balance, below least full drawing, missing 46A documents and short originals, open soft clauses, scrutiny incomplete) and lists issues (`presentation.issues.*`). With `document_check` on, the full AI document check (`create_shipment_check_run` · `POST /shipments/{id}/check-runs`, DOC-09) runs against the LC terms too and its discrepancies show here with evidence.

## LC-04 · Request amendment — Dialog

From scrutiny's amend decisions: `amendmentRequest(lcNumber, items)` lists clause, current wording, the wording asked for and why. "Open in composer" → messages module composer to the buyer (contacts from master data) with this list; **sending goes through the composer's approval and undo window** (rule 4). After sending (stream event from messages) the person moves the LC to "Amendment requested". AI twin: `document_drafting` drafts the email body in the buyer's language; manual: a plain template.

## LC-05 · Record amendment — Dialog

Paste the MT707 (`useAddLcAmendment(id).mutate(mt707)`): preview from `parseMt707` (number, date, changes vs the current terms via `amendmentChanges`, unsupported tags). Then Accept / Reject with a note. Errors: unreadable (422, the parser's reason), nothing to apply (`amendment_empty`), duplicate number (409). AI twin: `document_reading` reads an MT707 PDF into the box.

## LC-06 · Link LC — Dialog

Pick sales orders and shipments (pickers from sales/shipments modules) → `useLinkLetterOfCredit(id)`; existing links listed with Unlink (`useUnlinkLetterOfCredit`). 409 `link_exists` on the picker; 409 `has_dependents` on unlink lists the bills covering the shipment (`links.inUse`). Acceptance: unlinking EXP-0418 from Al Noor's LC is refused listing BS-26-0011.

## BNK-01 · Bank submissions (register) — Page `/bank-submissions`

**Purpose.** Bills under LC, D/P, D/A and direct; the bank's reference (FBN in India); submitted, accepted, maturity, overdue.

**Layout.** `ListPage` (screen `BNK-01`), tabs/quick filters by bucket (`bucketOf`: Drafts · With the bank · Accepted · Overdue · Settled · Refused or cancelled) with counts (`registerSummary.counts`), route filter, bank, LC, shipment. Columns (`submissionRow`): Reference · Route (`bank.route`) · Bank · Drawee · LC · Shipments · Amount · Submitted · Bank reference · Maturity (date + countdown, block when overdue) · Status · attention (open discrepancies, UCP warnings, matures within 7 days). Footer: outstanding and overdue per currency (`registerSummary`). Record page (drawer or `/bank-submissions/[id]`): header with moves (`allowedMoves` → `bank.moves.*`, the dialog fields from `moveForm`), documents (originals/copies), discrepancies (BNK-03), acceptance (BNK-04), warnings, notes; edits obey `editableFields` (with the bank: reference, counterparty bank, notes, documents only; `submission_locked` 409 otherwise).

**Data.** `useBankSubmissions({ route, status, lc_id, shipment_id, overdue })`; moves `useTransitionBankSubmission(id)` (date required for submitted/settled; reason for refused/cancelled; settled amount for short payments — `shortfall`).

**AI twin.** `collections`: overdue accepted bills get "Remind the bank / drawee" drafts into Approvals; `follow_ups`: bills with the bank for > N days get a chaser draft. Off: manual.

**Acceptance.** BS-26-0004 shows Overdue 12 days; BS-26-0011 can't be settled while its discrepancy is open; settling with 126,375.00 shows a shortfall of 75.00.

## BNK-02 · New bank submission — Dialog

Route (LC / D/P / D/A / direct; default from the order's payment method via `routeForPaymentMethod`), LC (route LC only; shows its balance and currency), bank (parties with the bank role), credit account, drawee (collections), counterparty bank, shipments (amount prefilled by `prefillAmount`), documents with originals/copies (from the shipments' documents; each once), amount, tenor (days + wording). `newBillIssues(input, lc)` inline (LC currency and balance, drawee for D/P–D/A). Saves a draft (`useCreateBankSubmission`). "Generate covering letter": `coveringLetter(sub)` gives the content (heading, enclosures, standard instructions by route) to the documents module's generator (template `lc_cover`, DOC-03 `generate_document`); the PDF attaches to the bill. Lodging is a separate move ("Lodge with the bank": date + FBN) — the person's action, nothing automatic.

## BNK-03 · Discrepancy — Dialog

Record (description, document, fee + currency, raised on) once the bill is with the bank (`newDiscrepancyRefusal`); resolve: waiver sought → corrected / waived / refused with date and note (`discrepancyMoves`, `discrepancyUpdateRefusal`). Fees summed per currency (`discrepancyFees`). Each discrepancy has its own version (412 handled by the dialog).

## BNK-04 · Acceptance and maturity — Dialog

Usance bills only (`canAccept`: D/A or tenor > 0, with the bank). Acceptance date, maturity (pre-filled by `suggestedMaturity` from the tenor's basis: B/L date, invoice date or acceptance), the bank's reference. `acceptanceRefusal` before sending (before submission, future, maturity before acceptance, open discrepancies). A task follows on the maturity date (backend timer).

## BNK-05 · Bank facilities — Page `/settings/bank-facilities` · P2

Facilities (packing credit, PCFC, bill discounting, negotiation, overdraft) per bank: limit, drawn, available, utilisation bar (`facilityFigures`), review date; drawdowns with due dates and status (`drawdownStatus`, `drawdownDue`), Record drawdown (`drawdownRefusal`: within available, due after drawn), Mark repaid, Archive (409 while drawdowns are outstanding). **All endpoints are MOCK** (`// MOCK:` in `lib/api/bank-submissions/http.ts`); hand-written types in `types.ts` until the backend publishes them. Finance roles write; others read.

---

## Global notes

- LCs from any country and currency; UCP 600 rules are international (no India assumptions). India-specific wording (FBN, PCFC, EEFC) appears only in data or pack-driven copy; the column says "Bank reference".
- Amounts are exact decimal strings everywhere; LC tolerance and balances round to the currency's minor units (JPY 0).
- MT700 text is uppercase SWIFT: show it verbatim in mono, LTR, with wrapped lines; labels and decisions are translated.

## Gaps and notes for stage 2

- MOCK endpoints: `/bank-facilities` (GET list, GET one, POST, PATCH, DELETE), `/bank-facilities/{id}/drawdowns` (POST), `/bank-facilities/{id}/drawdowns/{drawdown_id}/repay` (POST).
- "Add to shipment checklists" (LC-03b) needs the shipments/documents module's checklist endpoint; the required-documents rows are ready.
- LC-04 sending uses the messages module's composer (N); this module provides the content.
- The covering letter PDF is generated by the documents module (I); this module provides `coveringLetter()` content.

## Stage 2: where each screen lives

| Screen | Route / mount | Component |
|---|---|---|
| LC-01, LC-02 | `/letters-of-credit` (`?new=1` opens LC-02) | `components/lc/lc-register.tsx`, `new-lc-dialog.tsx` |
| LC-03, LC-03a…f | `/letters-of-credit/[id]` with `?tab=`; `/letters-of-credit/[id]/{documents,scrutiny,amendments,utilisation,presentations}` redirect to the tab | `components/lc/lc-record.tsx`, `terms-tab.tsx`, `documents-tab.tsx`, `scrutiny-tab.tsx`, `amendments-tab.tsx`, `utilisation-tab.tsx`, `presentations-tab.tsx` |
| LC-04 | dialog (scrutiny footer, header primary) → messages composer at `/inbox?compose=1&subject_type=letter_of_credit&subject_id=…&title=…&body=…` | `scrutiny-tab.tsx` `RequestAmendmentDialog` |
| LC-05 | dialog | `amendments-tab.tsx` `RecordAmendmentDialog`; AI read of a PDF via `lib/api/lc/read.ts` (`// MOCK: POST /ai/read-swift`) |
| LC-06 | dialog | `utilisation-tab.tsx` `LinkLcDialog` |
| BNK-01 | `/bank-submissions` (`?new=1[&lc=…][&shipment=…]` opens BNK-02; `?id=` redirects) and the record `/bank-submissions/[id]` | `components/bank/bank-register.tsx`, `bill-record.tsx` |
| BNK-02 | dialog | `components/bank/new-bill-dialog.tsx`; the bill links to `/print/bank-covering-letter/[id]?source=bank_submission`. Its printable preview uses the saved bill, bank reference and exact enclosure counts. It does not issue, sign or send the document. |
| BNK-03, BNK-04 | dialogs on the bill | `bill-record.tsx` |
| BNK-05 | `/settings/bank-facilities` | `components/bank/facilities.tsx` |

## Audit (stage 3)

- Every LC and BNK id has its screen; states checked in mock mode: empty and no-match registers, not-found records, viewer read-only (no Add letter of credit, New bank submission, Add facility), AI off (no PDF reading in LC-02/LC-05).
- Responsive and theme pass at 390, 768, 1024, 1440, 1920 and 2560 in light and dark. Fixes: LC register columns ordered by what matters (dates and balance before amount) and sized so the countdowns show at 1440; utilisation bars use the progress tone (a fully drawn LC is complete, not an error; facilities keep the limit tone); scrutiny and the LC-04 request show clauses in words (`clauseText`: "Not allowed", formatted 32B amount, 31D and 44C dates) instead of enum values; amendment changes show ISO days as dates (`changeValue`); the drawings table folds route and "not counted as drawn" under the status; LC terms stack label over value on phones; covering-letter instructions numbered; facility drawdown dialogs format amounts; new facilities default to the workspace's base currency.
