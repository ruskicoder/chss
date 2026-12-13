# Persona and commentary integration

This note is for whoever wires `src/persona` into `src/ui/app.ts`. The module is self-contained: no engine calls, no storage, no network. The app sends it game events and shows the lines it returns.

## What is in the module

| File | What it holds |
| --- | --- |
| `src/persona/types.ts` | The shared contract. Byte-identical on every branch; do not edit it on one side only. |
| `src/persona/index.ts` | `personaModule` (personas and `createCommentator`), plus helpers re-exported for the app. |
| `src/persona/personas.ts` | The cast, `DEFAULT_PERSONA_ID`, `ratingLabel(p)`, `STYLE_LABEL`, `personaById(id)`. |
| `src/persona/chessChar.ts` | The protagonist `chess`: `chessMood(ev, current)`, `chessAvatar(mood)`, `CHESS_EVIL_SVG`, `CHESS_CALM_SVG`, `CHESS_PLAY_NOTES`. |
| `src/persona/avatars.ts` | Original SVG avatars (64x64, under 2 KB each). |
| `src/persona/lines.ts` | Phrase banks per persona, plus the evil mood lines for `chess`. |
| `src/persona/commentator.ts` | `createCommentator(persona, seed)`: picks lines, applies the speaking rules. |
| `src/persona/persona.css` | Styles for both UI pieces, imported by them. Class names start with `pc-`. |
| `src/ui/chatBubble.ts` | `mountChatBubble(container)` returns `{ say, clear, setMuted }`. |
| `src/ui/botPicker.ts` | `mountBotPicker(container, personas, selectedId, onSelect)` returns `{ setSelected }`. |

## The cast

There are 8 personas: the protagonist `chess` (first card, default) and 7 opponents.

| id | Name | Title | Style | Rating |
| --- | --- | --- | --- | --- |
| `chess` | chess | Your coach. Always watching. | human | 1500 |
| `coach-rally` | Coach Rally | Hype coach | human | 1200 |
| `flick` | Flick | Blitz specialist | speed | 2500 |
| `captain-confetti` | Captain Confetti | Challenge host | balanced | 900 |
| `old-bertram` | Old Bertram | Club veteran | human | 1700 |
| `sensei-juniper` | Sensei Juniper | Calm teacher | balanced | 1500 |
| `park-bench-pat` | Park Bench Pat | Park hustler | human | 1900 |
| `the-machine` | The Machine | Engine | god | shown as "max" |

`chess` uses the app's current defaults (human, 1500), so picking the default persona changes nothing about how the bot plays today. Its character is an attacker (see `CHESS_PLAY_NOTES`): if the app later gains a way to bias move choice, chess should prefer checks, captures and threats against the king among the candidate moves.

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

- It always speaks on `game-start`, `game-end`, a `brilliant`, `blunder` or `miss` move (either side), and any event whose win chance moved by 20 points or more.
- Everything else gets a line about 1 time in 3. After 5 quiet events in a row the next one speaks, so it never goes silent for long.
- One line per move: a second event for the same `by` and `moveNumber` is ignored, except that a mandatory event may follow an optional line once. Send one event per ply and this never matters.
- It never repeats a line, or the same line template with a different move, within its last 10 lines.
- Placeholders are `{san}`, `{opening}`, `{move}` (move number), `{reason}` and `{win}` (the user's win chance). Lines whose data is missing are skipped, so leaving out `opening` or `winAfter` is always safe.
- The same seed gives the same lines for the same events.

### chess and its moods

chess is calm while the user plays well and turns playfully evil when the user slips or the bot takes over. `chessMood(ev, current)` holds the rules: new game and undo reset to calm; a user mistake, blunder or miss turns evil; a user brilliant, great or best move, or a bot mistake, calms it; otherwise the user's win chance decides (25 or below evil, 50 or above calm, the mood holds in between); the game ends evil only if the bot won.

The commentator applies this itself and picks evil lines while evil. For the avatar, read the mood after each `comment` call:

```ts
const line = commentator.comment(ev);
const mood = (commentator as PersonaCommentator).mood; // 'calm' for everyone but chess
const face = persona.id === CHESS_ID ? { ...persona, avatarSvg: chessAvatar(mood) } : persona;
if (line) chat.say(line, face);
```

Use the same `chessAvatar(mood)` in the bot's player row so the two faces match.

## Accessibility

- The bubble has its own polite live region. The app's existing `announce()` already speaks move labels ("Blunder. ..."), so a screen reader user hears both. That is acceptable, but if it proves noisy, mute the bubble's live region when the coach feedback announcement fires for the same move, or offer the commentary toggle.
- The picker is a `radiogroup`: arrow keys move and select, Home and End jump, Space and Enter select. Each card is at least 64 px tall. The selected persona's bio shows under the grid and is linked with `aria-describedby`.
- Persona colours are checked in the tests at 4.5:1 against the bubble background. Animations stop under `prefers-reduced-motion`.

## Tone, and the no-real-people rule

- The site is public. No persona may use, or be recognisable as, a real person: no real names, photos, likenesses, signature catchphrases or channel names of streamers, players or celebrities. The characters only nod to familiar chess-internet archetypes (the hype coach, the blitz speed demon, the challenge host, the grumpy club veteran, the calm teacher, the park hustler, the engine).
- All art is original flat SVG made for this app. Do not replace it with photos or traced likenesses.
- Lines are friendly and PG. Teasing the move is fine ("you left that hanging"); insulting the person is not. chess's evil mood is a cartoon villain, never cruel.
- No em dashes in lines or docs.
- `test/persona.test.ts` has a small denylist of real names and catches em dashes. When adding lines, run `npx vitest run test/persona.test.ts` and keep at least 6 usable lines per case (8 for brilliant and blunder).
