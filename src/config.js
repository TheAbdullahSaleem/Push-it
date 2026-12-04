// Build-time switches. Defaults are correct for a CrazyGames Basic Launch.
export const CONFIG = {
  // Basic Launch: monetization is disabled by CrazyGames, so ads stay off.
  // For a Full Launch set this to true: a midgame ad is then requested between
  // a game over and the next run (the game continues normally if no ad plays).
  midgameAds: false,

  maxLives: 5,
  extraLifeEvery: 2, // +1 life after clearing every Nth level
  saveKey: 'pushit3d.save.v1',
};

// Marker colours for the four Party mode players (rings, name tags, scoreboard).
export const PLAYER_COLORS = [0xffd23f, 0x3fe0ff, 0xff5fb4, 0x9dff4f];

// CrazyGames leaderboard (only available for invited games): paste the
// Encryption Key from the Developer Portal (Leaderboard settings) here to submit
// Endless scores. Empty = disabled. The leaderboard is shown on the game page.
CONFIG.crazyLeaderboardKey = '';

// Firebase Realtime Database: the global leaderboard, and the relay for online
// play when two players cannot connect directly. Only the database address is
// needed (no API key): the database rules in firebase/database.rules.json
// decide what players may read and write.
// An empty databaseURL turns both features off.
CONFIG.firebase = {
  databaseURL: 'https://push-it-b9fdf-default-rtdb.firebaseio.com',
  projectId: 'push-it-b9fdf',
};
