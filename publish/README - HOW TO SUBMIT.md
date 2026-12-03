# Push It! 3D: CrazyGames submission pack

Everything you need to submit the game for a **Basic Launch** on CrazyGames.
Go to https://developer.crazygames.com, sign in, and choose **Submit a game**.

## What's in this folder

| Folder / file | What it is | Where it goes in the form |
|---|---|---|
| `1-game-upload/push-it-3d-1.0.0.zip` | The game: HTML5 build with the CrazyGames SDK v3. 3 files, 0.69 MB, with `index.html` at the zip root. | **Game files** (HTML5 upload) |
| `2-covers/cover-landscape-1920x1080.png` | Cover, 16:9 | **Landscape cover** |
| `2-covers/cover-portrait-800x1200.png` | Cover, 2:3 | **Portrait cover** |
| `2-covers/cover-square-800x800.png` | Cover, 1:1 | **Square cover** |
| `3-preview-videos/preview-landscape-1920x1080.mp4` | 18 s gameplay, no sound, no UI, H.264 | **Landscape preview video** |
| `3-preview-videos/preview-portrait-1080x1620.mp4` | 18 s gameplay, no sound, no UI, H.264 | **Portrait preview video** |
| `form-text.txt` | Every text field below, ready to copy | Form text fields |

Notes on the media:
- The covers are real in-game scenes. The only text on them is the game title, as CrazyGames requires: no borders, logos or "Play" buttons.
- The videos are real gameplay recorded from the game. They have no sound and no "Play now" text, and run at normal speed.
- You can replace any of them with your own art or recordings. Keep the same sizes.

## Form fields

**Game title:** Push It! 3D

**Launch type:** Basic Launch.

**Progress Save:** **On.** The game saves through the SDK data module (level map stars, skins, settings, best score). It also works with this off.

**Orientation:**
- Desktop: landscape.
- Mobile: landscape and portrait both work.

**Mobile support:** Yes. The game has touch controls (joystick and DASH button), and 2-player Party mode works on one tablet or phone.

**Multiplayer:** local (same-device) only. The game has no online multiplayer.

**Suggested category and tags** (pick what the form offers):
- Category: Action. The 2 Player category also fits, because of Party mode.
- Tags: 3D, Physics, Arena, Brawl, Push, Sumo, Local multiplayer, 2 Player, Casual, Levels, Bots.

**Short description:**
> Shove every rival off the floating arena! 60 levels, 3 stars each, plus Endless and 2-4 player Party mode.

**Description:**
> Bump, dash and shove your way to victory! In Push It! 3D you are a bouncy blob on a floating arena. Smash every rival off the edge to clear the level and earn up to 3 stars.
>
> Work through 60 levels on the level map across six worlds: slippery ice, twin islands, lava rings, spinning sweepers, bumpers and crumbling floors. Grab power-ups to grow huge, speed up or unleash a shockwave, chain knockouts for combo points, and unlock 10 fun skins.
>
> Then see how far you get in Endless mode, or challenge up to 3 friends on one device in Party mode. Last blob standing wins!

**Controls:**
```
Move: WASD / Arrow keys (touch: drag on the left side)
Dash-smash: Space or Shift (touch: DASH button)
Pause: P
Gamepad: left stick to move, A to dash
Party (2-4 players): P1 WASD + Space, P2 Arrows + Enter, P3/P4 gamepads
```

## Before you press Submit: test in the CrazyGames preview / QA tool

After uploading the zip, open the preview and check these:

1. The game loads to the menu, and bots play a match in the background.
2. The SDK log shows `init`, `loadingStart`, `loadingStop`. When a level starts (PLAY, then a level on the map), it shows `gameplayStart`.
3. Pause with P: `gameplayStop` is logged. Resume: `gameplayStart` is logged.
4. Clear level 1: you get stars and level 2 opens on the map.
5. Lose all lives on a level: the Try Again screen appears.
6. Try Endless and Party mode from the menu.
7. Mute with the platform's mute button: all game sound stops.
8. Go fullscreen and back: the game resizes correctly.
9. Reload: the map progress, skin and settings are kept.
10. Mobile preview: the joystick and DASH button appear and work, in both orientations.

## Technical facts (in case the form asks)

- Engine: three.js (WebGL), bundled with Vite. All art, music and sound are generated in code, with no third-party assets.
- SDK: CrazyGames HTML5 SDK v3.
  - Called: `init`, `loadingStart/Stop`, `gameplayStart/Stop`, `happytime`, `muteAudio` settings, the data module.
  - Ads: none. Basic Launch has no monetization, and midgame ads are switched off in the code.
- Size: 0.69 MB initial download, which is eligible for the mobile homepage (20 MB limit).
- No external links, no tracking or analytics, English only. Content fits PEGI 12 or lower: cartoon blobs bumping each other.

## After launch

- A Basic Launch runs at least 7 days and needs 500 plays. If it doesn't reach 500 plays, it ends after 21 days.
- CrazyGames measures playtime, Day-1 retention, conversion and cover click-through rate.
- For a later **Full Launch** with ads, set `midgameAds: true` in `src/config.js`, then run `npm run release` to rebuild the zip.
- The full checklist is in `docs/CRAZYGAMES_CHECKLIST.md`.
