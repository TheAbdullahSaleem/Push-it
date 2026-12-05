# Push It! 3D: CrazyGames submission pack

Everything you need to submit the game for a **Basic Launch** on CrazyGames.
Go to https://developer.crazygames.com, sign in, and choose **Submit a game**.

## What's in this folder

| Folder / file | What it is | Where it goes in the form |
|---|---|---|
| `1-game-upload/push-it-3d-1.0.0.zip` | The game: HTML5 build with the CrazyGames SDK v3. 13 files, 0.41 MB zipped (1.26 MB unzipped), with `index.html` at the zip root. | **Game files** (HTML5 upload) |
| `2-covers/cover-landscape-1920x1080.png` | Cover, 16:9 | **Landscape cover** |
| `2-covers/cover-portrait-800x1200.png` | Cover, 2:3 | **Portrait cover** |
| `2-covers/cover-square-800x800.png` | Cover, 1:1 | **Square cover** |
| `3-preview-videos/preview-landscape-1920x1080.mp4` | Older gameplay recording (before the animal balls); re-record or upload later | **Landscape preview video** |
| `3-preview-videos/preview-portrait-1080x1620.mp4` | Older gameplay recording (before the animal balls); re-record or upload later | **Portrait preview video** |
| `form-text.txt` | Every text field below, ready to copy | Form text fields |

Notes on the media:
- The covers are real in-game scenes. The only text on them is the game title, as CrazyGames requires: no borders, logos or "Play" buttons.
- The videos are real gameplay recorded from the game. They have no sound and no "Play now" text, and run at normal speed.
- You can replace any of them with your own art or recordings. Keep the same sizes.

## Form fields

**Game title:** Push It! 3D

**Launch type:** Basic Launch.

**Progress Save:** **On.** The game saves through the SDK data module (level map stars, coins, skins, daily streak, missions, settings, best score). It also works with this off.

**Orientation:**
- Desktop: landscape.
- Mobile: landscape and portrait both work.

**Mobile support:** Yes. The game has touch controls (joystick and DASH button), and 2-player Party mode works on one tablet or phone.

**Multiplayer:** yes.
- Online: player-hosted rooms for 2-4 players. One player hosts and gets a room code and invite link; friends join with either. It uses the CrazyGames invite/room API and shows CrazyGames usernames.
- Players meet through the game's Firebase database, then play over a direct peer-to-peer link (WebRTC) for low lag. If a network blocks direct links, the game keeps relaying through the database, so it works on mobile data and strict networks too.
- Local: Party mode, 2-4 players on one device.

**Suggested category and tags** (pick what the form offers):
- Category: Action. The 2 Player category also fits, because of Party mode.
- Tags: 3D, Physics, Arena, Brawl, Push, Sumo, Multiplayer, Online, Local multiplayer, 2 Player, Casual, Levels, Bots.

**Short description:**
> Shove every rival off the floating arena! 60 levels, daily rewards, 15 skins, Endless, local Party and online play with friends.

**Description:**
> Bump, dash and shove your way to victory! In Push It! 3D you are a cute animal rolling in a glass ball on a floating arena. Smash every rival off the edge to clear the level and earn up to 3 stars.
>
> Work through 60 levels on the level map across six worlds: slippery ice, twin islands, lava rings, spinning sweepers, bumpers and crumbling floors. Grab power-ups to grow huge, speed up or unleash a shockwave, and chain knockouts for combo points.
>
> Collect coins, claim your daily reward, finish daily missions and open star chests to unlock 15 skins - cats, foxes, bunnies, pandas, frogs, penguins, a robot and more - including the exclusive Golden bear!
>
> See how far you get in Endless mode and beat your best runs on the leaderboard. Challenge up to 3 friends on one device in Party mode, or host an online room and invite them with a code or link. Last ball rolling wins!

**Controls:**
```
Move: WASD / Arrow keys (touch: drag on the left side)
Dash-smash: Space or Shift (touch: DASH button)
Pause: P
Gamepad: left stick to move, A to dash
Party (2-4 players): P1 WASD + Space, P2 Arrows + Enter, P3/P4 gamepads
Online (2-4 players): everyone plays on their own device with the controls above
```

## Before you press Submit: test in the CrazyGames preview / QA tool

After uploading the zip, open the preview and check these:

1. The game loads to the menu, and bots play a match in the background.
2. The SDK log shows `init`, `loadingStart`, `loadingStop`. When a level starts (PLAY, then a level on the map), it shows `gameplayStart`.
3. Pause with P: `gameplayStop` is logged. Resume: `gameplayStart` is logged.
4. Clear level 1: you get stars and level 2 opens on the map.
5. Lose all lives on a level: the Try Again screen appears.
6. Try Endless and Party mode, the Daily reward, Missions and Ranks from the menu, and buy a skin with coins.
7. Online: choose Online, then Host a Room. Open the invite link in another browser or on a phone, join, and play a match.
8. Mute with the platform's mute button: all game sound stops.
9. Go fullscreen and back: the game resizes correctly.
10. Reload: the map progress, skin and settings are kept.
11. Mobile preview: the joystick and DASH button appear and work, in both orientations.

## Technical facts (in case the form asks)

- Engine: three.js (WebGL), bundled with Vite. All art (including the animals), music and sound are generated in code, with no third-party assets.
- SDK: CrazyGames HTML5 SDK v3.
  - Called: `init`, `loadingStart/Stop`, `gameplayStart/Stop`, `happytime`, `muteAudio` settings, the data module, `user.getUser`, and the room API (`inviteLink`, `getInviteParam`, `updateRoom`, `leftRoom`, `addJoinRoomListener`, `isInstantMultiplayer`). `user.submitScore` too, once a leaderboard key is set.
  - Ads: none. Basic Launch has no monetization, and midgame ads are switched off in the code.
- Size: 1.20 MB initial download (the online and Firebase modules load only when needed), which is eligible for the mobile homepage (20 MB limit).
- No external links, no tracking or analytics, English only. The game contacts its own Firebase database (world leaderboard, online rooms) and public STUN servers (Google, Cloudflare) to set up direct links. Only if the database cannot be reached does Online fall back to the PeerJS matchmaking server and public MQTT relays. Content fits PEGI 12 or lower: cute cartoon animals in balls bumping each other.

## Leaderboard

The game has its own leaderboard (Ranks on the menu): a World tab with the top 50 Endless scores from all players (Firebase), the player's own top 10 runs, and their records.

CrazyGames leaderboards are only for games CrazyGames invites. If you get invited:
1. Copy the **Encryption Key** from the leaderboard settings in the developer portal.
2. Paste it into `crazyLeaderboardKey` in `src/config.js`.
3. Run `npm run release` and upload the new zip. Endless scores are then submitted automatically.

## After launch

- A Basic Launch runs at least 7 days and needs 500 plays. If it doesn't reach 500 plays, it ends after 21 days.
- CrazyGames measures playtime, Day-1 retention, conversion and cover click-through rate.
- For a later **Full Launch** with ads, set `midgameAds: true` in `src/config.js`, then run `npm run release` to rebuild the zip.
- The full checklist is in `docs/CRAZYGAMES_CHECKLIST.md`.
