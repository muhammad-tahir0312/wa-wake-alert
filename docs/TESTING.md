# Manual test plan

WhatsApp Web can't be tested automatically, so run this plan once after
installing, and again after any WhatsApp or extension update. It uses only
your own accounts.

## What you need

- **Account A**: the account logged in to WhatsApp Web on the computer. This
  is the one being watched.
- **Account B**: a second account of yours on another phone. In the steps
  below it plays the watched contact, called "Alice (Manager)" here.
- **Account C (optional)**: a third account or phone used as the wake target,
  called "My 2nd phone" here. If you only have two accounts, Account B can be
  the wake target too, but then use a different chat (for example a group)
  as the watched chat, because the target can't also be a watched chat.

In Account A's contacts, save B and C under names you will recognise. The
extension matches chats by the **name shown in WhatsApp Web's chat list**.

## 0. Install and baseline

1. Load the extension (README > Install). Open WhatsApp Web with Account A
   and click once inside the tab.
2. Open the extension popup. It should say "WhatsApp Web logged in" (after a
   few seconds), and the badge should show `OFF`.
3. **Allow the microphone once.** WhatsApp Web won't place a call until the
   browser grants it microphone access, and nobody will be awake to click
   "Allow" at night. While you're at the computer, place one manual voice
   call from WhatsApp Web, click **Allow** in the browser's permission prompt
   (or set Microphone to Allow in the site settings left of the address
   bar), then hang up.
4. Go to **Settings > Diagnostics > Selector check** and click **Run check**. At least `chatList`,
   `chatRow`, `rowTitle` and `searchBox` should be **found**. If they aren't,
   the selectors need updating (README > Updating selectors).

## 1. Configure

1. Under **Watched chats**, start typing B's name. It should be suggested.
   Add it, and leave its **Messages** and **Calls** switches on.
2. Under **Wake target**, enter C's name exactly as shown. Set the action to
   **Voice call**.
3. Set **Call attempts = 2**, **Gap = 20 s** and **Ring time = 15 s** so the
   test runs quickly.
4. Set **Cooldown = 1** minute.
5. Check that no warnings show at the top of the page.

## 2. Test wake-up (no trigger needed)

1. In the popup, click **Test wake-up**, then click again to confirm.
2. Expected: WhatsApp Web searches for C, opens C's chat (it must be C, not a
   similarly named chat), and starts a voice call. C's phone rings, the
   badge shows `WAKE`, a notification appears, and the siren plays.
3. Don't answer. After about 15 s the call should be ended, and about 20 s
   later a second call should start. After the second attempt it stops and
   the log shows `finished: exhausted`.

If WhatsApp shows "get the app for calling", browser calling isn't
available. Switch the action to **Send a message** and repeat.

## 3. Real trigger: message

1. Switch **Armed** on (popup). The badge shows `ON`.
2. From B's phone, send a WhatsApp message to A. **Don't open B's chat in
   WhatsApp Web.**
3. Expected within a couple of seconds: the log shows "Wake-up triggered -
   Alice (Manager) - message", and C gets called.
4. Answer the call on C. Expected: no further attempts. The log shows
   `finished: answered`, and the siren stops.
5. Check that B's message is still **unread** in WhatsApp Web. The extension
   must not have opened B's chat.

## 4. Stop button

1. Wait until the cooldown (1 min) has passed, then send another message
   from B.
2. While C is ringing, press **Stop** in the popup.
3. Expected: the call ends at once, no further attempts happen, the siren
   stops, and the badge goes back to `ON`.

## 5. Cooldown

1. Send two messages from B within one minute (after the cooldown from step 4
   has expired).
2. Expected: only the first one triggers. The log shows the second as
   "Ignored - message: cooldown".

## 6. Calls as trigger

1. In Settings, untick **Messages** for B (keep **Calls**).
2. Send a message from B. Expected: "Ignored - message: messages-off".
3. Voice-call A from B and let it ring. Don't answer it on the computer.
   Expected: "Wake-up triggered - call" (from the incoming-call screen or the
   missed call). The extension must **not** answer or decline B's call.

## 7. Keyword filter

1. Tick **Messages** again and set B's keywords to `urgent`.
2. Send "hello" from B. Expected: "Ignored - message: no-keyword".
3. Send "URGENT please" from B. Expected: a trigger.

## 8. Active hours

1. Turn on **Only during active hours** and set a window that **doesn't**
   include the current time.
2. Send a message from B. Expected: "Ignored - message: outside-schedule".
3. Change the window to include now. Send again. Expected: a trigger.
4. Restore the setting you want, for example 23:00 to 08:00.

## 9. Watchdog

With the extension armed and **Health watchdog** on:

1. **Tab closed**: close the WhatsApp Web tab. Within about 1-2 minutes, a
   notification should say WhatsApp Web isn't open, and the badge shows `!`.
   Reopen the tab, and the badge returns to `ON` within a minute.
2. **Logged out**: on a test session you don't mind re-linking, log out of
   WhatsApp Web so the QR code shows. Expected: a "logged out" notification.
   Log back in.
3. **Extension reloaded**: reload the extension in `chrome://extensions`
   without reloading the WhatsApp tab. Expected: a "not responding"
   notification. Reloading the WhatsApp tab fixes it.

## 10. Message action

1. Set the action to **Both** (message, then voice call), with message text
   `WAKE UP ({contact})`.
2. Use **Test wake-up**. Expected: C receives "WAKE UP (a test)", then gets
   called.

## Clean up

- Put the escalation back to your real values (for example 4 attempts,
  60 s gap, 45 s ring).
- Use **Export settings** to keep a backup.
- Leave it **Armed**, with the WhatsApp tab open and the computer set not to
  sleep.
