# WA Wake Alert

A small browser extension that keeps an eye on your logged-in **WhatsApp Web**
tab. When a contact you chose messages or calls you, it wakes you up by
**calling (and/or messaging) another WhatsApp account you pick**, for example
your second phone, from that same WhatsApp Web session.

> **Unofficial.** This project is not affiliated with, endorsed by or
> connected to WhatsApp or Meta Platforms, Inc. "WhatsApp" is a trademark of
> its owner and is used here only to describe what the extension works with.

Built for Chrome and Brave (Manifest V3). A Firefox 128+ package is
generated from the same code. The code is written to be Safari-compatible,
but Safari needs a Mac to wrap it in an app (see
[docs/SAFARI.md](docs/SAFARI.md)).

> **Status: version 0.1.0, in use on live WhatsApp Web (Brave).** Chat
> loading, matching and Test wake-up were checked against the real site and
> fixed where it differed from the test fixtures. Detecting incoming and
> answered calls hasn't been seen live yet. Run
> [docs/TESTING.md](docs/TESTING.md) once before relying on it.

## About

WA Wake Alert is a hobby project by **Muhammad Tahir**, an AI automation
engineer ([@muhammad-tahir0312](https://github.com/muhammad-tahir0312)).

I built it to solve a problem of my own. Some nights I'm waiting for an
important message from work on WhatsApp Web, but I need to sleep, and a quiet
laptop notification won't wake me. So I made the browser do the waiting.
When someone I care about messages or calls, the extension calls my other
phone until I pick up.

It's free and open source, so if you have the same problem, I hope it helps
you too. Suggestions and contributions are welcome (see
[Contributing](#contributing)).

## Screenshots

All names are placeholders. Every page has a light and a dark theme that
follows your system setting.

### Popup

| Armed and watching | Wake-up running | First run |
|:---:|:---:|:---:|
| <img src="docs/screenshots/popup-armed-light.png" alt="Popup: armed, WhatsApp Web logged in, watching 3 chats, recent activity" width="250"> | <img src="docs/screenshots/popup-waking-light.png" alt="Popup during a wake-up: attempt progress and a large Stop button" width="250"> | <img src="docs/screenshots/popup-first-run-light.png" alt="Popup on first run with a setup checklist" width="250"> |
| **Dark theme** | **Confirm Test wake-up** | **WhatsApp tab not open** |
| <img src="docs/screenshots/popup-armed-dark.png" alt="Popup in dark theme, armed" width="250"> | <img src="docs/screenshots/popup-confirm-test-light.png" alt="Popup asking to click again within 5 seconds to confirm the test wake-up" width="250"> | <img src="docs/screenshots/popup-no-tab-light.png" alt="Popup warning that the WhatsApp Web tab is not open, with a button to open it" width="250"> |

### Settings page

<img src="docs/screenshots/options-top-light.png" alt="Settings page: side navigation, status bar with arm switch, watched chats with Messages and Calls switches and keyword chips" width="820">

<details>
<summary>More settings screenshots (dark theme, full page, first run, narrow window)</summary>

| Dark theme | First run |
|:---:|:---:|
| <img src="docs/screenshots/options-top-dark.png" alt="Settings page in dark theme" width="400"> | <img src="docs/screenshots/options-first-run-light.png" alt="Settings page on first run with empty states" width="400"> |

| Full page (light) | Full page (dark) | Narrow window |
|:---:|:---:|:---:|
| <img src="docs/screenshots/options-light.png" alt="Full settings page in light theme: watched chats, wake target, escalation, active hours, alerts, event log, diagnostics, backup" width="270"> | <img src="docs/screenshots/options-dark.png" alt="Full settings page in dark theme" width="270"> | <img src="docs/screenshots/options-narrow-light.png" alt="Settings page in a narrow window with tabs instead of side navigation" width="200"> |

Validation and feedback states: [options-states-light.png](docs/screenshots/options-states-light.png).

</details>

Regenerate them with `npm run screenshots` (headless Chromium, throwaway
profile, no websites opened).

## Features

- **Watched chats**: add any number of contacts or groups by display name.
  The name field suggests chats the extension has seen in your chat list, and
  free text works too. For each chat you choose what triggers the alarm:
  **messages**, **calls** (incoming or missed, voice or video), or both. You
  can also give each chat an optional **keyword filter**.
- **Wake target**: one chat to contact (for example "My 2nd phone"). The
  action can be a **voice call**, **a message** (with your own text, where
  `{contact}` is replaced by the chat's name), or **both** (message first,
  then calls).
- **Escalation**: number of call attempts (default 4), gap between attempts
  (default 60 s) and ring time per attempt (default 45 s). It stops as soon as
  a call is answered (the call timer appears) or you press **Stop**.
- **Arm/disarm** switch in the popup and options page. The toolbar badge
  shows `ON`, `OFF`, `WAKE` (wake-up running) or `!` (problem with the
  WhatsApp tab).
- **Extra wake signals**: a desktop notification, plus a loud siren played in
  the WhatsApp tab (generated with Web Audio, no sound files).
- **Active hours**, for example only between 23:00 and 08:00. The window can
  wrap past midnight.
- **Cooldown**: more messages from the same chat won't trigger again within
  N minutes. A new call from them still does (a repeat call usually means
  it's urgent). One call reported several ways counts once.
- **Health watchdog**: once a minute while armed, it checks that the WhatsApp
  tab is open, logged in and responding. If not, you get a notification
  (repeated at most every 30 minutes) and the `!` badge.
- **Event log**: the last 200 events, holding only the chat name, event type
  and time. Includes a **Test wake-up** button with a two-click confirmation.
- **Export/import** settings as JSON.
- **Selector check** (diagnostics): shows which WhatsApp Web selectors
  currently match in your tab, which helps after a WhatsApp update.

## How it works

The content script runs only on `https://web.whatsapp.com/*`. It does not
poll on a timer: a `MutationObserver` re-reads the chat list whenever
WhatsApp changes the page (at most every 0.4 s), so new activity is noticed
within about a second while the tab is open. The first 10 seconds after the
tab loads only record a baseline, so old unread chats don't fire. A separate
watchdog runs every minute to check the tab is still open and logged in. A chat
triggers when its **unread counter goes up**. If the row's preview says
"Missed voice/video call" or shows a missed-call icon, the event counts as a
call; otherwise it counts as a message. The incoming-call overlay is also
detected. It never opens a watched chat, so nothing gets marked as read.

Chat-name suggestions come from **Load chats from WhatsApp** (it also runs
automatically on the first settings visit). WhatsApp only draws the chats
on screen, so the extension brings the WhatsApp tab to the front for a few
seconds, scrolls the list once, collects every name and restores the scroll
position.

To wake you, it types the target's name into WhatsApp's search box (without
emoji, which WhatsApp search ignores), opens the chat whose name matches
**exactly** (it refuses if there is no match or more
than one), checks the chat header again, then clicks the voice-call button.
After the ring time it clicks "End call". It never answers or declines
incoming calls, and it never messages or calls anyone except the wake target.

## Install

### Chrome / Brave (and other Chromium browsers)

1. Download or clone this repository.
2. Open `chrome://extensions` (Brave: `brave://extensions`).
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select the `extension/` folder.
5. Pin the extension and open **Settings** from its popup.

No build step is needed. To make a zip, run `npm run package`; it writes the
zips to `dist/`.

### Firefox (128 or newer)

1. Run `npm run package`. This creates `dist/wa-wake-alert-<version>-firefox.zip`,
   which has a Firefox-specific manifest that uses `background.scripts`.
2. Open `about:debugging#/runtime/this-firefox` and click **Load Temporary
   Add-on...**, then select that zip.
3. Firefox asks for host permissions in MV3. Open `about:addons`, then WA
   Wake Alert, then **Permissions**, and allow `web.whatsapp.com`.

Temporary add-ons are removed when Firefox restarts. A permanent install
needs signing by Mozilla, which this project does not do.

### Safari (macOS)

See [docs/SAFARI.md](docs/SAFARI.md). It needs a Mac with Xcode.

## Usage

1. Open <https://web.whatsapp.com> and log in. Keep that tab open (pinning it
   helps). Click anywhere in the tab once so the browser allows it to play
   the alarm sound.
2. In **Settings**:
   - add the chats to watch, for example "Alice (Manager)";
   - set the **wake target**, for example "My 2nd phone", and the action;
   - adjust the escalation, cooldown, active hours and alerts if you want.
3. **Allow the microphone for web.whatsapp.com** before you rely on it:
   place one manual call from WhatsApp Web and click **Allow** in the
   browser's prompt. Without that, calls at night stall on a permission
   prompt nobody is awake to click.
4. Use **Test wake-up** (click twice) to check that the target really gets
   called.
5. Switch **Armed** on. The badge shows `ON`.
6. When a wake-up runs, the badge shows `WAKE`. Press **Stop** in the popup to
   end it.

See [docs/TESTING.md](docs/TESTING.md) for a safe step-by-step test plan.

## Permissions and why they are needed

| Permission | Why |
|---|---|
| `storage` | Saves your settings, the small event log and the list of seen chat names in `chrome.storage.local` on this computer (never `sync`). |
| `alarms` | Runs the once-a-minute health watchdog, even after the service worker has been stopped. |
| `notifications` | Shows the "WAKE UP" and "WhatsApp tab problem" desktop notifications. It is optional at runtime, and Safari doesn't support it. |
| Host `https://web.whatsapp.com/*` | Runs the content script on WhatsApp Web, and lets the service worker find the WhatsApp tab (`tabs.query` by URL) and message it. No other site is accessed. |

Deliberately **not** requested: `tabs`, `scripting`, `activeTab`,
`offscreen`, `<all_urls>`, `webRequest`, `downloads`. There are no
`web_accessible_resources` and no `externally_connectable`, so web pages
cannot reach the extension.

## Privacy

- **No network requests at all.** There is no analytics, telemetry or remote
  code. The extension pages have a strict CSP (`default-src 'none';
  script-src 'self'; connect-src 'none'; ...`). `npm run validate` scans the
  source for `fetch`, `XMLHttpRequest`, `WebSocket`, `eval`, `innerHTML` and
  remote URLs, and fails if it finds any.
- **Message contents are never stored.** The preview text of a new message is
  passed to the service worker only to check your keyword filter, and then
  discarded. The event log stores just the chat name, the event type, a short
  status code and the time. Activity from chats you don't watch isn't logged.
- **Stored locally**: settings, the last 200 log entries, and up to 500 chat
  names seen in your chat list (used for name suggestions). You can clear the
  log and the seen names in Settings. Exports contain settings only.
- Chat names and message text are treated as untrusted. They are shown only
  through `textContent`, never `innerHTML`.

## Limitations

- **The computer must stay awake**, with the browser running, the WhatsApp Web
  tab open and logged in. Sleep or hibernation stops everything. On laptops,
  disable sleep while plugged in.
- **Calling from WhatsApp Web must work in your browser.** If WhatsApp shows
  "get the app for calling" instead of a call button, only the message action
  can work.
- **WhatsApp changes its web page often.** Selectors can break after an
  update, and detection or calling will then stop working until the
  selectors are updated (see below). The watchdog only checks that WhatsApp
  is logged in; it can't tell if a selector broke. Use the **Selector check**
  and a periodic **Test wake-up**.
- Text-based detection ("Missed voice call") assumes WhatsApp is set to
  English. Icon-based detection and unread counters work in any language.
- **Muted or archived chats** may not show unread counters in the main list,
  so they may not trigger.
- Browsers may block the alarm sound until you have interacted with the
  WhatsApp tab. Chrome throttles timers in tabs that have been hidden for a
  while, so ring and gap times can run late, by up to about a minute in the
  worst case. During a call or while the siren plays the tab is usually not
  throttled. Keeping the WhatsApp tab in its own window helps.
- **Leave the wake target's chat open** in WhatsApp Web, not a watched chat.
  A watched chat that is open on screen gets its messages marked as read
  immediately, so its unread counter never goes up and it won't trigger.
- For 10 seconds after the WhatsApp tab loads, the extension only records
  the chat list (while WhatsApp finishes syncing) and doesn't trigger.
- Whether a call was answered is detected by the call timer appearing. If
  WhatsApp opens the call in a separate window, the extension also checks
  there, but this is unverified on the live site.
- **Terms of service**: automating WhatsApp may conflict with WhatsApp's terms
  of service. Use this only on your own account, to contact your own other
  account, at your own risk. The authors accept no liability for missed
  alarms or account restrictions.

## Updating selectors

All WhatsApp DOM knowledge is in one file:
[`extension/content/selectors.js`](extension/content/selectors.js). Each key
has a list of CSS selectors that are tried in order.

1. Open WhatsApp Web, right-click the element that no longer works (for
   example the voice-call button), and choose **Inspect**.
2. Find a stable attribute. Prefer `aria-label`, `role`, `data-icon`,
   `data-testid` or `title`, and avoid generated class names like `_ak8i`.
3. Add the new selector at the **front** of that key's list and keep the old
   ones as fallbacks.
4. If the structure changed, update the synthetic fixtures in
   `tests/fixtures/`, then run `npm test`.
5. Reload the extension in `chrome://extensions`, reload the WhatsApp tab, and
   use **Settings > Diagnostics > Selector check > Run check** and **Test wake-up**.

## Development

```sh
npm ci              # dev tooling only; the extension has no runtime dependencies
npm run lint        # eslint (flat config, security rules)
npm test            # vitest + jsdom: logic, DOM fixtures, mocked chrome.* APIs
npm run validate    # manifest + forbidden-pattern checks
npm run smoke       # headless Chromium: loads the extension, checks the popup,
                    # options page and service worker (skips without a browser)
npm run screenshots # headless Chromium: writes docs/screenshots/*.png
npm run package     # dist/*-chrome.zip and dist/*-firefox.zip
npm run icons       # regenerate icons (Node built-ins only)
```

Layout:

- `extension/background.js`: service worker entry; logic is in `lib/controller.js`.
- `extension/lib/`: pure ES modules (settings, rules, log, text).
- `extension/content/`: classic content scripts sharing `globalThis.WAWA`
  (static content scripts can't be ES modules). Includes `selectors.js`,
  `detector.js`, `actions.js`, `escalation.js` (a pure state machine),
  `wake.js` (the runner), `alarm.js` and `main.js`.
- `extension/popup/`, `extension/options/`, `extension/ui/`: the UI, with no
  frameworks and nothing loaded from a CDN. `ui/base.css` is the design
  system (tokens for color, spacing, radius, shadow and type; light and dark
  themes; buttons, switch, segmented control, stepper, chip, card, pill,
  toast, empty state). `ui/icons.js` holds a small hand-drawn SVG icon set
  built with DOM APIs, and `ui/dom.js` the shared helpers and components.

## Contributing

Issues and pull requests are welcome.

- **WhatsApp changed its page and something broke?** Run the Selector check in
  Settings > Diagnostics. Open an issue with the result (it contains no
  personal data) or update `extension/content/selectors.js` (see
  [Updating selectors](#updating-selectors)).
- **Before opening a pull request**, run `npm run check` (lint, manifest
  validation, tests) and, if you changed the UI, `npm run smoke` and
  `npm run screenshots`.
- **Keep it private and local**: no network requests, no new permissions
  without a clear reason, and no real names or numbers in tests, fixtures or
  screenshots.

All changes are recorded in [CHANGELOG.md](CHANGELOG.md).

## Author

Developed by **Muhammad Tahir**, AI automation engineer:
[github.com/muhammad-tahir0312](https://github.com/muhammad-tahir0312).

## License

MIT © 2026 Muhammad Tahir. See [LICENSE](LICENSE).
