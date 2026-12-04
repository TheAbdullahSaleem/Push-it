# Push It! 3D

A 3D physics arena brawler for the browser. You are a bouncy blob on a floating arena. Shove every rival off the edge, dodge spinning sweepers and crumbling floors, and grab power-ups. Work through a 60-level map, see how far you get in Endless mode, battle up to 3 friends on one device in Party mode, or host an online room and play friends over the internet.

- **Engine:** [three.js](https://threejs.org) (WebGL), bundled with [Vite](https://vitejs.dev).
- **Assets:** none. All geometry, materials, effects, music and sound effects are generated in code. There are no image, model or audio files.
- **Size:** about 1.03 MB uncompressed and 295 KB gzipped. The build is 7 files. The online module (PeerJS, 0.09 MB) and the Firebase modules (0.18 MB) load only when needed (Online or the World leaderboard).
- **Platform:** made for the CrazyGames Basic Launch. It also runs on any static web host, with or without the CrazyGames SDK.
- **Play online:** https://theabdullahsaleem.github.io/Push-it/ (GitHub Pages, standalone build).

## Requirements

- Node.js 20 or newer (tested with Node 24) and npm.
- To run the browser tests and capture media: Microsoft Edge or Google Chrome installed. playwright-core uses your installed browser and downloads nothing. To use another Chromium binary, set `CHROME_PATH`.

## Setup and commands

```bash
npm install          # install dependencies (three, vite, playwright-core)
npm run dev          # dev server at http://localhost:5173 with hot reload
npm test             # simulation unit tests (Node test runner, no browser)
npm run build        # production build to dist/ (for CrazyGames, includes the SDK)
npm run build:web    # standalone build to dist/ without the CrazyGames SDK (GitHub Pages, itch.io, your own site)
npm run preview      # serve dist/ at http://localhost:4173
npm run test:e2e     # play the production build in headless Edge/Chrome (needs a build)
npm run package      # zip dist/ to release/push-it-3d-<version>.zip and check CrazyGames limits
npm run media        # render cover images and gameplay videos to media/ (needs a build)
npm run release      # test + build + e2e + package, in that order
npm run balance      # difficulty report: simulated win rates per level (add -- easy / -- hard)
```

> **VS Code Live Server / Live Preview:** don't open the root `index.html` with them. It is Vite's source entry and fails with a "MIME type" module error. Run `npm run build`, then open **`dist/index.html`** instead, or use `npm run dev`. The included `.vscode/settings.json` already points Live Server at `dist/`.

Upload `release/push-it-3d-1.0.0.zip` to CrazyGames. Its root contains `index.html` and `assets/`, and every path in it is relative.

## Gameplay

- **Goal:** knock every rival off the arena to clear the level. Falling off costs a life.
- **Modes:**
  - **Level map (PLAY):** 60 levels on a winding map, one coloured band per world. A level opens only after you beat the one before it. Each level gives 3 lives (4 on Easy) and 1–3 stars: 3 for losing no lives, 2 for losing one, 1 otherwise. Tap a level for its world, rivals and hazards, then Play. Running out of lives offers Try Again or the map. The header shows your total stars.
  - **Endless:** one run from level 1 that never ends. You keep your lives between levels and get one back after every 2nd level, up to 5. The run ends when you run out of lives; the best score is saved.
  - **Party (local multiplayer):** 2–4 players on one device, with 0–4 optional CPU bots. Last player standing wins the round; the first to 3, 5 or 7 round wins takes the match. Choose bot skill and the arena (random or one world). Controls: P1 WASD + Space, P2 arrows + Enter, P3 and P4 gamepads. On touch screens two players share the screen, each with a joystick and DASH button on their half.
  - **Online (player-hosted):** one player hosts a room and gets a 5-character code and an invite link. Up to 3 friends join from anywhere with the code or the link. Each player plays on their own device with the normal controls. The host picks the CPU bots, bot skill, rounds and arena, then starts. The rules are the same as Party mode. See [Online play](#online-play).
- **Difficulty:** Easy / Normal / Hard in Settings. It changes bot skill, how hard you get knocked back, and how far you can lean over an edge before falling. You are slightly heavier than the bots on every setting.
- **Dash-smash:** a short burst of speed that slams anything you hit. It is the main way to push rivals. It has a cooldown, shown by the DASH meter.
- **Scoring:**
  - KO: 100 points × your combo (chain KOs within 4 seconds).
  - Rival falling off on its own: 25 points.
  - Level bonus: 150 + 50 × level.
  - Speed bonus: up to 300.
  - Flawless bonus (no lives lost in the level): 250.
- **Power-ups:**
  - Mega (red): huge and heavy for 7 seconds.
  - Turbo (yellow): faster, with quicker dashes, for 7 seconds.
  - Shockwave (blue): instantly blasts everyone nearby.
- **Hazards:**
  - Bumpers bounce you hard.
  - Sweepers are rotating bars.
  - On shrinking arenas, red flashing tiles drop soon after.
  - Ice is slippery.
  - Levels that do not shrink go into Sudden Death after 70 seconds, so every level ends.
- **Worlds:** Sunny Meadow, Frosty Glacier (ice), Candy Clouds, Molten Peak (lava), Sunset Dunes and Neon Grid. Arenas come in seven shapes: circle, square, octagon, diamond, ring with a hole, plus, and twin islands joined by a bridge.
- **Levels:**
  - Levels 1–20 are hand-tuned. They introduce one mechanic at a time and explain each with a hint.
  - From level 21, levels are generated (40 more on the map, without end in Endless mode) and slowly get harder: more and smarter bots, and more hazards.
  - Every level starts with the blobs dropping in from the sky. A red glow warns you when you're standing on the edge.
- **Coins:** earned from knockouts (2 each), clearing levels (more for more stars, with a bonus for stars you never had before), Endless levels, Party matches, the daily reward, missions and star chests. Spend them on skins.
- **First visit:** the daily reward opens as soon as a player arrives. **Claim & Play** gives the coins and starts their next level about 2 seconds later ("Stay in menu" cancels). A brand-new player goes straight into level 1, where a 3-step coach (move, dash, push them off) explains everything in about 4.5 seconds. The full How to Play page is still on the menu.
- **Daily reward:** a 7-day calendar that greets every player once a day. Claim once a day; the streak grows on consecutive days and restarts if you miss one. Day 7 gives the exclusive **Golden** skin (coins once you own it).
- **Daily missions:** 3 new missions every day (the same for everyone on a given date), such as "Knock out 10 rivals" or "Clear 2 levels without losing a life". Each pays coins, plus a bonus for finishing all three. They are shown on the home page (a card on wide screens and portrait phones; the Missions button elsewhere), where finished ones can be claimed directly. Red dots on the menu show when a reward is waiting.
- **Leaderboard (Ranks):** a **World** tab with the top 50 Endless scores from all players (Firebase, see [Firebase](#firebase)), a **My runs** tab with your top 10 Endless runs on this device, and your records: best score, best Endless level, stars, total KOs and online wins. A run is sent to the World board only when it beats your own best. On CrazyGames, Endless scores are also sent to the CrazyGames leaderboard once it is set up (see below).
- **Star chests:** every 15 stars on the level map opens a chest of 120 coins. The map shows the progress to the next chest.
- **Skins:** 15 skins with procedural accessories (cap, leaf, bow, horns, crown, headband, halo, antenna). Ten unlock by milestones (best level, lifetime KOs, best score, runs played) or can be bought; four are sold for coins only; Golden is the day-7 reward. Result screens show how close you are to the next skin.
- **Saving:** level map progress (open levels and stars), coins, owned skins, daily streak, missions, best score, best level, total KOs, runs played, selected skin, Party setup, online name and room setup, online wins, the leaderboard and settings. On CrazyGames these go through the SDK data module, which syncs for signed-in players. Everywhere else they use `localStorage`.

Full controls: [docs/CONTROLS.md](docs/CONTROLS.md).

## Project layout

```
index.html               page shell with every screen (menu, skins, how to play, settings, HUD, pause, results)
src/main.js              boot: SDK init, save load, renderer/audio/input setup, main loop, test hooks, cover staging
src/game.js              state machine: level map, endless runs, party matches, scoring, combos, unlocks, SDK events
src/sim/                 pure gameplay simulation (no rendering, unit-tested)
  sim.js                 fixed-step physics, collisions, dash, hazards, power-ups, lives, win/lose, party rounds
  ai.js                  bot brains: target choice, edge safety, sweeper avoidance, dash timing
  arena.js               tile grid, shapes, shrinking, safety field
  levels.js              worlds, level definitions (hand-made 1-20, generated 21+), party arenas
  rng.js                 seeded RNG
src/render/              three.js presentation
  renderer.js            scene, instanced tiles, hazards, fighters, power-ups, camera, skin showcase
  blob.js                procedural characters and accessories
  effects.js             particle system and shockwave rings
  env.js                 sky dome, animated water/lava/neon abyss shader, floating islands, clouds, embers, snow, stars
src/audio.js             synthesized SFX and per-world music sequencer (Web Audio)
src/input.js             control schemes: two keyboard sets, two gamepads, two touch sets (solo uses all)
src/ui.js                DOM screens, level map, party setup and HUD
src/platform.js          CrazyGames SDK v3 wrapper; every call guarded
src/storage.js           save data (SDK data module or localStorage)
src/net.js               online transport (PeerJS / WebRTC, plus a local test transport), snapshots, names
src/online.js            online rooms: host, join, lobby, input and snapshot sync
src/skins.js             skin catalogue, prices and unlock rules
src/progress.js          coins, daily reward, daily missions, star chests, leaderboard (unit-tested)
src/config.js            switches (ads off for Basic Launch, lives)
src/styles.css           UI styles, responsive from 800x450 to 1080p and portrait
tests/sim.test.js        unit tests for physics, AI, levels and determinism
tests/progress.test.js   unit tests for coins, daily reward, missions, chests, leaderboard
tests/net.test.js        unit tests for room codes, names, snapshots and the joiner's mirror world
tests/e2e.mjs            browser tests of the production build
scripts/package-zip.mjs  zip + size/file-count/relative-path checks
scripts/capture-media.mjs  cover images and preview videos
docs/                    controls guide and CrazyGames checklist
```

## Deploying to GitHub Pages

`.github/workflows/deploy-pages.yml` runs on every push to `main`. It runs the unit tests, builds the standalone version (`npm run build:web`) and force-pushes `dist/` to the `gh-pages` branch. GitHub Pages serves that branch at https://theabdullahsaleem.github.io/Push-it/.

If Pages is ever switched off: in the repository's **Settings → Pages**, set the source to **Deploy from a branch**, then choose **gh-pages** and **/ (root)**.

The standalone build leaves out the CrazyGames SDK on purpose, because the SDK locks the game to CrazyGames domains. Always upload the zip from `npm run package` (built with `npm run build`) to CrazyGames, not the GitHub Pages build.

## CrazyGames integration

`index.html` loads `https://sdk.crazygames.com/crazygames-sdk-v3.js` in `<head>`, as the [docs](https://docs.crazygames.com/sdk/intro/) require. `src/platform.js` then:

| SDK feature | What the game does |
|---|---|
| `await SDK.init()` | Called once at startup, with a 5 s timeout. If the script is missing, blocked or slow, the game continues standalone. |
| `SDK.environment` | `crazygames` / `local` → SDK features on. `disabled` (other hosts) or no SDK → every call is skipped. |
| `game.loadingStart/Stop` | Wrap startup loading. |
| `game.gameplayStart` | Called when each level begins (countdown) and on resume. Required for Basic Launch. |
| `game.gameplayStop` | Called on pause, level clear, game over and the main menu. It is not called on tab switches, because CrazyGames handles those. |
| `game.happytime` | Called on a new best score and the first skin unlock of a session (used sparingly). |
| `game.settings.muteAudio` + `addSettingsChangeListener` | Mutes all audio and overrides the in-game toggles. |
| `user.systemInfo.device.type` | On CrazyGames, decides whether to show touch controls and lower graphics on phones. |
| `data.getItem/setItem` | Stores the save game (one JSON key). Turn on the **Progress Save** option when submitting. |
| `ad.requestAd('midgame')` | Off: `CONFIG.midgameAds = false`, because Basic Launch has no ads. For a Full Launch, set it to `true` and a midgame ad is requested between a game over and the next run. A finished, failed or timed-out ad never blocks the game. |

| `game.inviteLink`, `getInviteParam`, `updateRoom`, `leftRoom`, `addJoinRoomListener`, `isInstantMultiplayer` | Online rooms: invite links, joining from an invite, showing the room to friends (joinable only in the lobby), and hosting straight away for instant multiplayer. |
| `user.getUser` | Online play uses the player's CrazyGames username, as CrazyGames multiplayer games must. Guests type a name. |
| `user.submitScore` | Sends each Endless score to the CrazyGames leaderboard, encrypted with AES-GCM as the docs describe. Only works after you paste the leaderboard Encryption Key into `CONFIG.crazyLeaderboardKey` in `src/config.js`. CrazyGames enables leaderboards only for games it invites. |

You can test the SDK locally: `npm run preview` opens on localhost, where the SDK runs in `local` mode and logs every call to the console. Add `?muteAudio=true` to test platform muting.

## Online play

Online play needs no game server and no account:

- The host's game runs the match, with the same code as Party mode. Joiners send their stick and dash input 30 times a second and draw the host's world, sent 20 times a second.
- Players first try to connect directly with WebRTC through [PeerJS](https://peerjs.com). PeerJS's free public server (0.peerjs.com) only introduces the players by room code. PeerJS is loaded only when a player opens a room.
- If a direct link fails within 8 seconds (common on mobile data and strict routers; PeerJS's free TURN servers do not work), the joiner falls back to a **relay**: first the game's own Firebase Realtime Database, then free public MQTT brokers (HiveMQ, then test.mosquitto.org) over secure WebSockets. The host listens on all of them, so no setting is needed. Through a relay, the other players are about 75-150 ms behind, which is fine for this game.
- It works the same on GitHub Pages, CrazyGames, or any static host. Invite links are `?room=CODE` links to the current page; on CrazyGames they come from the SDK.
- With a direct link, players' IP addresses are visible to the others in the room, as with any peer-to-peer game. Relayed messages (inputs, positions, player names) pass through Firebase or the public broker; the public brokers are readable by anyone who knows the room's topic, so the game sends nothing private.
- If the host leaves, the room closes and everyone returns to the menu. A player who leaves mid-match just drops out of the round.
- The host's tab must stay open, because the match runs there. It keeps running when the tab is in the background (a worker timer steps the game when the browser stops drawing it).
- For a bigger or more reliable launch, you can run your own PeerJS server (`peerjs-server`) and point `new Peer()` in `src/net.js` to it.

## Firebase

The world leaderboard and the main online relay use a Firebase Realtime Database (project `push-it-b9fdf`, settings in `CONFIG.firebase` in `src/config.js`). The SDK is downloaded only when it is used. With `databaseURL` empty, the game falls back to the local leaderboard and the public relays.

- **Rules:** paste `firebase/database.rules.json` into **Realtime Database → Rules**. They allow anyone to read the leaderboard and add a new entry with a valid shape (name 2-14 safe characters, score 1-500,000, level 1-500, KOs 0-5000, server time), but never to change or delete entries. Rooms can be read and written by anyone who knows a 5-character code; the list of rooms cannot be read.
- **Free plan (Spark) limits:** 100 simultaneous connections, 1 GB stored, 10 GB downloaded a month. The World leaderboard uses plain web requests (the REST API), so viewing and sending scores never holds a connection. Only an open online room holds one (the host, plus each guest relayed through Firebase), and it closes when the room ends. Past 100, new rooms use the public relay brokers instead, so play continues. For more, the Blaze plan allows 200,000 connections and keeps the same free monthly amounts. A relayed online guest downloads about 50 MB an hour, so the free plan covers about 200 relayed guest-hours a month. Direct links use no Firebase data. If the limit is reached, rooms fall back to the public brokers. Watch **Usage** in the Firebase console, and switch to the Blaze (pay-as-you-go) plan if needed.
- **Cheating:** without player accounts, a determined player could post a fake score up to the 500,000 limit. Delete bad entries in the Firebase console (Data tab).

## Testing

- `npm test` runs 35 tests: 22 for the simulation, 9 for the retention systems (daily streaks across month and year ends, the day-7 skin, mission picking/progress/claiming, star chests, buying skins, the leaderboard) and 4 for online play (room codes, name cleaning, snapshot size and round-trip, a joiner's world following the host's).
  The 22 simulation tests cover level validity (all 60 map levels), spawns, falling and respawn, game over, dash strength, collisions, power-ups, shrinking, bot-only matches always finishing, bots staying active, a scripted player clearing level 1, determinism, bot colours, difficulty, and Party mode (spawns, separate inputs, last-player-standing, draws, rounds always finishing).
- `npm run test:e2e` runs the production build in a real browser and checks:
  - The daily reward opening on arrival, Claim & Play starting the next level, "Stay in menu", the home page missions card, the quick coach on first play, settings toggles and skins (locked and unlocked).
  - The level map: stars, the next level unlocking, locked levels, the level popup, Try Again, and progress surviving a reload.
  - Endless mode, and a Party match: per-player keyboard controls, name tags, round wins, the match result and Rematch.
  - Coins from play, the daily reward greeting and claim, a 7-day streak awarding the Golden skin, daily missions, and buying a skin.
  - Keyboard movement and dash, P to pause and resume, and that gameplay stays frozen while paused.
  - About 14 seconds of real play with keyboard input.
  - Level clear, then Next Level; game over, then Play Again; and quitting from the pause menu.
  - Save data surviving a reload.
  - The same flows with the SDK blocked.
  - Touch joystick, DASH and pause buttons at 800×450, and the 2-player touch Party.
  - Portrait 450×800 and 1920×1080 layouts.
  - `muteAudio`.
  - Online rooms, with three tabs linked by a local test transport: hosting, joining by code and by invite link, leaving the lobby, the guest's movement and dash reaching the host, the pause menu not stopping the match, the result on both sides, Play Again, and the host leaving.
  - The leaderboard screen.
  - No console errors anywhere.
  - `E2E_ONLY=online npm run test:e2e` runs one scenario (`desktop`, `party`, `nosdk`, `mobile`, `mute` or `online`).

  Screenshots go to `test-results/`.
- Physics runs at a fixed 120 Hz step, so the game plays the same at 60, 144 or 165 Hz.

`?net=local` switches online play to the local test transport (tabs of one browser). Test-only hooks (`window.__pushit.forceResult`, `jumpToLevel`, `playLevel`, `partyWin`, `calmParty`, `giveCoins`, `setDaily`, `invulnerable`) exist only when the URL contains `?test`. A normal page has just a read-only `snapshot()`.

## Media for submission

`npm run media` writes to `media/`:

- `cover-landscape-1920x1080.png`, `cover-portrait-800x1200.png`, `cover-square-800x800.png`. These are posed in-game scenes whose only text is the game title.
- `preview-landscape-1920x1080.webm` and `preview-portrait-1080x1620.webm`. These are about 21 s of bot-only gameplay with no UI and no sound.

Before uploading:
- Trim the first second, which shows the page starting up, and cut each clip to 15–20 s.
- If the portal needs MP4, convert with ffmpeg (the command is in the script header).

## Customising

- Difficulty and levels: `src/sim/levels.js`. Physics constants: `PHYS` in `src/sim/sim.js`.
- Lives and ads: `src/config.js`.
- New skins: add an entry to `src/skins.js`. Accessories are built in `src/render/blob.js`.

See [docs/CRAZYGAMES_CHECKLIST.md](docs/CRAZYGAMES_CHECKLIST.md) for submission steps.
