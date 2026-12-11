# Shell

The frame every screen renders inside: navigation, top bar, ⌘K, record lookup, search, notifications, the assist panel, shortcuts, layouts, access screens and system states. Everything lives in `components/shell/`; messages in `messages/en/shell.json` (namespace `shell`).

## Layouts

| Route group | Layout | What you get |
|---|---|---|
| `app/(app)/…` | `AppShell` | Sidebar (≥ 900 px) or bottom tabs, glass top bar, assist panel, palette, notifications, shortcuts, offline banner, route guard (permission + workspace on hold), 404 inside the shell |
| `app/(focus)/…` | `FocusShell` | No sidebar or top bar. ⌘K, shortcuts, offline banner and session handling stay. Render a `FocusBar` yourself |
| `app/(auth)/…` | none | Access screens: `/sign-in`, `/sign-up`, `/invite/[token]`, `/reset` (public paths in `lib/auth/config.ts`) |
| `app/(public)/…` | bare canvas | Share links (P1) and portals (P2) bring their own header |

A screen in `(app)` renders **one** `PageHeader` (it holds the page's single `<h1>`) and its content in `PageBody`:

```tsx
// SHP-01 Shipments
<PageHeader title={t("list.title")} meta={t("list.meta", { count })} actions={<ButtonLink href="/shipments?new=1" variant="primary">{t("list.new")}</ButtonLink>} />
<PageBody>…</PageBody>
```

- `PageBody width="wide" | "narrow" | "full"` (max 1480 / 1180 / none). Content centres on monitors; tables stay fluid.
- `PageHeader crumbs={…}` is only for phones: on desktop the top bar shows the trail from the URL. The `<h1>` is visible on desktop and screen-reader-only on phones when crumbs show.
- The top bar is sticky at 56 px. Anything you make sticky inside a page sticks to `top-14` (or `top-0` inside a scroll container of your own).

### Focus screens

```tsx
// SHP-11 Packing list builder
<FocusBar title={t("packing.title", { ref })} subtitle={shipment.customer} save={{ status: "saved", at: savedAt }} doneHref={`/shipments/${id}`} />
```

`save` is `idle | dirty | saving | saved (at) | error (retry)` and renders "Saved 2 s ago" / "Saving…" / "Unsaved changes" / "Couldn't save · Try again". Done is a button and ⌘⇧↵.

## Navigation (`components/shell/nav.ts`)

One list, written once: every route from SCOPE_OF_WORK §6 and SCREEN_INVENTORY, grouped Home · Sell · Buy · Ship · Money · Masters · Insights · AI · Settings. **Don't edit entries.** If your route is missing, add one line to the right group (additive):

```ts
{ id: "lots", href: "/stock/lots", icon: "stock", permission: "trade:read", screens: ["STK-02"] },
```

and its label in `messages/en/shell.json` under `nav.<id>`. Fields:

- `permission` hides the item for roles without it **and** guards the route: the shell renders "No access" (ST-03) instead of your page, naming the permission and who can grant it. You still gate actions inside the page with `usePermission` / `<Can>`.
- `ai: true` shows the item only when the AI layer is on (`GET /ai/features`). The whole AI group disappears with AI off.
- `count` shows a badge (`approvals`, `tasks`, `inbox`, `notifications`), from core's nav counts and `GET /notifications`.
- `match` lights the item for legacy paths too (`/orders` → Sales orders).

Breadcrumbs come from the path: `Ship › Shipments › EXP-0418`. Name the record when it loads:

```ts
useBreadcrumb(file ? `${file.ref} · ${file.customer}` : null);
```

That label also lands in ⌘K's "Recent".

A nav route without a page shows "*Pipeline* is on its way" inside the shell (the `(app)/[...missing]` catch-all), so links never dead-end while modules land. Adding your `page.tsx` replaces it.

## Top bar

Breadcrumbs · record lookup ("Type a number": `GET /lookup` for exact numbers, `GET /search` for the rest; Enter opens a single exact match) · ⌘K · "Waiting for you" approvals counter · notifications bell · Ask Purser (⌘J, AI on only) · help · user menu. On phones: brand + workspace, search (opens ⌘K full screen), approvals, bell, avatar.

## Shell surfaces from a screen

```ts
const shell = useShell();
shell.openPalette("EXP-");        // ⌘K with text
shell.openNotifications();        // SH-05 drawer
shell.openAssist("comments");     // assist panel on a tab
shell.openShortcuts();            // SH-09
```

### ⌘K actions

Add the actions your screen offers while it's mounted; they're searchable by label and keywords:

```ts
usePaletteAction({ id: "sales-new-quotation", label: t("actions.newQuotation"), keywords: t("actions.newQuotationKw"), icon: "plus", run: () => router.push("/sales/quotations/new") });
```

A typed number puts **Records** first; a question ("what could miss the vessel?") puts **Ask Purser** first; ⌘↵ always asks Purser.

### Keyboard shortcuts

Register shortcuts so they appear in the "?" dialog. Plain keys never fire while typing; mod-combos can opt in with `allowInInput`. Inside an open modal only mod-combos fire.

```ts
useShortcut({ id: "approvals-approve", keys: "a", group: "approvals", label: t("shortcuts.approve"), run: approveSelected });
useShortcut({ id: "lists-next", keys: "j", group: "lists", label: t("shortcuts.next") }); // listed only: your screen handles it
```

Keys: `mod+k` (⌘ on Apple, Ctrl elsewhere), `shift+n`, `?`, two-key sequences `g s`. Shell keys: ⌘K palette, ⌘J Purser, ⌘\ sidebar, ? shortcuts, ⇧N notifications, ⌘F find on page, `g h/t/i/s/d/p/m/a/,` go to.

### Assist panel slots

The 400 px panel has four tabs with quiet defaults: Purser, AI activity, Suggestions (AI on only) and Comments. Fill a tab for your screen by registering the same id; your version replaces the default while you're mounted:

```tsx
useAssistTab({ id: "comments", order: 40, label: t("comments.title"), count: unread, render: () => <Comments subject={{ type: "shipment", id }} /> });
useAssistTab({ id: "activity", order: 20, ai: true, label: t("ai.activity"), render: () => <AiActivity subject={…} /> });
```

It pushes content aside from 1280 px, overlays below that and is full screen on phones.

## States (`components/shell/states.tsx`)

| Id | Component | When |
|---|---|---|
| ST-01 | `NotFoundState` (via `notFound()`) | Unknown route or record. Call `notFound()` from a page; the shell keeps its frame |
| ST-02 | `ErrorScreen` | `app/(app)/error.tsx`: Try again + Report the problem, with the error reference |
| ST-03 | `<NoAccess permission="finance:read" what={t("…")} />` | Automatic for nav-gated routes; render it yourself for a gated record |
| ST-04 | `WorkspaceSuspended` | Workspace on hold (demo: `?workspace=suspended`, `?workspace=active`) |
| ST-05 | `ConnectionBanner` | Automatic: "You're offline…" then "Reconnecting…" and "Back online" |

`StateScreen` is the shared layout (icon, eyebrow, one `<h1>`, body, actions) for any other full-page state.

**Session expiry.** F0 core's `SessionGuard` shows "Sign in again" over the page on a 401. Register what a form would lose so it survives (`components/shell/system-banners`):

```ts
useUnsavedWork(`quote-${id}`, dirty ? draft : null);
// after signing in again, when the form mounts:
const saved = takeSavedDraft<Draft>(`quote-${id}`);
```

## Access screens

`/sign-in` (ACC-01: email, Google/SSO when configured, demo people per role; Clerk's widget when `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` is set), `/sign-up` (ACC-02: account, then company, country → home pack, base currency, trade roles), `/invite/[token]` (ACC-03; demo tokens `demo`, `expired`, `used`), `/reset` (ACC-04; `?token=` to choose a new password, `expired` to see that state). Workspace switcher (ACC-05) is in the sidebar head and the user menu.

## Search, notifications, profile

- `/search?q=&type=` (SH-04): `useSearchResults(q, types)` from `lib/api/search`; type chips filter server-side. Records open via `subjectHref(type, id)` (`components/shell/subject-links.ts`), the one map from a subject to its route. **Add your record route there** when your record page lands at a different path.
- Notifications (SH-05): `lib/api/notifications` (`useNotifications`, `useMarkNotificationRead`, `useMarkAllNotificationsRead`, optimistic). Items link to their subject.
- `/settings/profile` (SH-07): name and phone (`PATCH /me`), signature (`PUT /me/signature`), language and time zone (core `usePreferences`), theme and density, notification channels per kind and the daily digest (`/me/notification-preferences`), push on this device.

## PWA

`app/manifest.ts` (installable, shortcuts to Approvals, Shipments, Inbox, Tasks), icons in `public/icons/` (from the logo), `public/sw.js` (cache-first static assets, network-first pages with `/offline.html` fallback, push + notification click), registered in production (`NEXT_PUBLIC_SW=1` in dev). Push: `subscribeToPush()` / `unsubscribeFromPush()` in `components/shell/pwa.tsx`, using the public key from `get_push_config` (`lib/api/push/`; `create_push_subscription` / `delete_push_subscription`; no build-time key).

## Responsive behaviour

| Width | Shell |
|---|---|
| < 900 (phones, iPad portrait) | Top bar with brand, workspace, search, approvals, bell, avatar; bottom tabs Home · Tasks · Shipments · Inbox · More (sheet with every page); drawers full screen; targets ≥ 44 px |
| 900–1279 (iPad landscape, small laptops) | Sidebar collapsed to icons (tooltips, compact badges) unless the person expanded it; assist panel overlays |
| ≥ 1280 (MacBook, monitor) | Full sidebar; assist panel pushes content |
| TV (2560+) | Core's zoom rules scale everything |

⌘\ toggles the sidebar at any desktop width; the choice is remembered on this device.

## Testing

- `tests/e2e/routes.spec.ts` visits **every** `app/**/page.tsx`: 200, exactly one `<h1>`, no console errors, no horizontal scroll at 390 px, no "agent", axe clean (serious/critical). Dynamic routes need samples: add `tests/e2e/samples/<module>.json` with `{ "/shipments/[id]": ["EXP-0418"] }`. Findings in screens built before F0 are listed in `tests/e2e/known-issues.json`; fix yours and delete the line.
- `tests/e2e/shell.spec.ts` covers the shell's acceptance flows.
- Projects: `desktop` and `phone` by default (`pnpm e2e`); `pnpm e2e:matrix` adds `tablet-portrait` 768, `tablet-landscape` 1024, `monitor` 1920 and `tv` 2560.
