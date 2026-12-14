// The module made from bots/ by scripts/vite-bots-plugin.mts.
declare module 'virtual:chss-bots' {
  /** Who each bot is, from bots/bots.json, in file order. */
  const bots: import('./types').Persona[];
  export default bots;
  /** How each bot behaves and what it says, in the same order. */
  export const profiles: import('./profile').BotProfile[];
}
