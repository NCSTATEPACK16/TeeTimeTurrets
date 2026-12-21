# The iOS app (Stage 4b)

TeeTimeTurrets on iPhone and iPad is the same web build, run in a Capacitor shell (WKWebView). The
project is `ios/`, generated on 28 Nov 2026 by `cap add ios` with Capacitor 8.6.3. It uses Swift
Package Manager, so CocoaPods is not needed. The web build is copied into it by `cap sync` and is
not committed (`ios/.gitignore`).

An iPhone or iPad plays by touch, in the app as in Safari (shooting step 4, `BACKLOG.md` #34d):
no controller is needed. A paired pad still works, and takes over as soon as it sends input; the
next touch takes back. The "Connect a controller" card now shows only in the app on a device with
no touch screen (or on the web with `?pad=required`, to try it).

## What was built here, and what was not checked

The project was generated and edited in a Linux cloud session. **Nobody has built it in Xcode or
run it on a device yet.** Everything below is the first time it meets a Mac. If a step fails,
note what it said; the fix is likely small.

The sync was last run on 16 Dec 2026, in a cloud session, after the Range Cannon merged (#108).
It copied the cannon build into `ios/App/App/public`, the same files Netlify serves, and changed
no tracked file. It still has not been built in Xcode.

## First build on the Mac

Needs Xcode (current release), Node 22.12 or newer (Vite and Capacitor 8 require it), an Apple ID
signed into Xcode, and for TestFlight a paid Apple Developer Program membership.

1. Get `main` and its dependencies:
   ```
   git checkout main
   git pull
   npm ci
   ```
2. Build the game and copy it into the iOS project:
   ```
   npm run ios:sync
   ```
   This runs `npm run build` (typecheck, the web build and free drive) and then `cap sync ios`.
3. Open the project in Xcode:
   ```
   npm run ios:open
   ```
4. In Xcode, select the **App** target, then **Signing & Capabilities**:
   - Team: your team.
   - Bundle Identifier: change `com.teetimeturrets.app` to one you own, for example
     `com.<yourname>.teetimeturrets`. Change `appId` in `capacitor.config.json` to match, so the
     next `cap sync` keeps it.
5. Plug in the iPhone (or pick it over Wi-Fi), choose it as the run destination, and press Run.
   The first run asks you to trust the developer profile on the phone: **Settings › General ›
   VPN & Device Management**.
6. Optional, for the pad: pair the 8BitDo SN30 Pro in **Settings › Bluetooth**, using the pairing
   mode its manual gives for Apple devices. 8BitDo lists Apple support from iOS and iPadOS 16.3.
   Open the game and press any button: a page sees a controller only after one of its buttons is
   pressed. Without one, play by touch.

After any change to the game: `npm run ios:sync`, then Run again in Xcode. The app keeps the build
it was last synced with, so a change on `main`, the Range Cannon included, reaches it on the
first sync after the pull.

## Playing by touch

The game shows its touch controls from the start on an iPhone or iPad. A first match opens on a
CONTROLS card listing them; GOT IT dismisses it.

| Control | In a match |
|---|---|
| Left thumb, anywhere on the left half | Drive: the stick is centred where the thumb lands. Push up for throttle, sideways to steer. |
| BRAKE (right thumb, left of FIRE) | Hold to brake. |
| Right thumb, dragged on the right half | Side to side turns the cannon. Up and down moves the landing ring farther or closer. |
| FIRE (orange, bottom right) | A tap is one shot. Held, the putter streams, and the iron and driver fill the gauge round FIRE's rim: let go as it turns green for a FLUSH (+1 damage). Drag while holding to nudge the ring. |
| ✕ CANCEL (up and left of FIRE, while a gauge fills) | Let go of FIRE on it to back off the shot. |
| Chips above FIRE | Putter, iron, driver (locked until level 2); CADDIE on or off; MORTAR when one is earned (3 kills). |
| Tap a cart | On Beginner aim help, locks onto it. |
| ❚❚ and the horn (top left), MAP (by the minimap) | Pause, horn, course map. |

Nothing zooms, scrolls or pops a callout during a match; the menus scroll where they are taller
than the screen.

## Playing on the controller

Positions are the Gamepad API's `standard` mapping. The letters are the SN30 Pro's own, which are
Nintendo's: its bottom face button reads B and its right one reads A
(`src/input/gamepadMapping.ts`).

| Control | In a match |
|---|---|
| Left stick | Drive: up and down for throttle, side to side to steer. |
| Right stick | Side to side turns the cannon. Up and down moves the landing ring farther or closer. |
| R2 | Fire. A tap is one shot. Held, the putter streams, and the iron and driver fill the gauge: let go just as it fills for a FLUSH (+1 damage). |
| B (bottom) | Back off a held shot. |
| D-pad left, up, right | Putter, iron, driver. The driver unlocks at level 2. |
| L1, R1 | Previous club, next club. |
| L2 | Brake. |
| X (top) | Call in a Mulligan Mortar, earned at 3 kills. |
| Y (left) | Horn. |
| Select | Course map. |
| Start | Pause. |

In menus, the D-pad or the left stick moves the focus, A (right) presses, and B (bottom) goes
back. The match's controls card shows the controller's layout once the pad was the last input
used.

## TestFlight

1. In Xcode: **Product › Archive** (with "Any iOS Device (arm64)" as the destination).
2. In the Organizer that opens: **Distribute App › App Store Connect › Upload**.
3. In App Store Connect, create the app record if this is the first upload (the bundle id from
   step 4 above), wait for the build to process, then add yourself as an internal tester under
   **TestFlight**.

## When a mode does not start

The first iPad test (17 Dec 2026) found two things, and the game now covers both:

- **Free drive reopened the title.** The app's file server (Capacitor's router) answers any path
  with no file extension with the arena's `index.html`, so the Chill and Joyride link `drive/`
  loaded the title again. The link is now `drive/index.html` (`src/ui/title/titleConfig.ts`).
- **A match that failed to start left a frozen title or a black screen**, with the error only in a
  console nobody could see. The game now shows a TEEING OFF card while the course builds, and any
  failure on screen, with its error text and a way back to the menu (`src/ui/statusCard.ts`). A
  lost graphics context gets its own card with RELOAD.

If a card shows an error, photograph it. For the full console, `capacitor.config.json` sets
`ios.webContentsDebuggingEnabled`, so even a TestFlight build can be inspected:

1. On the iPad: **Settings › Apps › Safari › Advanced › Web Inspector** on.
2. Connect the iPad to the Mac with a cable.
3. On the Mac, in Safari: **Settings › Advanced › Show features for web developers**, then
   **Develop › (the iPad's name) › TeeTimeTurrets**. The Console tab shows the game's messages.

Turn `webContentsDebuggingEnabled` off before an App Store release.

## What the shell sets (`ios/App/App/Info.plist`)

| Key | Why |
|---|---|
| Landscape only, `UIRequiresFullScreen` | The game is landscape. |
| `UIStatusBarHidden` | Full screen. |
| `CADisableMinimumFrameDurationOnPhone` | Lets a ProMotion iPhone run above 60 Hz. Without it iPhones are held to 60. |
| `GCSupportsControllerUserInteraction`, `GCSupportedGameControllers` (ExtendedGamepad) | Declares controller support to iOS and the App Store. |
| `UIRequiredDeviceCapabilities`: `arm64` | The template said `armv7`, which no supported device is. |

## Icon and launch image

The icon is the Tee Time Links mark's sunset, pines and flag, full bleed, with "TeeTimeTurrets" on
its band. The launch image is the same mark as a sticker on cream. Both replaced the Capacitor
template's placeholders on 16 Dec 2026.

- Source: `art/brand/app_icon.py`, which writes `art/brand/app-icon.svg` and
  `art/brand/launch-splash.svg`. Edit the script, then run it as its docstring says.
- `node tools/appIcon.mjs` writes them into `ios/App/App/Assets.xcassets/` as RGB PNGs: the icon
  at 1024 px, and the launch image at 2732 px into all three of the Splash set's files. An icon
  with an alpha channel is rejected by App Store Connect, so neither has one, and
  `tools/appIcon.test.mjs` checks that.
- iOS rounds the icon's corners itself, so the art runs to the edges and the name stays clear of
  the rounding.
- The launch screen fills the display and crops what overhangs, so the sticker sits in the middle
  of the image.

## Controller focus

One more setting matters for the controller, and it is Capacitor's default rather than a plist
key. The bridge focuses the web view when it appears: `CAPBridgeViewController.viewDidAppear`
makes it first responder unless `initialFocus` is set to false. A WKWebView app can get no pad
input until its web view is first responder: WebKit bug 269292 reports exactly that, and Safari
avoids it by focusing its tab. Leave `initialFocus` alone. Turned off, a paired pad would do
nothing until the player touched the screen.

## To verify on the device (spec §6)

Fill these in on the first run. They decide whether a native controller plugin is needed.

| Question | Answer |
|---|---|
| Does the SN30 Pro show up in WKWebView's `navigator.getGamepads()`, with `mapping === "standard"`? | Open (needs a device). |
| Are its A and B where the game expects (A on the right, B at the bottom)? | Open. |
| Do Select and Start reach the page, or does iOS take them? Home is never bound. | Open. |
| Does the pad still drive the game after leaving the app, say to pair it in Settings, and coming back, without touching the screen? If only a tap brings it back, the web view lost focus, and the shell should refocus it whenever the app becomes active. | Open. |
| Range Cannon on the pad: does a tap of R2 fire at once, does holding R2 fill the gauge with the iron and driver, and does the right stick's up and down move the landing ring? | Open. |
| Does the game reach 120 Hz on a Pro iPhone, and when does the governor drop to 60 in a 3-minute match? The app has no URL bar, so measure in Safari on the same phone with `?perf&match=180`: the overlay's `frame` line and its `rate` line (`uncapped` or `locked60`). | Open. |
| Does `toktx` install on the Mac? | Open (Stage 4b slice 5). |
| Touch in the app: does the left thumb drive, the right thumb aim, FIRE fire and flush, CANCEL back off, and every chip work, with no zoom, scroll or callout? | Open (step 4; seen only in headless Chromium). |
| Touch with the notch and the home bar: does every control and the HUD sit inside the safe area in landscape, both ways round? | Open. |

One thing to know about 120 Hz: whether WKWebView's `requestAnimationFrame` runs at 120 Hz inside
an app also depends on iOS. If the perf overlay's frame time never drops below 16.7 ms on a Pro
iPhone, the web view is held to 60 whatever the plist says, and the governor has nothing to do.
