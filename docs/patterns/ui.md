# UI primitives

The component catalogue (plan §3.5–3.8, §6.1–6.3): `components/ui`, `components/ai`, the reference data behind the
pickers (`lib/api/reference`), "Draft with AI" (`lib/api/ai-drafts`) and the live catalogue at **`/ui`** (dev only;
production needs `NEXT_PUBLIC_SHOW_CATALOGUE=1`). Open `/ui` first: every component and state is there, with theme,
density, direction (RTL) and AI switches. This page says which to reach for and the rules they already follow.

- [1. Importing](#1-importing)
- [2. Rules every primitive follows](#2-rules-every-primitive-follows)
- [3. Actions](#3-actions)
- [4. Inputs and fields](#4-inputs-and-fields)
- [5. Domain pickers and reference data](#5-domain-pickers-and-reference-data)
- [6. Display](#6-display)
- [7. Overlays and toasts](#7-overlays-and-toasts)
- [8. Charts and map (lazy)](#8-charts-and-map-lazy)
- [9. Documents](#9-documents)
- [10. AI primitives](#10-ai-primitives)
- [11. Testing](#11-testing)
- [12. Dependencies](#12-dependencies)

---

## 1. Importing

```ts
import { Button, MoneyInput, PartyPicker, Drawer, MoneyText, useToast } from "@/components/ui";
import { SuggestionField, DraftWithAiButton, ApprovalCard, AiLabel } from "@/components/ai";
import { BarChart, LineChart, AreaChart, DonutChart, Sparkline } from "@/components/ui/chart";   // lazy
import { WorldMap } from "@/components/ui/map";                                                 // lazy
import { PdfViewer, DocumentPaper, FieldList, Uploader } from "@/components/ui/documents";      // PdfViewer lazy
```

Server components (loading.tsx, route shells) import display-only pieces from `@/components/ui/primitives`
(`Card`, `Pill`, `StatusLabel`, `Skeleton`, `EmptyState`, `Ring`, `Avatar`…): that module has no client code.
Older paths (`components/ui/button`, `overlay`, `combobox`, `toast`, `icons`) still work and keep their APIs.
`components/ui/icons` is the one icon set for the app (1.8 px stroke on a 24 grid, `aria-hidden`), including the list,
record and grid actions the patterns use (`IconColumns`, `IconSort`, `IconGroup`, `IconDensity`, `IconArchive`, `IconRestore`,
`IconPaperclip`, `IconPrint`, `IconBookmark`, `IconEyeOff`, `IconRail`, `IconAt`, `IconSend`, `IconRedo`, `IconSpreadsheet`, `IconWrench`).

## 2. Rules every primitive follows

| Rule | How it's done |
|---|---|
| Labelled | Inputs take `label`, `hint`, `error`, `required`, `optional`, `labelHidden`; the label, `aria-describedby` and `aria-invalid` are wired for you. Or wrap any control in `<Field>`. Icon-only buttons require `label`. |
| Keyboard | Arrows/Home/End/type-ahead in lists, Esc closes, Enter picks, Tab accepts AI ghost values; focus is visible (2 px action ring) and returns to the trigger. |
| Both themes | Token classes only (`bg-panel`, `text-ink-3`, `border-line`, `text-on-ink`…). No hex. Paper (documents) is always white by design. |
| Both densities | Controls are 36 px, 32 px under `data-density="compact"`, 44 px on phones. |
| RTL | Logical properties (`ms-`, `pe-`, `start-`), direction icons mirror (`rtl:-scale-x-100`), numbers/money/phones stay LTR. |
| Strings | Every string goes through `useT("ui")` (`messages/en/ui.json`, prefix `catalogue.` for the `/ui` page). Pass your own copy as props (labels, titles, `confirmLabel`) from your namespace. |
| Missing / withheld | "Not stated" (`<NotStated/>`) and "Hidden for your role" (`<HiddenForRole/>`, `hidden` prop on inputs, `MoneyText`, `KeyValueList`). Never a blank. |
| Colour = meaning | `block` can't proceed, `warn` needs attention, `ok` done, `info`/action you can act. The AI gradient only on AI work. |

## 3. Actions

- `Button` variants: `primary` (one per view), `secondary`, `ghost`, `action` (blue, creation), `danger`, `dangerSolid`
  (inside confirmations), `ai` ("Draft with AI" only), `dashed` (add row), `link`. Props `icon`, `iconEnd`, `loading`.
  Labels are verb-first and name the outcome ("Create quotation QT-26-118", "Approve & send").
- `IconButton label="Edit" icon={…} shortcut="e"` (tooltip + accessible name). `SplitButton` (main + menu).
  `ButtonLink` for navigation. `Kbd keys="mod+k"` renders ⌘K / Ctrl K; `ShortcutHint label="Search" keys="mod+k"`.

## 4. Inputs and fields

Values are exact: strings, never floats.

```tsx
<NumberInput label="Bags per pallet" value={v} onChange={setV} min="0" max="5000" steppers />   // "1250"
<MoneyInput label="Total" value={{ amount, currency }} onChange={setMoney} base={{ currency: "INR", rate: "89.42", date: "28 Nov" }} />
<QuantityInput label="Net weight" value={{ value: "18.4", unit: "TNE" }} onChange={setQty} scale={3} />
<DateInput label="ETD" value="2026-12-04" onChange={setDate} />                    // ISO date, typed or picked
<DateTimeInput label="Cut-off" value={utcIso} onChange={setIso} timeZone="Asia/Kolkata" />  // stored UTC
<DateRange label="Period" value={{ from, to }} onChange={setRange} />
<PhoneInput label="WhatsApp" value="+496215550142" onChange={setPhone} defaultCountry="DE" />  // E.164
```

- `MoneyInput` allows the currency's ISO 4217 minor units (JPY 0, USD 2, BHD 3); extra digits are an error,
  never rounded. Base-currency equivalent with rate and date underneath.
- `QuantityInput` converts exactly when the unit changes (18.4 MT → 18,400 kg) and shows equivalents.
- `DateInput` accepts the locale's order ("2/12/2026"), month names, ISO, `today`, `tomorrow`, `+3`, `+2w`.
  Calendar: arrows, PageUp/PageDown, Home/End; first day of week from the locale; `marks` for deadlines.
- `TextInput`, `Textarea` (grows, `maxLength` counter), `EmailInput` (checks on blur), `PercentInput`,
  `Select` (type-ahead), `Combobox` (sync or async via `onQueryChange` + `serverFiltered`, `create` row),
  `MultiSelect` (chips, Backspace removes), `Checkbox` (indeterminate), `RadioGroup` (`variant="cards"`),
  `Switch` (applies immediately; use Checkbox inside forms that save later), `Segmented`, `Slider`, `FileDrop`.
- Helpers: `decimal` (`parseDecimal`, `add`, `mul`, `div`, `round` half-even, `formatDecimal`), `formatAmount`,
  `minorUnits`, `convertQuantity`, `unitLabel` (TNE → "MT", MTQ → "CBM").

## 5. Domain pickers and reference data

| Picker | Data | Notes |
|---|---|---|
| `CountryPicker` | `GET /reference/countries` (all ISO 3166) | flag, localised name |
| `CurrencyPicker` | `GET /reference/currencies` (all ISO 4217) | common first, minor units |
| `PortPicker` | `GET /reference/ports` (~300 major UN/LOCODEs in mock) | async, `country` filter |
| `IncotermPicker` | `GET /reference/incoterms` (2020) | risk/cost hint, sea-only warning |
| `HSCodePicker` | `GET /reference/hs` + `/reference/tariff/{country}` | WCO + national lines |
| `UnitPicker`, `PackagePicker`, `ContainerTypePicker` | units, package types, ISO 6346 | grouped |
| `PaymentTermPicker` | `GET /payment-terms` | |
| `PartyPicker` | `GET /parties` (name, tax ID, `role`) | inline "Add “X” as a customer" → `POST /parties` |
| `ContactPicker` | `GET /parties/{id}/contacts` | needs `partyId` |
| `ProductPicker` | `GET /products` | SKU, HS, DG |
| `UserPicker`, `UsersPicker` | `GET /workspace/members` | avatars, disabled members greyed |
| `RecordPicker` | `GET /search` (`types` filter) | value is `"<type>:<id>"` |

Hooks live in `lib/api/reference` (`useCountries`, `usePortSearch`, `useHsSearch`, `usePartySearch`, `useMembers`…).
Reference datasets are generated from the backend seed: `node lib/api/reference/scripts/gen-reference.mjs
../eximflow-backend` writes `data/*.json` (loaded lazily by the mock adapter only). Party/product/member/
payment-term/record searches call the owning domain's endpoint; in mock mode they use that domain's
`defineMockOp` handler once it registers one, else the small synthetic set in `lib/api/reference/fixtures.ts`.

## 6. Display

`Badge`, `Pill`, `Tag`, `StatusLabel` (`live` pulse), `Dot`, `PhasePill` (Planning … On hold), `TrackLanes`
(Ops · Documents · Money · Regulatory pips), `DocPips`, `RouteBar`, `Ring`, `Countdown` (> 48 h ink, ≤ 48 h warn,
≤ 6 h/missed block; place and viewer time zones on hover), `MoneyText` (exact, code muted after, `base`,
`accounting`, `compact` with exact in tooltip), `QuantityText` (conversions on hover, "80 drums"), `RefChip`
(copy; `href` opens), `PartyChip` (SVG flag, role, outside icon), `PersonChip`, `Avatar`/`AvatarGroup`,
`Flag`, `KeyValueList`, `Timeline`, `DiffView` (old → new), `Stat` (delta coloured by whether up is good +
sparkline), `EmptyState` (`drawing="ship|doc|inbox|…"` + one sentence + next action), `ErrorState`, `Skeleton`,
`SkeletonText`, `Callout` (info/warn/block/ok), `Banner` (page-level).

## 7. Overlays and toasts

- `Dialog` (native `<dialog>`: focus trap, Esc, top layer; bottom sheet on phones) with `title`, `description`,
  `footer`, `size` sm/md/lg/xl; `DialogBody`, `DialogFooter` (primary last; stacked full-width on phones).
- `ConfirmDialog` — `typeToConfirm="IMP-0042"` for destructive and irreversible actions.
- `Drawer` 480 / 720 / 960 (`size` sm/md/lg), full screen on phones, `actions` in the header, `modal={false}` for a
  preview beside a list. Focus starts on the panel and returns to the trigger. (`Sheet` is the legacy wrapper.)
- `Popover`, `Tooltip` (`shortcut`), `DropdownMenu` and `ContextMenu` from one `MenuEntry[]` (items, checks,
  labels, separators, submenus, `tone: "danger"`). CommandPalette belongs to the shell.
- `const toast = useToast(); toast("Archived 3 parties", { undo: restore })` — undo shows a countdown bar;
  `tone` ok/info/warn/block, `description`, `action`. `DialogFooter` (drawers and sheets, and dialogs whose footer reaches
  the bottom) lifts the toast stack above itself while it touches the viewport bottom (`--toast-lift`), so a toast never
  covers the primary button. A modal `Dialog` (native `<dialog>`, top layer) still hides toasts behind its backdrop (filed separately).

## 8. Charts and map (lazy)

Charts follow the dataviz rules: fixed categorical order (validated palette, light and dark), ≤ 24 px bars with
4 px rounded ends, 2 px lines, hairline grid, one axis, legend for ≥ 2 series, hover/focus tooltip (← → keys),
and **Show table** on every chart. Pass `format` for values.

```tsx
<BarChart title="Export value by month" categories={months} series={[{ key: "eu", label: "Europe", values }]} format={usd} stacked />
<LineChart … /> <AreaChart … /> <DonutChart title="Receivables by currency" items={[{ key, label, value }]} />
<WorldMap title="Vessels this week" ports={[{ code, name, lat, lon, tone }]} vessels={[{ id, name, from, to, progress }]} onSelectPort={…} />
```

## 9. Documents

- `PdfViewer src title boxes activeBox onBoxClick` — pdf.js, lazy; pages render as they scroll in; zoom (fit,
  ±, ⌘±/⌘0); evidence boxes are normalised `[x0, y0, x1, y1]`. The worker is `public/pdfjs/pdf.worker.min.mjs`
  (copy it again if you bump `pdfjs-dist`).
- `FieldList` — read values with confidence bars, mismatch/missing status; ↑/↓, Enter (show evidence), E (edit).
  Pair with `PdfViewer` through `active` / `activeBox`.
- `DocumentPaper` — generated preview on white paper (letterhead, parties, facts, lines with HS, totals, notes,
  `draft` watermark, `locale` for the buyer's language, `highlight` a field). Print layouts are the print module's.
- `Uploader upload={fn}` — multiple files, progress, cancel, retry, document-type detection from the name
  (`detectDocKind`), type editable per file. `mockUpload` is the default.

## 10. AI primitives

Gate AI surfaces with `useAiFeature(key)` / `useAiEnabled()` (lib/api/me); `DraftWithAiButton` does this itself
and renders nothing when AI is off. Never say "agent" — desks, jobs, "Suggested by AI".

- `AiMark`, `AiLabel` ("Suggested by AI", "Read by AI"), `Confidence value={0.97}` ("97% confident"; below 90 %
  warn + "Check this").
- `EvidenceLink evidence={…}` opens the document at page + box (`/documents/{id}?page=&box=`) or the message with
  the quote (`/inbox?message=&quote=`); `onOpen` to drive a viewer beside the form instead.
- `ExplainPopover` — "Why?": one or two sentences, sources, provenance (model, prompt, run) in a disclosure.
- `SuggestionField` — ghost value in an empty field: **Tab** accepts, **Esc** rejects, typing edits; a different
  value gets an Accept/Reject bar. `render` wraps any control (pickers, money). `suggestion={null}` when AI is off.
- `DraftWithAiButton formKind="quotation" current={values} onApply={(values) => form.set(values)}` →
  `POST /ai/drafts` (`// MOCK:` until the endpoint ships) → `DraftReviewDialog` field by field (low confidence
  unticked) → applied values go into the form; nothing saves itself. Mock drafts: `registerDraftFixture(kind, fn)`.
- `ApprovalCard` — what will happen, to whom, why, amount, evidence, risk flags, policy (`AutonomyBadge`);
  focused card: **A** approve, **E** edit, **R** reject with reason; undo countdown, then "Sent for you".
- `AiActivityItem`, `AutonomyBadge level="always_ask|ask_if_unsure|act_then_tell|never"`.

## 11. Testing

Component tests sit in `components/ui/__tests__`, `components/ai/__tests__`, `lib/api/reference/__tests__`.
Import `components/ui/__tests__/helpers` for jsdom gaps (ResizeObserver, pointer capture) and its `Providers`
(query client + toasts). `i18n-keys.test.ts` fails when a literal `t("…")` key is missing from `ui.json`.
The catalogue's Playwright spec is `tests/e2e/f0-ui.spec.ts` (keyboard paths, theme/density/RTL, drawer focus).

## 12. Dependencies

`radix-ui` 1.8.1 (MIT; Popover, Tooltip, menus, Dialog for Drawer, Checkbox, Radio, Switch, Slider),
`country-flag-icons` 1.6.20 (MIT; SVGs served from `public/flags`), `pdfjs-dist` 6.5.438 (Apache-2.0; lazy).
Charts and the map are hand-built SVG (no chart library).
