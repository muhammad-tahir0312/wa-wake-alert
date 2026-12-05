# Changelog

All notable changes to WA Wake Alert. Dates are in YYYY-MM-DD format.
The project follows [Semantic Versioning](https://semver.org/).

## [0.1.0] - 2026-12-05

First release. Built, reviewed and tested against live WhatsApp Web the
same day.

### Added
- **Watched chats**: any number of contacts or groups, each triggered by
  messages, calls or both, with an optional keyword filter.
- **Wake target**: call, message, or both. Escalates through repeated
  attempts (default 4, a minute apart, ringing 45 s each) and stops when you
  answer or press Stop.
- **Arm/disarm switch** with a toolbar badge (ON, OFF, WAKE, `!`).
- **Extras**:
  - active hours that can wrap past midnight;
  - a cooldown per chat;
  - a siren and desktop notification;
  - a one-minute watchdog for a closed or logged-out WhatsApp tab;
  - an event log that stores no message text;
  - a two-click Test wake-up;
  - JSON export/import;
  - a Selector check.
- **Load chats from WhatsApp**: collects every chat name, not just the ones
  on screen, and offers them in a searchable dropdown.
- **Redesigned interface**: a design system with light and dark themes and
  accessible components (switches, segmented controls, steppers, chips,
  toasts).
- **Engineering**: tests (jsdom plus synthetic fixtures), ESLint, a manifest
  and forbidden-pattern validator, a headless browser smoke test, a
  screenshot generator, and GitHub Actions CI.

### Fixed (found by testing on live WhatsApp Web)
- A repeat call 6 minutes after a wake-up was ignored because of the
  cooldown. Calls now get past the cooldown once the previous wake-up has
  finished. One call reported three ways (ringing panel, missed-call row,
  unread count) counts and logs once.
- "Both" placed the calls but never sent the message (`no-send-button`):
  typing doesn't register in a background tab. WhatsApp is now brought to
  the front when a wake-up starts, the message box is re-focused, and
  typing is checked, with paste and `beforeinput` fallbacks and one
  retry.
- Calls from watched contacts didn't trigger: WhatsApp doesn't always raise
  the unread count for a missed call. A new "Missed voice/video call"
  preview now triggers by itself (clock-time rows only, so the midnight
  "Yesterday" relabel can't fire). There is also a backup check for an
  incoming-call panel, found by its Accept and Decline buttons.
- The open chat's name was read from the "last seen" line instead of the
  header title.
- Emoji names: emoji are images, and WhatsApp's title attribute drops U+FE0F.
- WhatsApp search ignores emoji, so the extension now searches by the text
  part of the name.
- "Messages" search hits were mistaken for a second chat with the same name.
- Clicks on a chat row's outer element are ignored, so the extension now
  clicks the name inside the row.
- The search box loses its label once text is typed, and is sometimes
  re-rendered.
- Missed-call icons are drawn as SVG (`ic-phone-callback-filled`), not with
  `data-icon`.
- Chat collection ran in a background tab, where WhatsApp doesn't draw rows.

### Security
- Permissions limited to `storage`, `alarms` and `notifications`, plus the
  `https://web.whatsapp.com/*` host only.
- A strict CSP, no network requests, no `eval`, and no `innerHTML` with
  untrusted data.
- An independent review fixed a broad call-button lookup and hardened the
  hang-up guard against declining incoming calls.
