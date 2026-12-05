# WA Wake Alert: status (read this first)

**How often does it check?** Continuously, not on a schedule. WhatsApp page
changes trigger a re-read (throttled to every 0.4 s), so activity is seen
within about a second while the WhatsApp tab is open. A one-minute watchdog
checks the tab is open and logged in.

## Status

| Area | Result |
|---|---|
| Required features (any number of watched chats with message/call triggers, a wake target with call/message/both, escalation, arm/disarm) | Done |
| Extras (active hours, cooldown, keywords, watchdog, siren + notification, event log, test wake-up, export/import, selector check, load all chat names with a searchable dropdown) | Done |
| Redesigned UI (design system, light/dark, accessible components) | Done; screenshots in `docs/screenshots/` |
| Owner's live test on WhatsApp Web (Brave): chat suggestions, Test wake-up | Working |
| Unit and DOM tests (jsdom, synthetic fixtures + live-layout regressions) | 134/134 pass |
| ESLint 10 (flat config) | 0 problems |
| `npm audit` | 0 vulnerabilities, no deprecated packages, all devDependencies on latest |
| GitHub Actions CI (lint, validate, test) | Green on every push |
| Real-browser smoke test (`npm run smoke`, headless, throwaway profile, no websites) | 23/23 pass on Chromium 157 **and Brave** (Chromium 158) |
| Live WhatsApp Web check: chat list, rows, names, search box (incl. its empty-label state), header name, Voice call and Send buttons, message-search hits, missed-call icon | Verified on the live page and fixed where it differed |
| Live check: unread badge, incoming-call overlay, in-call timer, end-call button | Not seen live (no such activity during checks); backup check added for unread |
| Firefox | Zip built by `npm run package`; not run in Firefox |
| Safari | Code is compatible; the Xcode wrapper needs a Mac (`docs/SAFARI.md`) |

## How to test

1. In Chrome or Brave, open `chrome://extensions` (Brave: `brave://extensions`),
   turn on Developer mode, click **Load unpacked** and choose the `extension/`
   folder.
2. Follow [docs/TESTING.md](docs/TESTING.md). Allow the microphone first, then
   run the Selector check and a Test wake-up, while you're awake and using
   your own accounts.

## Blockers and what you need to do

1. **Safari**: run the steps in `docs/SAFARI.md` on a Mac with Xcode.
2. **The call-related selectors** (answered, end call, incoming call) haven't
   been seen live. Run TESTING.md steps 2 to 6 once. If the
   Selector check or the log shows `no-end-button` or similar, update
   `extension/content/selectors.js` (README > Updating selectors).
3. **Background-tab timer throttling** can stretch ring and gap times. Keep
   the WhatsApp tab in its own window or pinned, and the laptop awake and
   plugged in.
4. **Answer the open decisions** in [QUESTIONS.md](QUESTIONS.md).

---

# Build report: WA Wake Alert 0.1.0

## What was built

A Manifest V3 extension in `extension/`, written in plain ES2022. It has no
build step, no frameworks and no runtime dependencies.

- **Content scripts** (`extension/content/`) are classic scripts that share
  `globalThis.WAWA`.
  - `selectors.js`: all WhatsApp DOM selectors, each with fallbacks
    (aria-label, role, `data-icon`, `data-testid`, ids), a diagnostics
    report, and update instructions.
  - `detector.js`: a read-only chat-list parser. Rows are ordered by their
    visual `translateY` position. It also detects unread counts, missed
    calls (by icon or text), the incoming-call overlay, the QR or logged-in
    state, and "call connected" (a duration timer). An unread-increase
    tracker turns successive scans into events, after a baseline scan.
  - `escalation.js`: a pure state machine (message, then call, ring, hang
    up, gap, and so on; it stops on answer or Stop).
  - `wake.js`: the runner. Timers use absolute deadlines. It watches for
    answered or declined calls, and an `AbortController` makes Stop cancel
    any action in progress.
  - `actions.js`: searches for the target, opens the chat whose name matches
    exactly, re-checks the header before every click, places the voice call
    (with a "Call" menu fallback), sends the message, and hangs up. It never
    clicks while an incoming call is shown.
  - `alarm.js`: a Web Audio siren.
  - `main.js`: a throttled `MutationObserver` plus messaging.
- **Service worker**: `background.js` wires up `lib/controller.js`, which
  handles trigger evaluation, the wake-up life cycle, the badge
  (ON/OFF/WAKE/!), notifications (guarded for Safari, with a Firefox
  fallback), the one-minute health watchdog through `chrome.alarms`, the
  seen-chat list and the capped log. It checks every message's sender:
  `wa:*` messages are accepted only from WhatsApp tabs, and `ui:*` messages
  only from extension pages.
- **Pure modules** (`extension/lib/`): settings defaults, validation,
  migration (v1 to v2), import/export; rules (watch match, per-chat toggles,
  keywords, active hours with midnight wrap, cooldown); the log, capped at
  200.
- **UI**: a popup (arm switch, status, Stop, Test wake-up with two-click
  confirmation, recent events) and an options page (watched chats with
  autocomplete from seen chats, per-chat toggles and keywords, target and
  action, escalation, filters and alerts, log, export/import, selector
  check). Both have labels, keyboard focus styles, dark mode and
  reduced-motion support.
- **Tooling**: ESLint 10 flat config with security rules, Vitest 5 with
  jsdom, `scripts/validate-manifest.mjs` (manifest rules plus a scan for
  forbidden patterns), `scripts/package.mjs` (a dependency-free zip writer
  producing Chrome and Firefox zips), `scripts/make-icons.mjs`, and GitHub
  Actions CI.
- **Docs**: README, docs/TESTING.md, docs/SAFARI.md, QUESTIONS.md, and this
  report.

## Features: done and not done

| Requirement | Status |
|---|---|
| Watched chats, autocomplete from seen chats plus free text, per-chat messages/calls toggles | Done |
| Wake target and action: call / message (custom text) / both | Done |
| Escalation: attempts 4, gap 60 s, ring 45 s; stops on answer or Stop | Done (answer detection unverified live) |
| Arm/disarm in the popup and the badge | Done |
| Notification plus alarm sound in the tab | Done (no notifications in Safari) |
| Active-hours window | Done |
| Keyword filter and cooldown | Done |
| Health watchdog (tab closed, QR, not responding) | Done |
| Event log (200, no message text) and Test wake-up | Done |
| Export/import JSON | Done |
| Chrome / Brave | Built for it (load unpacked); **never loaded in a browser** |
| Firefox | Generated package (`npm run package`); **never loaded in Firefox** |
| Safari | Code compatible; **packaging blocked** (needs a Mac and Xcode) |

## How to test

- Automated: `npm ci && npm run lint && npm run validate && npm test`.
- Manual: follow `docs/TESTING.md`, using two or three of your own accounts.

### Results at the time of the final push

- `npm run lint`: 0 problems.
- `npm run validate`: Manifest OK.
- `npm test` (at the first build): **10 files, 108 tests passed** (134 now; see the status table at the top). They cover settings and
  migration, rules, the log, the escalation machine, the runner (fake
  timers), the detector and actions on synthetic fixtures, content-script
  wiring, the controller with mocked `chrome.*`, the manifest and packaging,
  and popup/options smoke tests including an untrusted-name XSS check.
- `npm audit`: **found 0 vulnerabilities**. No deprecated packages are in
  the lockfile.

### Dev dependencies (latest majors, checked with `npm view`)

vitest 5.1.2, jsdom 31.0.1, eslint 10.16.0, @eslint/js 10.0.1, globals
17.15.0. CI uses actions/checkout@v7, actions/setup-node@v7 and Node `lts/*`.

## Blockers and what was not done

1. **Safari packaging**: `xcrun safari-web-extension-converter` needs macOS
   and Xcode. Exact steps are in docs/SAFARI.md.
2. **The extension was never loaded in any browser** (not allowed in this
   session). So these are all unverified: the browser accepting the
   manifest and CSP, the service worker starting, popup and options
   rendering, the badge and notifications. Only jsdom tests with mocked
   `chrome.*` APIs were run.
3. **CI status is unverified.** The workflow was pushed, but its run on
   GitHub wasn't checked; only `git ls-remote` was used.
4. **No live testing on WhatsApp Web**, by design: the live tab must not be
   touched. The selectors, whether the call UI is inline or in a popup
   window, and answered-call detection are **unverified on the real site**.
   The first real run (docs/TESTING.md, steps 0 and 2) is the critical check.
5. Firefox wasn't run; only the package and manifest transform are tested.
6. Not signed or published to any store.

## Late hardening (after review)

- The watchdog clears a wake-up whose tab was reloaded partway through
  (the tab reports `waking: false`), so later triggers aren't dropped as
  "already waking".
- The health alarm is re-checked on every service-worker start, not only on
  install or browser start-up.
- There is a 10 s settle window after the WhatsApp tab loads, so chats
  synced late don't fire.
- Timers re-arm with a single deadline `setTimeout` instead of a 5 s chain.
- `execCommand` is used only when the intended element has focus.
- Popup messages without a sender URL are accepted (Safari), but only when
  they come from no tab.

## Security self-review

| Check | Result |
|---|---|
| Permissions | `storage`, `alarms`, `notifications` only. No `tabs`, `scripting`, `activeTab`, `offscreen` or `<all_urls>`. Each is justified in the README. Enforced by the validator and a test. |
| Host permissions | Only `https://web.whatsapp.com/*`. Content scripts match only that. |
| CSP | `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`. No inline scripts or handlers (validator checks). |
| Network | None. `git grep` finds no `fetch`, XHR, WebSocket or sendBeacon in `extension/`; ESLint `no-restricted-globals` and the validator scan enforce this. No remote URLs or CDN assets. |
| eval / remote code | None. ESLint `no-eval`, `no-implied-eval` and `no-new-func`; the CSP forbids it as well. |
| innerHTML with untrusted data | None in `extension/` (ESLint `no-restricted-properties` plus the validator). All chat names are rendered with `textContent`, with a test using an `<img onerror>` name. `innerHTML` appears only in tests, loading local hand-written fixtures. |
| Exposure to web pages | No `web_accessible_resources`, no `externally_connectable`. Content code runs in the isolated world. The service worker rejects messages from other extensions and checks the sender type. |
| Data minimisation | `storage.local` only, never `sync`. The log stores only chat, type, detail code and time; message previews are used transiently for keywords and never stored (tested). Unwatched chats aren't logged. Seen names are capped at 500 and can be cleared. |
| Acting safety | Only the wake target is opened, called or messaged. An exact single name match is required, the header is re-checked before each click, the extension aborts on mismatch, never clicks during an incoming call, and Stop aborts in-flight actions (all tested). |
| Personal data in repo | `git grep` finds no phone numbers, emails or real names. Placeholders such as "Alice (Manager)" and "My 2nd phone" are used throughout. The commit author uses the GitHub noreply address. |
| Dependencies | Dev-only, latest majors, `npm audit` reports 0 vulnerabilities, `package-lock.json` committed. CI has `permissions: contents: read` and `persist-credentials: false`. |

## Independent review (second engineer)

**Checked:** every file in `extension/`, the docs' claims against the code,
permissions and CSP, message passing and sender checks, storage contents,
JSON import, target selection, loop and runaway behaviour, incoming-call
safety, the escalation machine and runner timers, service-worker state
(all wake state is in `storage.local`, not memory), the watchdog, active
hours across midnight, cooldown, Safari/Firefox guards, dependencies and CI.

**Confirmed fine:** permissions are minimal (`storage`, `alarms`,
`notifications`, one host); the CSP is strict; no network, `eval`,
`innerHTML` or remote code; only this extension's pages and WhatsApp tabs
can send `ui:*` / `wa:*` messages (no `externally_connectable`, no
web-accessible resources); no message text is stored; import is validated
and never arms; name matching is exact (no prefix match) and ambiguous
results abort; the target chat never triggers itself.

**Real browser smoke test (new, `npm run smoke`):** headless Chromium
157 (snap), throwaway profile, extension loaded with puppeteer-core 26
(no browser download). All 23 checks pass: no install warnings, manifest
errors or runtime errors in `chrome://extensions`; the service worker starts,
the badge reads `OFF` (and `!` when armed with no WhatsApp tab), the
watchdog alarm exists, and the granted permissions are exactly the three
above. The popup and options pages raise no console errors or CSP violations.
Adding a watched chat, setting the target and action and reloading keeps the
settings; values are clamped, an imported `<img onerror>` name is shown as
text, and Test wake-up refuses cleanly with no WhatsApp tab. No website is
opened. The content scripts were not run in a browser, because that needs
the real WhatsApp host; jsdom tests still cover them.

**Fixed:**

| Severity | Issue | Where |
|---|---|---|
| High | `placeVoiceCall` fell back to a page-wide search for the voice-call / Call-menu button, so it could click a call button that belongs to another chat. Now it only looks inside the verified target header. | `extension/content/actions.js` (placeVoiceCall) |
| Medium | `hangUp` relied only on the incoming-call container selector. If that missed on the live page, the incoming call's Decline button (often the same `call-end` icon) could be clicked. It now also refuses when any Accept control is present. | `extension/content/actions.js` (hangUp) |
| Medium | The watchdog's stale-wake timeout ignored the up-to-90 s incoming-call wait per attempt, so it could mark a running wake-up finished while the tab kept calling, which hid the popup's Stop button. It now asks the tab first, uses a generous bound, and sends `wake:stop` to a real runaway. | `extension/lib/controller.js` (checkHealth) |
| Low/Medium | Row position was the index among rendered rows, so scrolling the virtual list could make a never-seen unread chat far down count as a new message. The position now comes from the translateY offset. | `extension/content/detector.js` (readRows) |
| Low | A badge API failure could make an already-started wake-up report an error. Badge updates are now best effort. | `extension/lib/controller.js` (updateBadge) |
| Doc | Safari 17+ moved "Allow unsigned extensions" to Settings > Developer. | `docs/SAFARI.md` |

**Left (design-level or needs the live site):** see the new questions at
the end of QUESTIONS.md. In short:
- Disarming doesn't stop a wake-up that is already running.
- A declined call counts as "not answered", so calling carries on.
- `openChat` skips the ambiguity check when a chat with the target's name
  is already open.
- A group with exactly the target's name makes every wake-up abort.
- Two events in one scan both reach `startWake`; the second is refused
  harmlessly and logged as an error.
- All selectors and "answered" detection are still unverified live.
- Safari remains unbuilt.

**Dependencies:** `npm outdated` is clean, `npm audit` finds 0
vulnerabilities, and nothing is deprecated. eslint 10.16.0, @eslint/js
10.0.1, globals 17.15.0, jsdom 31.0.1, vitest 5.1.2 and the new
puppeteer-core 26.0.0 are all the latest. CI uses actions/checkout@v7 and
actions/setup-node@v7 (the current majors) with `contents: read` and
`persist-credentials: false`. The smoke test is not in CI, because GitHub
runners ship Chrome and that run hasn't been verified yet.
