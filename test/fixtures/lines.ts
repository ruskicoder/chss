// Lines-file text for the parser and build tests.

/** The smallest valid lines file: one phrase in each required section (and its evil version for a bot with moods). */
export function minimalLines(moods: boolean): string {
  const req = ['gameStart', 'user.any', 'bot.normal', 'end.user-won', 'end.bot-won', 'end.draw'];
  return [...req, ...(moods ? req.map((s) => `evil ${s}`) : [])].map((s) => `[${s}]\nA phrase for ${s}.\n`).join('\n');
}
