# Persona and commentary integration

This note is for whoever wires `src/persona` into `src/ui/app.ts`. The module is self-contained: no engine calls, no storage, no network. The app sends it game events and shows the lines it returns.

## What is in the module

| File | What it holds |
| --- | --- |
| `bots/bots.json` | **The cast.** Every bot's id, name, title, bio, style, rating, accent colour, picture file and credits, in card order (first = default), and its behaviour fields (talk rate, moods, full strength after a blunder, forcing moves, repertoire, info text and tag). Edited by hand; see "Changing the bots" in `README.md`. |
| `bots/lines/<id>.txt` | **What each bot says**: one phrase per line under `[section]` headers, mood and extra sections included. Every file explains its format at the top. |
| `bots/repertoire/` | Opening repertoires, one `moves -> reply` line per position (chess's is `chess.txt`). |
| `bots/avatars/` | The original pictures, drawn by human illustrators. Not shipped: the build makes the sizes. |
| `scripts/bots-config.mts` | `parseBots` / `checkBots`: reads and checks `bots.json`, behaviour fields included, throwing `BotConfigError` with one plain sentence per problem (entry and field). |
| `scripts/bot-lines.mts` | `parseLines`: reads and checks a lines file (section names, moods, placeholders, required sections), naming the line of each problem. |
| `scripts/bot-repertoire.mts` | `parseRepertoire`: reads a repertoire file and checks every move with chess.js, naming the line of each problem. |
| `scripts/vite-bots-plugin.mts` | Vite plugin: checks every file in `bots/`, makes 64, 128 and 256 px WebP files of each picture (centre square crop) into `dist/assets/bots/`, and serves it all as the module `virtual:chss-bots` (the personas, and each bot's profile: behaviour, lines and repertoire). In dev it makes the pictures on request and reloads the page on any change under `bots/`. |
| `src/persona/types.ts` | The shared contract. Byte-identical on every branch; do not edit it on one side only. |
| `src/persona/index.ts` | `personaModule` (personas and `createCommentator`), plus helpers re-exported for the app. |
| `src/persona/personas.ts` | Reads `virtual:chss-bots` (no values of its own): `PERSONAS`, `DEFAULT_PERSONA_ID` (the first bot), `ratingLabel(p)`, `STYLE_LABEL`, `personaById(id)`, `profileOf(id)`. |
| `src/persona/profile.ts` | Types of a bot's profile (`BotProfile`): behaviour, lines (`BotLines`) and repertoire. Types only. |
| `src/persona/avatar.ts` | `avatarView(persona, mood?)`: static markup for an avatar box (the picture as an `img` with every size in `srcset`, or the placeholder: the initial on the accent colour) and whether to tint it; `creditsLine(personas)` for Settings > About. |
| `src/persona/mood.ts` | `moodOf(rules, moveNumber, botWinChance, lastUserQuality?, userHasBlundered?)` for a bot with moods, and `isQuietSan(san)`. |
| `src/persona/commentator.ts` | `createCommentator(persona, seed?, profile?)`: picks lines from the bot's profile, applies the speaking rules. |
| `src/persona/persona.css` | Styles for both UI pieces, imported by them. Class names start with `pc-`. |
| `src/ui/chatBubble.ts` | `mountChatBubble(container)` returns `{ say(text, persona, avatarHtml?), clear, setMuted }`. |
| `src/ui/botPicker.ts` | `mountBotPicker(container, personas, selectedId, onSelect)` returns `{ setSelected }`. |

## The cast

There are 8 personas: the protagonist `chess` (first card, default) and 7 opponents. The values below are the ones in `bots/bots.json` today; the leader may change everything except the ids there without touching code.

| id | Name | Title | Style | Rating |
| --- | --- | --- | --- | --- |
| `chess` | chess | Every game is an execution. | human | 1800 |
| `coach-rally` | Coach Rally | Hype coach | human | 1200 |
| `flick` | Flick | Blitz specialist | speed | 2500 |
| `captain-confetti` | Captain Confetti | Challenge host | balanced | 900 |
| `old-bertram` | Old Bertram | Club veteran | human | 1700 |
| `sensei-juniper` | Sensei Juniper | Calm teacher | balanced | 1500 |
| `park-bench-pat` | Park Bench Pat | Park hustler | human | 1900 |
| `the-machine` | The Machine | Engine | god | shown as "max" |

chess is the main character and gets its own section below: it comments on every move, has three moods, plays by an attacking move-choice rule, and switches to full strength after the player's first blunder. All of that is configuration in `bots/` (its `bots.json` entry, `bots/lines/chess.txt` and `bots/repertoire/chess.txt`), so any other bot can use any of it.

The Machine stores `rating: 2600` (every rating in `bots.json` must be 600 to 2600) only to satisfy the contract. Its style is `god`, which ignores the rating; show it with `ratingLabel(p)`, which returns `"max"`.

No behaviour is tied to an id in code: a bot is its `bots.json` entry plus `bots/lines/<id>.txt` (and optionally a repertoire and a picture). The build refuses an id with no lines file. Ids should still not be renamed: players' saved choice of bot and their own pictures are stored under the id.

## Choosing a persona

1. Mount the picker in the Play tab's bot controls (`#botControls`):
   ```ts
   const picker = mountBotPicker(el, personaModule.personas, settings.persona ?? DEFAULT_PERSONA_ID, (p) => {
     settings.style = p.style;
     if (p.style !== 'god') settings.rating = clampRating(p.rating);
     settings.persona = p.id;
     saveSettings(settings);
     commentator = personaModule.createCommentator(p);
     chat.clear();
     renderAll();
   });
   ```
   Adding `persona` to `Settings` and `sanitize()` is the app's call; fall back to `DEFAULT_PERSONA_ID` for unknown ids (for example a bot removed from `bots.json`). Ratings are always 600 to 2600; a `god` bot's rating is skipped, as above.
2. If the user changes style or rating by hand afterwards, keep the persona: it is a character, not a lock on the settings.
3. Use the persona's name and avatar in the bot's player row (`fill()` in `renderPlayers`) instead of the plain "Bot" initial: `avatarView(persona, commentator.mood).html` (always `'calm'` for a bot without moods; see below). A picture the user chose with "Use your own image" replaces it on that device.

## Showing commentary

Mount the bubble once, next to the bot's player row (for example inside `#playerTop` under the name, or just above the board on phones):

```ts
const chat = mountChatBubble(document.getElementById('botChat')!);
chat.setMuted(!settings.commentary); // a new on/off toggle in Settings, default on
```

`chat.say(line, persona)` shows the newest line beside the avatar, fades it after 4 to 9 seconds (by length), keeps the last 20 lines in a log behind the speech icon, and announces the line in its own `aria-live="polite"` region. The bubble's space is reserved, so nothing below it moves when it appears or fades. `chat.clear()` empties the bubble and the log (use on persona change). `setMuted(true)` hides it and makes `say` a no-op.

Only send commentary in `bot` mode. Manual mode and the Setup tab stay quiet.

## Which events to send, and from where

Create one commentator per persona choice: `personaModule.createCommentator(persona)` without a seed in the app (it seeds itself randomly), with a seed in tests. Call `comment(ev)` and pass a non-null result to `chat.say`. Do not call `reset()` between games in the app; it replays the same seed, so every game would sound the same.

| Event | Where in `app.ts` | Fields |
| --- | --- | --- |
| `game-start` | `$('newGame')` click, after `store.reset()`; on startup when no game was restored; after a persona change | `by: 'bot'`, `moveNumber: 0` |
| `move`, `capture`, `check`, `castle`, `promotion` | The `store.on` annotation branch, where a move's final label is announced (`last.label && !last.provisional && !announced.has(last)`). One event per ply. | see below |
| `game-end` | When `store.result().over` first becomes true for the current game (for example in `renderGameOver`, guarded by a flag cleared on new game and undo) | `result`, `reason`, `moveNumber` |
| `undo` | `$('undo')` click, after `store.undo()` | `by: 'user'`, `moveNumber` |
| `idle` | A timer: 30 seconds into the user's turn with no move, once per turn. Clear it on any move, undo or new game. | `by: 'user'`, `moveNumber` |
| `eval-swing` | Optional. Only if the app notices a big swing that no move event carried (for example a deeper search revising a label). Move events already carry the win chances. | `winBefore`, `winAfter` |

Build a move event from a labelled `MoveRecord` (index `i` in `store.moves`):

```ts
function moveEvent(i: number): CommentEvent {
  const rec = store.moves[i];
  const by = rec.color === store.userColor ? 'user' : 'bot';
  const white = (s?: Score) => (s ? winChance(s) : 50); // evalAfter is from White's side
  const mover = (w: number) => (rec.color === 'white' ? w : 100 - w);
  const prev = i > 0 ? store.moves[i - 1].evalAfter : undefined;
  const san = rec.san;
  const kind = san.startsWith('O-O') ? 'castle' : san.includes('=') ? 'promotion'
    : /[+#]/.test(san) ? 'check' : san.includes('x') ? 'capture' : 'move';
  return {
    kind, by, san, quality: rec.label,
    opening: rec.opening?.name,
    winBefore: mover(white(prev)),
    winAfter: store.result(i).over ? undefined : mover(white(rec.evalAfter)),
    moveNumber: Math.floor(i / 2) + 1, // adjust if the game starts with Black to move
  };
}
```

Leave `winAfter` out on the final move of a finished game: the coach stores mate as `{ mate: 0 }` there, which would read as a loss for the mover. The `game-end` event covers that moment.

Map the result for `game-end` from the store: `'1-0'` is `user-won` when the user is White, `'0-1'` when Black, `'1/2-1/2'` is `draw`. Pass `reason` straight from `GameResult.reason` ("checkmate", "stalemate", "threefold repetition", and so on).

### What the commentator does with them

- It always speaks on `game-start`, `game-end`, a `brilliant`, `blunder` or `miss` move (either side), and any event whose win chance moved by 20 points or more. A bot with `"talk": "every move"` (chess) speaks on everything.
- Everything else gets a line 1 time in N, from `"talk": "1 in N"` in `bots.json` (`"1 in 3"` unless set). After 5 quiet events in a row the next one speaks, so it never goes silent for long.
- It tries the bot's `[extra....]` sections first, then the sections for the event from the most fitting to the most general (for a user blunder: `[user.blunder]`, then `[user.mistake]`, then `[user.any]`). A bot whose file has no fitting section stays quiet for that event.
- One line per move: a second event for the same `by` and `moveNumber` is ignored, except that a mandatory event may follow an optional line once. Send one event per ply and this never matters.
- It never repeats a line, or the same line template with a different move, within its last 10 lines.
- Placeholders are `{san}`, `{opening}`, `{move}` (move number), `{reason}` and `{win}` (the user's win chance). Lines whose data is missing are skipped, so leaving out `opening` or `winAfter` is always safe.
- The same seed gives the same lines for the same events.

## chess, the protagonist

chess was first specified under the working name "Coach Vex". That name is gone: everything uses `chess`. There is no `coach-vex` persona.

### Framing (the leader's words)

> You are Evil chess player named "chess", a ruthless, unblinking chess bot who treats every game like a public execution. Never play a quiet or passive move when a check, capture, sacrifice, or direct mating threat exists. Open aggressively with sharp gambits (such as the Caro-Kann fantasy lines, Vienna Gambit, or Stafford-style traps), launch early flank pawn storms, and relentlessly target the opponent's king before castling. Sacrifice material, especially rooks, whenever it tears open lines, creates forcing complications, or traps the opponent in a miserable defense. If forced to choose between winning cleanly in an endgame and dragging the opponent into a chaotic, suffocating mating net, always choose suffering. After every move, deliver one short, deadpan, eerie line mocking hesitation, passive play, or blunders, and never offer or accept a draw.

Persona: id `chess`, title "Every game is an execution.", human style, rating 1800, accent `#a9c23f` (a sickly green), first card and default (all set in `bots/bots.json`). Its picture comes from the `avatar` field; as a bot with moods it may also have `avatarEvil`, a second picture for the evil mood. Until a picture is added it shows the placeholder "C" on its green.

### chess move choice

`BotController.ownMove` in `src/game/bot.ts` implements this for any bot, from its `"repertoire"`, `"forcing"` and `"fullStrengthAfterBlunder"` fields; the numbers below are chess's values there. chess always attacks, even when that is slightly unsound, and sometimes suffers for it. The Play tab shows its `"info"` text and `"tag"` ("1800 · Gambits") while it plays its own way.

1. **Opening repertoire** (`bots/repertoire/chess.txt`). As White: the Vienna Gambit (1.e4 e5 2.Nc3 Nf6 3.f4) and, against the Caro-Kann, the Fantasy Variation (1.e4 c6 2.d4 d5 3.f3). As Black: the Stafford Gambit against 1.e4 e5 2.Nf3 (2...Nf6 3.Nxe5 Nc6), and the Englund Gambit against 1.d4. Followed while the game stays in it, by any move order, then rule 2.
2. **The rule for every other move** (`"forcing"`). Ask Stockfish for its 5 best lines at depth 12. Keep the candidates within 1.0 pawn (`margin`) of the best line. Score each by its `weights` and play the highest score:
   1. a check or a mate threat: `check` (+3);
   2. a capture: `capture` (+2); a sacrifice: `sacrifice` (+3), with a rook: `rookSacrifice` (+4);
   3. a move that hits the squares around the enemy king: `kingZone` (+1); a pawn storm on the king's flank: `pawnStorm` (+1);
   4. a quiet backward move: `quietRetreat` (-2).
   Ties go to Stockfish's order.
3. **Choose suffering.** From `winningFrom` (2.0 pawns) up, a like-for-like trade scores `simplifyingTrade` (-2) and a piece joining the attack near the king `closerToKing` (+1).
4. **Never a draw.** chess never offers or accepts a draw. From `notLosingFrom` (-0.5 pawn) up, it avoids moves that repeat a position or stalemate when another candidate exists. If the game is drawn anyway, the commentator refuses it out loud (`[extra.draw]`).
5. **One blunder and the player is gone** (`"fullStrengthAfterBlunder": true`). From the player's first blunder of the game (the first final `blunder` label on a user move) until the game ends, the bot plays at full strength: no repertoire, no pause, Stockfish at God-style search (`movetime 1500`), and for a forcing bot the narrow `marginAfterBlunder` (0.3 pawn). The app waits up to 4 seconds for the coach's label before such a bot replies, and reads `commentator.userBlundered`. It stays on through undo; only a new game resets it.

### Commentary and moods

- chess speaks on **every** event (`"talk": "every move"`): every move by either side, `game-start`, `game-end`, `undo` and `idle`. It still says one line per move.
- Its extra sections in `bots/lines/chess.txt` come first, before the mood sections: `[extra.hesitation]` (`idle`), `[extra.passive]` (quiet user moves), `[extra.first-blunder]` and `[extra.blunder-again]`, `[extra.sacrifice]` and `[extra.rook-sacrifice]` (its own brilliant moves), `[extra.mate]` (checks, or the player's win chance at or below `extraLines.mateAt`, 10), `[extra.winning]` (the player's win chance at or below `extraLines.winningAt`, 30, and its wins) and `[extra.draw]`. Each has at least 10 lines.
- `moodOf(rules, moveNumber, botWinChance, lastUserQuality?, userHasBlundered?)` returns `'calm'`, `'uneasy'` or `'evil'`, first match wins: evil once the user has blundered this game, or right after a user blunder; evil if the bot's win chance is at or below `moods.evilAt` (15); uneasy if it is below `moods.uneasyBelow` (40), from move `moods.uneasyFromMove` (25) on, or after a user brilliant or great move; otherwise calm. In the uneasy mood the bot tries its `[uneasy ...]` sections before the normal ones; in the evil mood it uses only `[evil ...]` sections.
- **Calm** is deadpan and teacherly. **Uneasy** is the smile cracking ("I saw that move. I see every move."). **Evil** is full creepy ("HOW DARE YOU.", "We are not done."). The moment chess blunders itself it shows the evil face for that move.
- **One blunder and the player is gone:** on the user's first blunder it says one `[extra.first-blunder]` line ("There it is.", "Now you are mine.", "I told you I was watching.") and from then on uses only evil lines and extra lines, never calm or uneasy ones, until the next `game-start`.

The commentator tracks all of this itself; the app only reads it:

```ts
const c = commentator as PersonaCommentator;
const line = c.comment(ev);
const face = avatarView(persona, c.mood); // always 'calm' for a bot without moods
if (line) chat.say(line, persona, face.html);
if (profileOf(persona.id).fullStrengthAfterBlunder && c.userBlundered) fullStrength = true; // rule 5 above
```

Use the same `avatarView(persona, c.mood)` in the bot's player row so the two faces match, and add the class `av-tint` when `face.tint` is true. Calm and uneasy use the calm picture. Evil uses `avatarEvil` when `bots.json` has one; otherwise the calm picture (or the placeholder, or the user's own picture) with a red tint and glow, as `tint` says.

## Accessibility

- The bubble has its own polite live region. The app's existing `announce()` already speaks move labels ("Blunder. ..."), so a screen reader user hears both. That is acceptable, but if it proves noisy, mute the bubble's live region when the coach feedback announcement fires for the same move, or offer the commentary toggle.
- The picker is a `radiogroup`: arrow keys move and select, Home and End jump, Space and Enter select. Each card is at least 64 px tall. The selected persona's bio shows under the grid and is linked with `aria-describedby`.
- Persona colours are checked in the tests at 4.5:1 against the bubble background. Animations stop under `prefers-reduced-motion`.

## Tone, and the no-real-people rule

- The site is public. No persona may use, or be recognisable as, a real person: no real names, photos, likenesses, signature catchphrases or channel names of streamers, players or celebrities. The characters only nod to familiar chess-internet archetypes (the hype coach, the blitz speed demon, the challenge host, the grumpy club veteran, the calm teacher, the park hustler, the engine).
- Bot pictures are drawn by human illustrators, never AI-generated, and credited in `bots.json` (`credits`). No photos, traced likenesses or existing characters.
- Lines are friendly and PG. Teasing the move is fine ("you left that hanging"); insulting the person is not. chess is unsettling, but its menace is aimed at the king on the board: the execution metaphor is about the game, there are no threats of real harm, and no slurs.
- chess nods to the "creepy coach bot" meme without copying anyone: no real person's name, look or catchphrase (in particular no glasses, goatee and red hoodie look).
- No em dashes in lines or docs.
- `test/persona.test.ts` has a small denylist of real names and catches em dashes. When adding lines, run `npx vitest run test/persona.test.ts` and keep at least 6 usable lines per case (8 for brilliant and blunder).
