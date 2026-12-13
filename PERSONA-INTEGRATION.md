# Persona and commentary integration

This note is for whoever wires `src/persona` into `src/ui/app.ts`. The module is self-contained: no engine calls, no storage, no network. The app sends it game events and shows the lines it returns.

## What is in the module

| File | What it holds |
| --- | --- |
| `src/persona/types.ts` | The shared contract. Byte-identical on every branch; do not edit it on one side only. |
| `src/persona/index.ts` | `personaModule` (personas and `createCommentator`), plus helpers re-exported for the app. |
| `src/persona/personas.ts` | The cast, `DEFAULT_PERSONA_ID`, `ratingLabel(p)`, `STYLE_LABEL`, `personaById(id)`. |
| `src/persona/chessChar.ts` | The protagonist `chess`: `chessMood(moveNumber, botWinChance, lastUserQuality?, userHasBlundered?)`, `chessAvatar(mood)`, `isQuietSan(san)`, `CHESS_PLAY_NOTES`, and re-exports of `CHESS_CALM_SVG` and `CHESS_EVIL_SVG`. |
| `src/persona/avatars.ts` | Original SVG avatars (64x64, under 2 KB each), plus `CHESS_EVIL_SVG`, the evil face of chess. |
| `src/persona/lines.ts` | Phrase banks per persona; for chess also the uneasy and evil mood banks and the framing banks (`CHESS_EXTRAS`). |
| `src/persona/commentator.ts` | `createCommentator(persona, seed)`: picks lines, applies the speaking rules. |
| `src/persona/persona.css` | Styles for both UI pieces, imported by them. Class names start with `pc-`. |
| `src/ui/chatBubble.ts` | `mountChatBubble(container)` returns `{ say, clear, setMuted }`. |
| `src/ui/botPicker.ts` | `mountBotPicker(container, personas, selectedId, onSelect)` returns `{ setSelected }`. |

## The cast

There are 8 personas: the protagonist `chess` (first card, default) and 7 opponents.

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

chess is the main character and gets its own section below: it comments on every move, has three moods, plays by an attacking move-choice rule, and switches to full strength after the player's first blunder.

The Machine stores `rating: 3200` only to satisfy the contract. Its style is `god`, which ignores the rating; show it with `ratingLabel(p)`, which returns `"max"`.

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
   Adding `persona` to `Settings` and `sanitize()` is the app's call; fall back to `DEFAULT_PERSONA_ID` for unknown ids. Ratings outside 600 to 2600 (only The Machine) must be clamped or skipped, as above.
2. If the user changes style or rating by hand afterwards, keep the persona: it is a character, not a lock on the settings.
3. Use the persona's name and avatar in the bot's player row (`fill()` in `renderPlayers`) instead of the plain "Bot" initial. For chess, use `chessAvatar(mood)` (see below).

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

- It always speaks on `game-start`, `game-end`, a `brilliant`, `blunder` or `miss` move (either side), and any event whose win chance moved by 20 points or more. chess speaks on everything (see its section).
- Everything else gets a line about 1 time in 3. After 5 quiet events in a row the next one speaks, so it never goes silent for long.
- One line per move: a second event for the same `by` and `moveNumber` is ignored, except that a mandatory event may follow an optional line once. Send one event per ply and this never matters.
- It never repeats a line, or the same line template with a different move, within its last 10 lines.
- Placeholders are `{san}`, `{opening}`, `{move}` (move number), `{reason}` and `{win}` (the user's win chance). Lines whose data is missing are skipped, so leaving out `opening` or `winAfter` is always safe.
- The same seed gives the same lines for the same events.

## chess, the protagonist

chess was first specified under the working name "Coach Vex". That name is gone: everything uses `chess` (id, name, `chessChar.ts`, `chessMood`, `CHESS_EVIL_SVG`). There is no `coach-vex` persona.

### Framing (the leader's words)

> You are Evil chess player named "chess", a ruthless, unblinking chess bot who treats every game like a public execution. Never play a quiet or passive move when a check, capture, sacrifice, or direct mating threat exists. Open aggressively with sharp gambits (such as the Caro-Kann fantasy lines, Vienna Gambit, or Stafford-style traps), launch early flank pawn storms, and relentlessly target the opponent's king before castling. Sacrifice material, especially rooks, whenever it tears open lines, creates forcing complications, or traps the opponent in a miserable defense. If forced to choose between winning cleanly in an endgame and dragging the opponent into a chaotic, suffocating mating net, always choose suffering. After every move, deliver one short, deadpan, eerie line mocking hesitation, passive play, or blunders, and never offer or accept a draw.

Persona: id `chess`, title "Every game is an execution.", human style, rating 1800, accent `#a9c23f` (a sickly green), first card and default. The avatar is original: a dark green hood with the face in shadow, a pale face, huge unblinking round eyes with tiny pupils and a too-wide fixed smile. No hair, glasses or beard. The evil face (`CHESS_EVIL_SVG`) has glowing red eyes, a wider grin and darker shading.

### chess move choice

The app implements this; the module only describes it (`CHESS_PLAY_NOTES`). chess always attacks, even when that is slightly unsound, and sometimes suffers for it.

1. **Opening repertoire.** As White: the Vienna Gambit (1.e4 e5 2.Nc3 Nf6 3.f4) and, against the Caro-Kann, the Fantasy Variation (1.e4 c6 2.d4 d5 3.f3). As Black: the Stafford Gambit against 1.e4 e5 2.Nf3 (2...Nf6 3.Nxe5 Nc6). Follow these while the game stays in them, then switch to rule 2.
2. **The rule for every other move.** Ask Stockfish for several lines (MultiPV 5 to 8). Keep the candidates within about 1.0 pawn (100 centipawns) of the best line, and never one that turns a won or level position into a forced mate against chess. Among those, play the most forcing:
   1. checks;
   2. captures and sacrifices, with rook sacrifices first among sacrifices;
   3. moves toward the enemy king: pieces landing closer to it, and pawn storms on the flank where it lives (or where it will castle, while it is still in the centre);
   4. anything else, by evaluation.
   Break ties by evaluation.
3. **Choose suffering.** Within the window, prefer keeping pieces on the board to trading down into a clean endgame. Avoid queen trades unless they win outright.
4. **Never a draw.** chess never offers or accepts a draw. Within the window, avoid moves that repeat a position (threefold) or allow stalemate when another candidate exists. If the game is drawn anyway, the commentator refuses it out loud.
5. **One blunder and the player is gone.** From the player's first blunder of the game (the first final `blunder` label on a user move) until the game ends, the app must switch chess to God style: full-strength Stockfish, best move every time. Read `commentator.userBlundered`, or track the same thing from the labels. It stays on through undo; only a new game resets it, and the bot then returns to the persona's human 1800 style.

Until the app implements rules 1 to 4, chess plays the plain human style at 1800. Rule 5 needs only the existing style switch.

### Commentary and moods

- chess speaks on **every** event: every move by either side, `game-start`, `game-end`, `undo` and `idle`. This overrides the 1 in 3 rate. It still says one line per move.
- Its framing banks come first, before the mood banks: hesitation (`idle`), passive quiet user moves, user blunders, its own sacrifices (a bot move labelled `brilliant`) and rook sacrifices (the same, with a rook move), checks and mating nets, the execution metaphor (when it is winning or has won), and refusing draws. Each has at least 10 lines.
- `chessMood(moveNumber, botWinChance, lastUserQuality?, userHasBlundered?)` returns `'calm'`, `'uneasy'` or `'evil'`, first match wins: evil once the user has blundered this game, or right after a user blunder; evil if the bot's win chance is 15 or less (the user is beating it); uneasy if it is below 40, from move 25 on, or after a user brilliant or great move; otherwise calm.
- **Calm** is deadpan and teacherly. **Uneasy** is the smile cracking ("I saw that move. I see every move."). **Evil** is full creepy ("HOW DARE YOU.", "We are not done."). The moment chess blunders itself it shows the evil face for that move.
- **One blunder and the player is gone:** on the user's first blunder it says one signature line ("There it is.", "Now you are mine.", "I told you I was watching.") and from then on uses only evil lines and framing lines, never calm or uneasy ones, until the next `game-start`.

The commentator tracks all of this itself; the app only reads it:

```ts
const c = commentator as PersonaCommentator;
const line = c.comment(ev);
const face = persona.id === CHESS_ID ? { ...persona, avatarSvg: chessAvatar(c.mood) } : persona;
if (line) chat.say(line, face);
if (persona.id === CHESS_ID && c.userBlundered && settings.style !== 'god') useGodUntilGameEnd(); // rule 5 above
```

Use the same `chessAvatar(c.mood)` in the bot's player row so the two faces match. Uneasy uses the calm face.

## Accessibility

- The bubble has its own polite live region. The app's existing `announce()` already speaks move labels ("Blunder. ..."), so a screen reader user hears both. That is acceptable, but if it proves noisy, mute the bubble's live region when the coach feedback announcement fires for the same move, or offer the commentary toggle.
- The picker is a `radiogroup`: arrow keys move and select, Home and End jump, Space and Enter select. Each card is at least 64 px tall. The selected persona's bio shows under the grid and is linked with `aria-describedby`.
- Persona colours are checked in the tests at 4.5:1 against the bubble background. Animations stop under `prefers-reduced-motion`.

## Tone, and the no-real-people rule

- The site is public. No persona may use, or be recognisable as, a real person: no real names, photos, likenesses, signature catchphrases or channel names of streamers, players or celebrities. The characters only nod to familiar chess-internet archetypes (the hype coach, the blitz speed demon, the challenge host, the grumpy club veteran, the calm teacher, the park hustler, the engine).
- All art is original flat SVG made for this app. Do not replace it with photos or traced likenesses.
- Lines are friendly and PG. Teasing the move is fine ("you left that hanging"); insulting the person is not. chess is unsettling, but its menace is aimed at the king on the board: the execution metaphor is about the game, there are no threats of real harm, and no slurs.
- chess nods to the "creepy coach bot" meme without copying anyone: no real person's name, look or catchphrase (in particular no glasses, goatee and red hoodie look).
- No em dashes in lines or docs.
- `test/persona.test.ts` has a small denylist of real names and catches em dashes. When adding lines, run `npx vitest run test/persona.test.ts` and keep at least 6 usable lines per case (8 for brilliant and blunder).
