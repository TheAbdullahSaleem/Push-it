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
