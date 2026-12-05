# Open questions and decisions made on your behalf

These are decisions I made while you were away. Change any of them as you
like.

## Decisions

1. **Trigger signal = unread counter goes up.** A preview or time change
   alone doesn't trigger, because your own outgoing messages and calls change
   those too. The downside: muted or archived chats that don't show an unread
   counter in the main list won't trigger.
2. **The first scan after the WhatsApp tab loads is a baseline.** Chats that
   were already unread when the page loaded don't trigger. A chat seen for the
   first time later triggers only if it has unread messages and sits in the
   top 6 rows (new messages move a chat to the top).
3. **"Quiet hours" is an "active hours" window**: alarms fire only inside it,
   and it is off by default. 23:00 to 08:00 means "only at night".
4. **Keywords are per watched chat.** An empty list means any message
   counts. Calls are never filtered by keywords.
5. **"Both" means message first, then calls.** The calls go ahead even if
   sending the message failed.
6. **A failed call attempt** (for example, button not found) still counts
   toward the attempt limit. The runner then waits for the gap and tries
   again.
7. **It won't call out while an incoming call is ringing.** Starting an
   outgoing call could implicitly decline the watched contact's call, so the
   extension waits up to 90 s for the incoming call to end. If it doesn't
   end, that attempt is skipped.
8. **Default cooldown is 10 minutes.** The default alarm sound is 30 seconds.
   The watchdog is on by default. The extension starts **disarmed**.
9. **Activity from unwatched chats is never logged**, for privacy. Up to 500
   chat names seen in the chat list are stored locally for autocomplete, and
   can be cleared in Settings.
10. **Importing settings never arms the extension.** The current armed state
    is kept.
11. **Test wake-up needs two clicks** within 5 s, because it really calls.
12. **Ambiguous target names abort.** If two chats have exactly the target's
    name, nothing is called. Rename one of them in your contacts.
13. **Firefox** gets a generated manifest at package time (`background.scripts`)
    instead of mixing keys in the main manifest. The Gecko ID is a
    placeholder (`wa-wake-alert@example.invalid`).
14. **License: MIT**, with "muhammad tahir" as the copyright holder. That name
    is already public as the git author. Change it if you prefer.

## Questions for you

1. **Does WhatsApp Web calling work in your Chrome?** WhatsApp has been
   rolling out browser calling gradually. If you see "get the app for
   calling", only the message action can work.
2. **Is the call UI inline or in a separate window?** I couldn't check this
   live. The code handles both, but "answered" detection (the duration timer)
   and the end-call button are unverified on the real site.
3. **Are the selectors still current?** They are based on recent WhatsApp Web
   markup patterns plus fallbacks, but untested live. After installing, run
   **Settings > Diagnostics > Selector check** and send me the result if keys
   like `searchBox`, `voiceCallButton` or `rowUnread` are "absent".
4. **Is your WhatsApp UI in English?** The text-based missed-call detection
   only matches English; the icon and unread-counter detection works in any
   language.
5. **Do you want a per-chat cooldown**, or a per-contact schedule, instead of
   the global ones?
6. **Is your browser's timer throttling a problem?** If ring or gap times
   run noticeably late with the tab in the background, tell me. A fix would
   be to drive timing from `chrome.alarms` (30 s minimum) or keep the tab
   audible.
7. **Should a watched contact's call also trigger when you answer it on
   another device?** Currently an incoming call triggers as soon as the
   ringing overlay appears (if "calls" is ticked for that chat).

## Answered by a live check (Dec 2026)

A read-only check of the selectors against a real, logged-in WhatsApp Web
tab (it counted matches only and clicked nothing) answered part of questions
1 and 3:

- **Browser calling works**: a manual voice call from WhatsApp Web in Chrome
  on Linux went through once microphone access was allowed.
- **These match on the live site**: chat list, chat rows, row names, row time,
  search box, open-chat header, the header's "Voice call" button, and the
  message composer.
- **Fixed after the check**:
  - the header's first `span[title]` is the "last seen ..." line, not the
    name;
  - emoji in names are `<img alt>`, and the row's `title` drops U+FE0F;
  - icons are `<svg><title>` elements, not `data-icon` attributes.
- **Still unverified**: unread badge, missed-call icon, incoming call,
  in-call timer and end-call button. None of these were on screen during the
  check, and verifying them needs a real call.

## Questions from the independent review

8. **Should disarming also stop a wake-up that is already running?** Today
   only **Stop** ends it; switching to Disarmed only prevents new ones.
9. **Should a declined call stop the escalation?** Declining on your phone
   proves you're awake, but the extension treats it as "not answered" and
   keeps calling until the attempts run out or you press Stop.
10. **Is your wake target's name unique?** If any group or chat has exactly
    the same name, every wake-up aborts as ambiguous, and that includes a
    group a stranger adds you to. A distinctive name such as "Wake target
    2nd phone" avoids this.
11. **Run the smoke test in CI?** GitHub's Ubuntu runners include Chrome, so
    `npm run smoke` would actually run there. It is left out of CI until one
    run has been seen to pass.
