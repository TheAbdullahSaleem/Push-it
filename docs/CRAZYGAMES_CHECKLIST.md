# CrazyGames Basic Launch: Testing and Submission Checklist

Based on the CrazyGames developer documentation (docs.crazygames.com) as read on 2026-12-03:
- SDK intro / game module / data module / video ads
- Requirements: technical, gameplay, game covers, quality
- Basic Launch metrics

Check the live docs again before you submit, because requirements change.

Legend: ✅ done and verified in this project · 🔁 re-check by hand before each submission · 📝 you do this in the developer portal

---

## 1. Build and package

- ✅ Production build: `npm run build`. Output is `dist/`: `index.html` plus 3 assets, about 0.83 MB. One of them (PeerJS, 0.09 MB) loads only when a player opens Online.
- ✅ Every path is relative (`base: './'` in `vite.config.js`). `npm run package` checks this.
- ✅ File count is 4. The limit is 1500.
- ✅ Total size is about 1.03 MB. The limit is 250 MB (50 MB without the SDK).
- ✅ Initial download is about 0.80 MB (online and Firebase modules load only when needed).
  - The limit is 50 MB, or 20 MB or less to be eligible for the mobile homepage.
  - Everything loads before the first `gameplayStart`.
- ✅ Upload file: `npm run package` creates `release/push-it-3d-1.0.0.zip`, with `index.html` at the zip root.
- ⚠️ Build the upload with `npm run build` (includes the SDK), **not** `npm run build:web`, which is the SDK-free GitHub Pages version. `npm run release` does this for you.
- 🔁 Run `npm run release` (unit tests, build, browser tests, package) and make sure it ends with no failures.

## 2. SDK integration (optional for Basic Launch, included here)

- ✅ The SDK v3 script tag is in `<head>`: `https://sdk.crazygames.com/crazygames-sdk-v3.js`.
- ✅ `await window.CrazyGames.SDK.init()` runs before any other SDK call.
  - It has a timeout and a fallback, so the game never hangs on it.
- ✅ The environment is checked first. In the `disabled` environment and without the SDK, no SDK method is called.
- ✅ **`gameplayStart()`** is called when a level begins and when the game resumes. This is the only SDK event Basic Launch requires, and it is also used to measure initial download size.
- ✅ `gameplayStop()` is called on pause, level clear, game over and the main menu. It is not called on focus loss or tab switches.
- ✅ `loadingStart()` / `loadingStop()` wrap startup loading.
- ✅ `happytime()` is used sparingly: on a new best score and the first skin unlock of a session.
- ✅ `muteAudio` is honoured at startup and through `addSettingsChangeListener`. It overrides the in-game sound toggles.
- ✅ The data module stores the save game (key `pushit3d.save.v1`, a small JSON string), including coins, daily streak and missions, so they follow signed-in players between devices.
- ✅ Online rooms use the SDK's invite links, `updateRoom` (joinable only in the lobby), `leftRoom`, `addJoinRoomListener` and `isInstantMultiplayer`. Online play shows the player's CrazyGames username.
- 📝 Leaderboard: if CrazyGames invites the game to leaderboards, paste the Encryption Key into `CONFIG.crazyLeaderboardKey` (`src/config.js`) and rebuild. Endless scores are then submitted with `user.submitScore`.
- ✅ No ads are requested. In `src/config.js`, `midgameAds: false` is the default.
- ✅ The game works with an ad blocker or without the SDK. The e2e test blocks the SDK and plays.
- ✅ Verified in `local` mode with the real SDK (v3.8.0 at the time of testing): init, loading, gameplay and data calls all log correctly.

## 3. Technical requirements

- ✅ Works in Chrome and Edge. The automated tests run in Edge.
- 🔁 Test Safari (macOS and iOS) and Firefox by hand.
  - The game avoids Safari pitfalls: WebGL1 and WebGL2 both work, audio starts on a user gesture, and the AudioContext resumes after the app returns from the background.
- 🔁 Low-end devices: graphics default to **Auto**. Phones start on Low, and the game switches to Low itself if it runs under about 40 fps. Players can also choose High or Low in Settings.
  - Try a 4 GB Chromebook if you have one.
- ✅ Physics runs at a fixed 120 Hz step, so it is identical at 60, 144 and 165 Hz.
- ✅ Input: mouse and keyboard, touch (joystick and DASH button) and gamepad.
- ✅ Touch controls are shown based on `SDK.user.systemInfo.device.type` on CrazyGames. Elsewhere the game uses the `(pointer: coarse)` media query. It does not detect touch events. Players can force them in Settings.
- ✅ The body has `user-select: none`, with the `-webkit-`, `-moz-` and `-ms-` prefixes. Touch-action, overscroll and the context menu are also disabled.
- ✅ Arrow keys and Space do not scroll the page inside the iframe.
- ✅ The game has no fullscreen button, because CrazyGames provides one. It never uses Esc.
- ✅ No external links, no cross-promotion, no app-store links, no ads of its own.
- ✅ There is no analytics and no tracking. Services contacted:
  - the platform SDK;
  - the game's Firebase Realtime Database, for the World leaderboard (opening Ranks, or a new best Endless score) and as an online relay;
  - only when a player opens an online room: the PeerJS server that connects players by room code, and, if a direct link fails, public MQTT brokers (HiveMQ, test.mosquitto.org) as a backup relay.
  - 🔁 Online players see each other's chosen names, and direct peer-to-peer play exposes IP addresses to the others in the room. Check CrazyGames' current multiplayer requirements before submitting.
- ✅ Landscape is the main layout. Portrait also works: the menus stack and the camera reframes.
  - The game does not lock orientation itself.
  - 📝 Choose your supported orientations in the submission form.

## 4. Gameplay and quality requirements

- ✅ English is the only language, and every text is in English.
- ✅ Text is readable at the listed iframe sizes:
  - Smallest: 800×450 (mobile) and 821×462.
  - Largest: 1920×1080.
  - The UI scales with `clamp()`. Screenshots in `test-results/` cover 800×450, 1216×684, 1920×1080 and 450×800.
- ✅ Controls are easy to learn. A 4.5-second coach (move, dash, push them off) runs during the first level, contextual hints introduce ice, bumpers and sweepers, and the full How to Play page is on the menu.
  - Keys use physical layout, so AZERTY works.
- ✅ No errors or crashes. The e2e test fails on any console error or page error.
- ✅ Name and assets are original. Everything is procedural, and there are no third-party art or sound assets.
- ✅ Content suits PEGI 12: cartoon blobs bumping each other, with no violence or blood.
- ✅ The game is complete:
  - Title, tutorial, a 60-level map with stars (20 hand-made levels, then generated ones), an Endless mode, a local multiplayer Party mode for 2-4 players, player-hosted online rooms for 2-4 players, six worlds, three difficulty levels, hazards and power-ups.
  - Scoring, combos, lives, 15 skins, settings, saved progress, pause, and the level clear and game over screens.
  - Retention: coins, a 7-day daily reward with an exclusive skin, 3 daily missions, star chests, a skin shop and a leaderboard.

## 5. Manual test pass on the CrazyGames QA tool

Upload the zip on developer.crazygames.com and open the **preview / QA tool**.

1. 🔁 The game loads. The loading bar disappears, the menu appears and its background match plays.
2. 🔁 The SDK log shows `init`, `loadingStart`, `loadingStop`, and `gameplayStart` when a level starts (PLAY, then a level on the map).
3. 🔁 Pause with P or the button, and check that `gameplayStop` is logged. Resume and check that `gameplayStart` is logged.
4. 🔁 Clear level 1 and check that `gameplayStop` is logged. Press Next Level and check that `gameplayStart` is logged.
5. 🔁 Lose all lives on a map level: Try Again appears. In Endless, the Game Over screen appears and Play Again starts a fresh run.
   - Party mode: play a match to the end. `gameplayStop` is logged on the result screen.
   - Online: host a room in one browser and join it from another (or a phone) with the code or invite link. Play a match to the end.
6. 🔁 Toggle the platform's mute. All game audio stops, and turning sound on in-game does not bring it back.
7. 🔁 Switch to fullscreen and back with the platform button. The game resizes correctly.
8. 🔁 Reload. Best score, coins, skin and settings are kept, and the daily reward opens for a returning player. If the data module is on, sign in and out to check that saves sync.
9. 🔁 On a phone (or the mobile preview), check that the joystick and DASH button appear and work, and try both orientations.
10. 🔁 Switch tabs during play. The game pauses, audio suspends, and nothing breaks on return.

## 6. Submission form

- 📝 **Title:** Push It! 3D
- 📝 **Launch type:** Basic Launch.
- 📝 **Progress Save:** turn it **on**, so the data module is enabled. The game also works with it off.
- 📝 **Description:** copy it from `publish/form-text.txt`.
- 📝 **Controls:** copy the block from [CONTROLS.md](CONTROLS.md).
- 📝 **Covers:** run `npm run media` to create them in `media/`.
  - The sizes are landscape 1920×1080, portrait 800×1200 and square 800×800.
  - The only text is the game title. There are no borders, icons or logos.
  - You can replace them with hand-made art if you prefer.
- 📝 **Preview video:** `npm run media` records `media/preview-landscape-1920x1080.webm` and `media/preview-portrait-1080x1620.webm`.
  - Requirements: 15–20 s, under 50 MB, no sound, no UI, no "Play Now" text, no fast-forward.
  - Trim the first second, which shows the page starting up, and convert to MP4 if asked. The ffmpeg command is in the script header.
  - For best quality, record real play yourself in 1080p with a screen recorder.
- 📝 **Orientation:** landscape on desktop. On mobile, landscape and portrait both work.
- 📝 **Mobile support:** yes (touch controls).

## 7. During and after Basic Launch

- Basic Launch runs for at least 7 days and needs 500 plays. If it does not reach 500 plays, it ends after 21 days.
- The metrics are average playtime, Day-1 retention, conversion and click-through rate. CTR counts for Basic Launches starting on or after 23 Nov 2026, so a strong cover matters.
- For a **Full Launch**, set `midgameAds: true` in `src/config.js`, rebuild, and read the CrazyGames ad requirements. Midgame ads then play only between a game over and the next run.
