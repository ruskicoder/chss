# Design Document

## Overview

CHSS is a static single-page app: TypeScript, built with Vite, no UI framework. The screen follows Draft A (`mocks/a-classic-green.html`), picked by the leader on 2026-12-13: evaluation bar and board on the left, a tabbed panel (Play, Analysis, Setup, Settings) on the right, the single-row move history under the board.

Two engines run in Web Workers on the user's device:

- **Stockfish 19 lite, single-threaded** (`stockfish` npm 19.0.2, files `stockfish-19-lite-single.js` 28 KB and `.wasm` 1.8 MB). It runs live analysis, threat search, move labels and the God bot. Measured in Node on this workstation: depth 20 from the start position in about 1 s, peak about 80 MB above Node's own 45 MB.
- **Maia-3** (`maia3_simplified.onnx`, 45,683,801 bytes, from CSSLab/maia-platform-frontend, GPL-3.0) on onnxruntime-web 1.31.1 (`ort-wasm-simd-threaded.wasm`, 14.8 MB), `numThreads = 1`. It runs the Human, Balanced and Speed bots and the human-move arrow. Downloaded only when first needed, then stored in IndexedDB.

Open questions from the requirements are settled here with my defaults, which the leader can overturn: Speed means fast replies with the most likely human move; playing from an earlier position in Manual mode deletes the later moves; no clock.

## Architecture

```mermaid
flowchart LR
  subgraph Main thread
    UI[UI: board, panel, history] --> Store[GameStore]
    Store --> UI
    Store --> Coach[Coach: labels and feedback]
    Store --> Bot[BotController]
  end
  subgraph Workers
    SF[Stockfish worker]
    MA[Maia worker + ORT]
  end
  Coach <--> SFQ[EngineQueue] <--> SF
  Bot <--> SFQ
  Bot <--> MaiaClient <--> MA
  UI --> Book[Opening book JSON]
  SW[Service worker] -. caches .-> Files[(static files)]
```

Data flow for one move:

1. The user drops a piece. `chessground` reports `from, to`; `GameStore.play()` validates with `chess.js`, appends a `MoveRecord`, moves the cursor and emits `changed`.
2. `EngineQueue` stops the current search and starts live analysis of the new position (`go infinite`, MultiPV from settings, at least 3 while the hint is on). Info lines stream to the UI: eval bar and lines. The best-move arrows go through `ArrowStabilizer` (below) and are redrawn only when it changes them.
3. `Coach` compares the previous position's best score with the new position's score and sets the move label. The label is shown at once as provisional and fixed when both searches reach depth 14 (about 0.3 s on desktop by the measured speed) with two lines for the position before; a move that gives up material waits for depth 16, since sacrifices often look bad at shallow depth (Lasker v Bauer, 15.Bxh7+: +1.91 at depth 14, +5.78 at depth 16).
4. If the Threat arrow is on, `EngineQueue` runs a 150 ms search on the null-move position before resuming live analysis.
5. In Bot mode, when the bot is to move, `BotController` asks Maia, Stockfish or both, waits its think delay, then calls `GameStore.play()`.

Footprint: the app shell (HTML, CSS, JS bundle) is expected under 200 KB; Stockfish adds 1.9 MB; the opening book is loaded on first use. Maia and ORT (about 60 MB) load only when a Maia style or the human-move arrow is first used.

## Components and Interfaces

### Board (`src/ui/board.ts`)
Wraps `chessground` 9.2.1. Config: `movable.dests` from `chess.js`, `premovable` off, `drawable.autoShapes` for engine arrows (brushes `best`, `best2`, `best3` green at opacity 0.9, 0.55 and 0.3 and decreasing width, `threat` red, `human` blue) and move-label badges (`customSvg` on the destination square), `drawable.enabled` for the user's own right-drag arrows. Exposes `set(fen, lastMove, dests, orientation)`, `setShapes(shapes)` (a no-op when the shapes are unchanged), `onMove(cb)`. Selecting, hovering or dragging a piece never calls `setShapes`.

### ArrowStabilizer (`src/engine/stableArrows.ts`)
Turns live analysis into at most 3 ranked best-move arrows that do not jump. Lines are looked at once per new depth. Nothing is drawn before depth 12 unless the search is complete. A new rank-1 move replaces the shown one only at depth 12 or more and only if it is better by 15 centipawns or more, changes the mate status, or has been the engine's top move at 2 depths in a row; a shown move that drops out of the engine's lines is replaced at once. Ranks 2 and 3 keep their order unless the lower one becomes 15 centipawns better. A search restarted for the same position is ignored until it is deeper than before. The Analysis tab marks lines with the same ranks; the legend shows the three tiers. Threat and human arrows are drawn after the engine arrows.

### GameStore (`src/game/store.ts`)
The single source of truth: `startFen`, `moves: MoveRecord[]`, `cursor`, `mode`, `userColor`. Methods `play(uci)`, `goto(index)`, `undo()`, `load(fen)`, `reset()`. Emits `changed`. Playing while `cursor < moves.length - 1` truncates later moves (Requirement 6.4).

### EngineQueue (`src/engine/stockfish.ts`)
One Stockfish worker, one job at a time. Job kinds by priority: `botMove` (God style, `go movetime 1500`), `threat` (`go movetime 150`), `analyse` (`go infinite`, restarted on every position change). Starting a job sends `stop` and waits for `bestmove` before the next `position`. Parses `info depth … multipv … score cp|mate … pv …` into `Line[]`. `setoption name MultiPV`, `Hash 16`.

### MaiaClient (`src/engine/maia.ts`, `public/maia-worker.js`)
The worker is adapted from Maia's `public/maia-worker.js` (memory cap, IndexedDB model cache, download progress). Input preparation is ported from Maia's `tensor.ts` (`boardToMaia3Tokens`, `mirrorFEN`, `mirrorMove`, `all_moves_maia3*.json`) to `chess.js`. Inputs `tokens` (1×64×12), `elo_self`, `elo_oppo` (float); outputs `logits_move` (4352) and `logits_value` (loss, draw, win for the side to move). `policy(fen, elo) → {uci, p}[]` masks illegal moves, applies softmax and un-mirrors moves when Black is to move.

### BotController (`src/game/bot.ts`)
| Style | Engine | Rule | Delay |
|---|---|---|---|
| Human | Maia at rating R | Sample from the policy (temperature 1, top-p 0.95) | 0.6 to 2 s |
| Balanced | Maia, then Stockfish | Take Maia moves with p ≥ 0.05 (max 5); Stockfish scores them (`searchmoves`, depth 10); play the best-scoring one | 0.6 to 2 s |
| Speed | Maia at rating R | Play the most likely move (temperature 0) | none |
| God | Stockfish | Best move, `movetime 1500`, rating ignored | none |

If Maia fails to load, the bot offers God or a Stockfish-limited fallback (`UCI_LimitStrength`, `UCI_Elo`) and says so (Requirement 9.4).

#### chess, the default opponent (`chessBookMove`, `scoreChessCandidates`, `chessPick`, `BotController.chessMove`)
chess plays its own rule while the style is its native Human (if the player picks another style by hand, that style plays), and always once the player has blundered. It does not use Maia.

1. **Repertoire**, by the position's book key (moves so far, then the reply): as White 1.e4; 1...e5 2.Nc3, then 3.f4 after 2...Nf6 or 2...Nc6 (Vienna Gambit); 1...c6 2.d4, 2...d5 3.f3 (Fantasy Variation). As Black 1.e4 e5; 2.Nf3 Nf6; 3.Nxe5 Nc6 (Stafford Gambit); 1.d4 e5; 2.dxe5 Nc6; 3.Nf3 Qe7 (Englund Gambit). Book moves need no search and keep the 0.6 to 1.8 s think delay.
2. **Scorer.** Out of book: Stockfish `go depth 12`, MultiPV 5. Candidates are lines within 100 cp of the best (30 cp at full strength). Score: check or mate threat (a line with mate > 0, or a mate in 1 if the mover could move again) +3; capture +2; sacrifice (the coach's `sacrifice()` test) +3, rook sacrifice +4; attacks a square next to the enemy king +1; a, b, g or h pawn push on the enemy king's flank +1; quiet backward piece move -2. Highest score wins; ties go to Stockfish's order.
3. **Suffering.** When the best line is +200 cp or more: a trade of equal non-pawn pieces -2, a move that raises the number of own pieces within two squares of the enemy king +1.
4. **No draws.** When the best line is -50 cp or better, candidates that reach a position already seen this game, stalemate or a drawn position are dropped while another candidate remains. There are no draw offers in the app.
5. **One blunder.** The app waits up to 4 s for the final label of the player's last move before chess replies. From the player's first final Blunder label (or the commentator's `userBlundered`) to the next new game, setup load or persona change, chess skips the book and searches `go movetime 1500` at MultiPV 5 with the 30 cp margin. The flag survives undo. The player row then reads "chess (full strength)".

### Personas and commentary (`src/persona/`, `src/ui/botPicker.ts`, `src/ui/chatBubble.ts`)
See `PERSONA-INTEGRATION.md`. The Play tab shows the picker above the colour choice; picking a persona sets the style and rating (God personas keep the rating), starts a new commentator and sends `game-start`. The bubble sits inside the bot's player row, beside its name, with its own log button; it is hidden in Manual mode and when Commentary is off in Settings (the commentator still sees every event, so chess's mood and the blunder rule keep working). Events: `game-start` (new game, startup without a restored game, setup load, persona change), one move event per ply in order once its label is final, `game-end` after the last move's line (or 4 s later if that label never arrives), `undo`, and `idle` 30 s into the player's turn, once per turn. Restored games and moves made in Manual mode get no lines. chess's avatar in the player row follows `avatarView(persona, commentator.mood)`: calm and uneasy share the calm picture; evil uses the `avatarEvil` picture from `bots/bots.json` when there is one, otherwise the calm picture (or placeholder) with a red tint and glow, and always a red ring. Bot values and pictures come from `bots/bots.json` and `bots/avatars/` (see "Changing the bots" in README.md).

### Piece styles (`src/ui/pieceSets.ts`, `src/ui/piecePicker.ts`, `public/pieces/`)
`PIECE_SETS` lists the styles in picker order: CHSS (default), CHSS Flat, CHSS Outline, cburnett, Chessnut, Fantasy, Spatial, Celtic, Firi, Shapes. Each style except cburnett has a class `pieces-<id>`; the three CHSS styles have static CSS files (`src/ui/pieces-chss*.css`), the others get rules generated at startup by `pieceSetCss(BASE)` (12 rules per set, pointing at `public/pieces/<id>/{w,b}{K,Q,R,B,N,P}.svg`). cburnett is chessground's own CSS, so it needs no class. The class sits on `main.boardcol` (board, drag ghost, promotion picker) and on the Setup pane (palette), not on `<body>`, so each card in the Settings picker can show its own style: four squares in the current board colours with a white king, black queen, white knight and black pawn. The picker is a radiogroup (arrow keys, Home and End move the choice). The palette's piece tiles use the board colours (white pieces on the dark square colour, black pieces on the light one) so every set keeps its outline contrast on the dark panel. Sources and licences per set: `NOTICE.md`.

### Custom avatars (`src/ui/avatarStore.ts`, `src/ui/botPicker.ts`)
Each card in the bot picker shows the bot's picture from `bots/bots.json` (or its placeholder) and has "Use your own image" (a hidden file input for PNG, JPEG, WebP, GIF, BMP and AVIF up to 20 MB) and "Reset to default" (shown once a picture is set). The picture is decoded with `createImageBitmap`, cropped to the centred square and drawn at 128 x 128 into a canvas, saved as PNG in IndexedDB (database `chss`, store `avatars`, key = persona id; an in-memory map when IndexedDB is unavailable) and shown through an object URL in the picker card and the bot's player row. For chess it replaces every mood's face; in the evil mood the player row adds a red ring and glow and a red tint on the picture. Nothing is uploaded and nothing is added to the repository.

### Coach (`src/game/coach.ts`)
Win chance for the side to move, from centipawns (Lichess formula): `W = 50 + 50 * (2 / (1 + exp(-0.00368208 * cp)) - 1)`; mate counts as 100 or 0. `loss = W(best before) - W(after, mover's view)`.

| Label | Rule (first match wins) |
|---|---|
| Book | Position after the move is in the opening book and every earlier move was Book |
| Brilliant | Best or Excellent, and the move sacrifices material (below), and the mover's W after ≥ 45 (not losing), and the mover was not already winning without it: W of the best line other than the move played < 90 (W before when there is no other line) |
| Great | Played the engine's best move, and the second line is at least 10 points of W worse |
| Best | Played the engine's best move, or loss ≤ 0.5 |
| Miss | The opponent's previous move was a Mistake or Blunder, and loss ≥ 10 |
| Excellent / Good / Inaccuracy / Mistake / Blunder | loss < 2 / < 5 / < 10 / < 20 / ≥ 20 |

A move sacrifices material when it gives up at least 2 points net and at least a knight or bishop's worth of its own pieces (so a rook for a minor piece, the exchange, counts), compared with the move that keeps the most material. "Gives up" is measured two ways and the larger counts: a capture search after the move (captures and promotions, all moves in check, stand-pat for both sides, 6 plies), which sees a piece left en prise even when the engine's reply declines it; and the engine line after the move, at plies 2 and 4. Comparing with the move that keeps the most material means a loss every move shares (a forked rook) is not a sacrifice and a piece every move could win back is not a gain. Trades, recaptures and pawn sacrifices give 0.

Why Brilliant never fired before v2: it needed W before < 97, which a sacrifice that leads to mate never meets (mate counts as 100); it measured material only along the engine line, which often declines the sacrifice; it measured against the current material, so a sacrifice that also wins back a hanging piece (Lasker v Bauer, 15.Bxh7+) counted as a gain; and labels were fixed at depth 14, where many sound sacrifices still look bad.

The feedback text names the label, the better move in SAN and its score. The game-end summary counts labels per side.

### Opening book (`scripts/build-openings.mjs`, `public/openings.json`)
Built at build time from lichess-org/chess-openings `a.tsv` to `e.tsv` (CC0-1.0, 395 KB in total). Each PGN line is replayed with `chess.js`; the key is the FEN without move counters, the value `{eco, name}`.

### Service worker (`public/sw.js`)
Precaches the app shell, Stockfish files and the opening book on install; caches Maia and ORT files after their first download. Cache name carries the build hash so a new deploy replaces the old files.

### Sound (`src/ui/sound.ts`, `public/sounds/`, `scripts/build-sounds.mjs`)
Sounds are real recordings of wooden chess pieces (CC0, Freesound; sources per file in `NOTICE.md`), cut and encoded by `scripts/build-sounds.mjs` into mono 44.1 kHz Ogg Vorbis and MP3 files of 1 to 16 KB: move, capture, check, castle, promote, start, end, illegal and tick (history steps and undo). The player fetches the bytes at startup (the service worker precaches them) and decodes them with Web Audio once the audio context exists; Ogg is used where `canPlayType` says it is supported, MP3 otherwise, and if the first format fails to decode the other one is tried. A sound asked for while its file is still decoding plays if the decode finishes within 400 ms. Only when both formats fail for a sound does it use the synthesised fallback (a short wooden knock and the old tone set), with one `[chss] sound` warning in the console. The audio context is created on the first pointer or key press (browser autoplay rules); before that nothing plays. Sounds play only for moves as they are made (user, typed or bot), never for moves replayed while stepping through history. Settings: Sound on or off (also the mute button in the header) and volume, on at 60 % by default; both apply to recordings and fallback alike.

### Settings (`src/settings.ts`)
`localStorage` key `chss.settings.v1`: theme, toggles, rating, style, MultiPV, always-queen, sound, volume, persona (default `chess`, unknown ids fall back to it), commentary (on), pieces (any id in `PIECE_SETS`, default `chss`; unknown ids fall back to it). Custom avatars are not settings: they live in IndexedDB (see Custom avatars). New visitors start with chess's style and rating (Human, 1800).

## Data Models

```ts
type Uci = string; // e2e4, e7e8q
interface Line { multipv: number; depth: number; cp?: number; mate?: number; pv: Uci[] }
interface MoveRecord {
  uci: Uci; san: string; fenAfter: string;
  label?: Label; provisional?: boolean;
  bestBefore?: { uci: Uci; cp?: number; mate?: number };
  evalAfter?: { cp?: number; mate?: number; depth: number };
}
type Label = 'book'|'brilliant'|'great'|'best'|'excellent'|'good'|'inaccuracy'|'mistake'|'blunder'|'miss';
interface Settings {
  theme: 'green'|'blue'; style: 'human'|'balanced'|'speed'|'god'; rating: number;
  hint: boolean; threat: boolean; humanArrow: boolean; dots: boolean; labels: boolean;
  evalBar: boolean; multiPv: number; alwaysQueen: boolean;
  sound: boolean; volume: number; // volume 0..1
}
```

Validation: FEN through `chess.js` `validateFen` plus the editor checks of Requirement 7.5. Rating clamped to 600 to 2600 (assumed range; Maia's code passes the rating as a raw float, and I have not found a published range).

The null-move FEN for the threat search swaps the side to move and clears the en passant square; it is skipped when the side to move is in check, since the swapped position would be illegal.

## Error Handling

| Error | Detection | User sees | Recovery |
|---|---|---|---|
| Stockfish fails to start | worker `error` or no `uciok` in 5 s | "Analysis engine failed to start" banner with Retry | Retry creates a new worker |
| Maia download fails | fetch error or size mismatch | "Couldn't download the human model (45.7 MB)" with Retry | Retry; bot falls back as above |
| Maia out of memory | `RangeError` in worker | "Not enough memory for the human model on this device" | Retry in a new worker after 1, 3, 8 s (Maia's pattern); else fall back |
| Invalid FEN | `validateFen` | Inline message naming the problem | Previous position kept |
| Illegal move | `chess.js` rejects | Piece snaps back | none needed |
| Storage full (IndexedDB) | quota error | Model works this visit, notice "won't be saved offline" | none |

Errors are logged to the console with a `[chss]` prefix; nothing is sent anywhere.

## Testing Strategy

- **Unit (Vitest, `--no-file-parallelism`):** win-chance formula and label table with fixed scores; sacrifice detection and the Brilliant label on real positions with recorded Stockfish lines (`test/brilliant.test.ts`; `npm run check:brilliant` runs the same positions against Stockfish); the arrow stabiliser (info lines in, arrows out); chess's repertoire and move scorer (`test/chessBot.test.ts`: forcing moves within the margin, the rook sacrifice bonus, the narrower margin after a blunder, book moves, repetition avoided when not losing); persona lines and moods (`test/persona.test.ts`); null-move FEN; UCI `info` parser; Maia input tokens and move un-mirroring against Maia's own `tensor.test.ts` cases; opening-book key; rating clamp; store truncation and undo.
- **Engine smoke (Node):** Stockfish lite returns `bestmove` for a set of FENs (start, mate in 1, stalemate, endgame).
- **Browser check (built-in browser pane on the production build):** each flow in the Flow Map below, console free of errors, at 1440 px and 390 px widths; Maia downloads, caches and plays; offline reload works.
- **Edge cases:** promotion, castling, en passant, checkmate and stalemate ends, threefold repetition, position set up with Black to move, threat arrow skipped when in check.

## Flow Map

| Screen / state | Question it answers | Primary action |
|---|---|---|
| Play tab, Bot mode, user to move | What should I play? | Move a piece |
| Play tab, Bot mode, bot thinking | Is the bot moving? | none (wait); Undo stays available |
| Play tab, Manual mode | What is best here for either side? | Move a piece |
| Analysis tab | How good is this position and why? | Click a line to preview it |
| Setup tab | Is my position legal? | Done (load position) |
| Settings tab | How does the board look and what does it show? | Toggle |
| Game over | Who won and how did I play? | New game; step back through moves |
| Maia downloading | How long until the human bot is ready? | Cancel |

States covered for every view: loading (engine starting), ready, thinking, error, game over. Navigation: tabs keep their order; the history row and nav buttons stay under the board in every tab.

Responsive: at 900 px and below, the panel moves under the board; at 600 px and below, the evaluation bar turns horizontal above the board and the tabs become a bottom bar (as in Draft C).

## Accessibility Target

WCAG 2.2 AA. Criteria this design touches:
- 2.1.1 Keyboard: a "Type a move" box (SAN or UCI) as the keyboard way to move pieces; arrow keys step through history; all panel controls reachable by Tab.
- 1.4.3 and 1.4.11 Contrast: text 4.5:1, label badges and arrows 3:1 against both board themes.
- 4.1.3 Status messages: move feedback and bot moves announced through an `aria-live="polite"` region ("Bot played Nf6. Book move.").
- 2.5.8 Target size: nav buttons, toggles and history moves at least 24 px.
- 1.4.10 Reflow: usable at 320 px CSS width (400 percent zoom).

## Licences and attribution

Repository GPL-3.0. `NOTICE.md` lists: Stockfish (GPL-3.0), chessground (GPL-3.0), Maia-3 model, worker and tensor code (GPL-3.0, CSSLab), onnxruntime-web (MIT), chess.js (BSD-2-Clause), cburnett pieces (Colin M.L. Burnett, GPL-2.0-or-later via chessground), lichess chess-openings (CC0-1.0), the added piece sets (Chessnut Apache-2.0; Fantasy, Spatial and Celtic MIT; Firi CC BY 4.0; Shapes CC BY-SA 4.0) and the recorded sounds (CC0 1.0, per file). The CHSS piece styles, the personas and their lines are original work under the repository's GPL-3.0; bot pictures are drawn by human illustrators (never AI-generated) and credited in `bots/bots.json` and Settings > About, which also adds sharp (Apache-2.0, build only).

The 45.7 MB Maia-3 model is committed under `public/maia3/` (under GitHub's 100 MB file limit) so a self-hosted copy works fully offline.
