# Safari (macOS)

Safari Web Extensions must ship inside a macOS app made with Xcode. That
can't be done on Linux, so this has **not been built or tested**. The
extension code avoids Chrome-only APIs: it uses the `chrome.*` namespace,
plays audio from the content script instead of `offscreen`, and guards
`chrome.notifications`.

## Requirements

- A Mac with macOS 14 or newer and Safari 17 or newer.
- Xcode (free from the App Store), opened once so it can install its
  components.
- An Apple ID. The free "Personal Team" is enough for running the app
  locally.

## Steps

1. Copy this repository to the Mac (for example with `git clone`).
2. In Terminal, from the repository folder, run:

   ```sh
   xcrun safari-web-extension-converter extension \
     --app-name "WA Wake Alert" \
     --bundle-identifier com.example.wawakealert \
     --macos-only \
     --copy-resources \
     --project-location ../wa-wake-alert-safari
   ```

   The converter may warn that `notifications` isn't supported. That is
   expected.
3. Xcode opens the generated project. If it doesn't, open
   `../wa-wake-alert-safari/WA Wake Alert/WA Wake Alert.xcodeproj`.
4. In Xcode, select the **WA Wake Alert** project, then the **Signing &
   Capabilities** tab. Choose your **Team** (Personal Team) for both the app
   target and the extension target.
5. Choose **Product > Run** (Cmd+R). A small app window opens. You can leave
   it open or close it.
6. In Safari: **Settings > Advanced**, then tick **Show features for web
   developers**. Then allow unsigned extensions: on Safari 17 and newer
   this is the **Allow unsigned extensions** checkbox in **Settings >
   Developer**; on older Safari it is **Develop > Allow Unsigned
   Extensions**. You must repeat this after every Safari restart for
   locally signed builds.
7. **Safari > Settings > Extensions**: enable **WA Wake Alert**. Under
   website access, set `web.whatsapp.com` to **Allow** (Always Allow).
8. Open <https://web.whatsapp.com>, log in, click once inside the page, then
   follow [TESTING.md](TESTING.md).

To update after changing the code, run the converter again (or replace the
copied `Resources` folder in the Xcode project), then press Cmd+R.

## Known Safari differences

- **No desktop notifications**: Safari doesn't implement
  `chrome.notifications`. Wake-ups still run, the siren still plays in the
  WhatsApp tab, and the badge still updates. Watchdog problems show only in
  the badge (`!`) and the popup.
- **Audio autoplay** is stricter. Click inside the WhatsApp tab after loading
  it, or the siren may stay silent.
- Safari may suspend background tabs more aggressively. Keep the WhatsApp tab
  in its own window, not minimised.
- **Calling from WhatsApp Web** may not be offered in Safari at all. In that
  case use the **Send a message** action.
- Module service workers (`"type": "module"`) need a recent Safari; this
  is unverified, so check the Safari console for a background-page error
  first if nothing works.
