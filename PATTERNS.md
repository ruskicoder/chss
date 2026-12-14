# Pattern names: research and design

The *Name patterns* option names what is happening on the board: the opening, defence, gambit, variation or trap of a move, and the tactical or endgame pattern of a move when it is a clear case. This file records the research behind it (which data and code exist, and their licences) and the design that came out of it.

## 1. Research

CHSS is GPL-3.0. Data could be used only if it is CC0, public domain, MIT, BSD, Apache-2.0 or GPL-3.0 (GPL-2.0-or-later counts, since it may be used under GPL-3.0). No text or code was copied from AGPL, CC BY-SA, non-commercial or unlicensed sources. The names of openings, traps and tactical patterns are facts: they may be used whatever their source. Every definition and detector in CHSS was written for CHSS.

Licences were read from each project's own licence file or package metadata on 2026-12-14.

### 1.1 Opening names

| Source | What it has | Licence | Compatible | Used |
|---|---|---|---|---|
| lichess-org/chess-openings (`a.tsv` to `e.tsv`) | 3,690 named lines with ECO codes and moves, curated; already the source of `public/openings.json` | CC0-1.0 ("as a collection of facts, this data set is in the public domain", README) | yes | **Yes, as before.** It already holds most gambits and attacks (1,284 names with "Gambit", 548 with "Attack") and 13 traps (Noah's Ark, Siberian, Lasker, Tarrasch, Mortimer, Magnus Smith, Marshall, Würzburger, Monticelli, Brigg's, Beginner's, Meadow Hay) and two named mates (Fool's Mate, Sea-Cadet Mate). |
| Transpositions | — | — | — | Handled by the design, not by a data source: the book is keyed by position (FEN without the move counters), so every move order that reaches a named position gets its name. The extra names below are keyed by position the same way. |
| Scid's `scid.eco` (Shane Hudson, Scid project on SourceForge) | ECO codes with Scid's extended sub-codes (B03a) and names | GPL-2.0-or-later (`COPYING`) | yes | No. Its names overlap the lichess list, which is better curated and already shipped; the extended sub-codes are not needed. |
| hayatbiralem/eco.json (`@chess-openings/eco.json`) | lichess names merged with Scid, Wikipedia, chesstempo, chessGraph and other lists, plus "interpolated" names and a transition graph | MIT for the repository, but its README says the data is merged from sources with their own terms (Wikipedia text is CC BY-SA, chesstempo has no licence) | not as a whole | No. The provenance of a single entry cannot be traced to a compatible licence. |
| chess-openings-graph (npm) | Embeds the same lichess tables | MIT | yes | No: nothing beyond the lichess data. |
| chess-openings (npm, port of Chess::Opening) | Polyglot books and ECO data | WTFPL | yes (permissive) | No: same names, and Polyglot books are move statistics, not names. |
| Lists of chess traps (Wikipedia and similar) | Trap names and lines | text is CC BY-SA | names and moves are facts | Only as a reminder of which traps exist. Each trap line in `patterns/openings-extra.txt` was written out by hand and is checked move by move by the build (legal moves, `+` really is check, `#` really is mate). No text was copied. |

### 1.2 Tactic and pattern detection

| Source | What it has | Licence | Compatible | Used |
|---|---|---|---|---|
| Lichess puzzle themes (lichess-org/lila, `modules/puzzle/src/main/PuzzleTheme.scala`, and the descriptions in its translation files) | The theme taxonomy: fork, pin, skewer, discoveredAttack, discoveredCheck, doubleCheck, capturingDefender, deflection, attraction, clearance, interference, xRayAttack, intermezzo, trappedPiece, hangingPiece, sacrifice, backRankMate, smotheredMate, anastasiaMate, arabianMate, bodenMate, doubleBishopMate, dovetailMate, epauletteMate, hookMate, vukovicMate, killBoxMate, operaMate, pillsburysMate, morphysMate, balestraMate, blindSwineMate, triangleMate, cornerMate, swallowstailMate, enPassant, castling, promotion, underPromotion, advancedPawn, zugzwang, and phase and endgame-type tags | AGPL-3.0 | **no** | Theme **names only** (facts). The list was read from the identifier names; no description text and no code was taken. |
| ornicar/lichess-puzzler (`tagger/cook.py`, the program that tags lichess puzzles) | Python detectors for the themes above, run on a puzzle's solution line from Stockfish | AGPL-3.0 | **no** | Not used. The implementation was not read; only the set of theme identifiers it emits was listed (the same names as above). Its general approach is common knowledge: a theme is judged on the engine's solution line, not on the position alone. CHSS does the same with its own code: every material-winning motif must be confirmed by the engine line (see 2.4). |
| Lichess puzzle database (`lichess_db_puzzle.csv` on database.lichess.org) | 4 million+ puzzles with FEN, solution and themes | CC0 (stated on database.lichess.org) | yes | Not used: the host is not reachable from the build environment, and the tests use positions written for CHSS, each checked by chess.js. It is the obvious source if more test positions are wanted later. |
| chess-tactics (npm 0.0.14, antonryoung02/chess-tactics) | Detects fork, pin, skewer, sacrifice, trapped and hanging pieces from a position and an engine line, on top of chess.js | GPL-3.0-or-later | yes | No. Early version ("npm release in progress"), about 100 KB unpacked, no mate patterns or endgames, and its names and thresholds are in code. CHSS needs the names, wording and thresholds in data files the leader edits, and a smaller download. |
| python-chess (niklasf) | Attack and pin primitives (`attackers`, `is_pinned`), no theme detection | GPL-3.0 | yes | No: Python. The same primitives are written in `src/patterns/board.ts`. |
| chessops (lichess-org) | Fast attack tables in TypeScript | GPL-3.0-or-later | yes | No: chess.js is already shipped; adding a second rules library would add download size for little gain. |
| chess.js 1.4.0 | Legal moves, check and mate | BSD-2-Clause (already a dependency) | yes | Yes, as before: move legality, check and checkmate in the detectors and in the build checks. |
| Endgame theory (Lucena, Philidor, opposition) | Textbook definitions | facts | yes | Written from the standard definitions; each detector checks the material and the placement it needs and nothing else. |

### 1.3 Conclusions

1. Opening names stay with lichess-org/chess-openings (CC0). Nothing else that is compatible adds reliable names. What it lacks (Scholar's Mate, Légal's Mate, the Blackburne Shilling trap, the Kieninger, Elephant, Englund and Stafford traps, other move orders of Fool's Mate) is added by hand in `patterns/openings-extra.txt`, which the build checks.
2. No compatible tactic detector is mature enough or data-driven, and the best-known one (lichess-puzzler) is AGPL. CHSS writes its own detectors from the standard definitions, confirms material-winning motifs with the engine's line, and takes every name, phrase and threshold from `patterns/motifs.json`.

## 2. Design

### 2.1 Files the leader edits

Both files are in `patterns/` at the repository root. No TypeScript needs to change.

**`patterns/openings-extra.txt`**: one entry per line, three parts separated by `|`. Lines starting with `#` are comments.

```
# kind    | name                   | moves (or the replacement for alias and spell)
spell     | Defense                | Defence
spell     | :                      | ,
alias     | Barnes Opening: Fool's Mate | Fool's Mate
opening   | My Opening Name        | 1.e4 e5 2.Nf3 Nc6 3.a3
trap      | Légal's Mate           | 1.e4 e5 2.Nf3 d6 3.Bc4 Bg4 4.Nc3 g6 5.*Nxe5 Bxd1 6.Bxf7+ Ke7 7.Nd5#
```

- `opening`: names the position after the moves, if the book does not name it already (the book's precise name always wins; the build then prints a note).
- `trap`: names positions in a trap line. Without `*` only the final position is named; with `*` before a move, every position from that move to the end is named. A trap name is shown before the book name.
- `alias`: shows a book name under another name (the book name must exist; the build says so if not).
- `spell`: replaces a word in every shown name, for example the lichess spelling *Defense* with *Defence* (whole words only), or a sign such as `:` (CHSS shows "Sicilian Defence, Najdorf Variation").

Moves are SAN with or without move numbers. The build replays every line with chess.js, so transpositions need no extra entry: the name belongs to the position, not the move order.

**`patterns/motifs.json`**: one entry per detector, in priority order (when a move has more names than `maxNames`, the earlier entries win).

```json
{
  "maxNames": 2,
  "motifs": {
    "smotheredMate": { "on": true, "name": "smothered mate", "phrase": "a smothered mate" },
    "fork": { "on": true, "name": "fork", "phrase": "a fork", "minValue": 3, "minGain": 2 }
  }
}
```

- `on`: `true` or `false`; a detector that is off never runs.
- `name`: shown in brackets after a move, in the Analysis tab and on the hint arrow tag.
- `phrase`: used in sentences, for example "Best was Nd5, a fork, +1.20."
- Thresholds (only where the detector has them, with their allowed range): `minValue` (the least piece value, in pawns, a target must have), `minGain` (the material, in pawns, the engine line must win), `maxPlies` (how far down the engine line a mate pattern is looked for).
- Keys starting with `_` are notes and are ignored.

### 2.2 Validation

`scripts/patterns-config.mts` checks both files on every `npm run dev` and `npm run build` (and in the tests). A problem stops the build with plain messages that name the file, the line and the problem, for example:

```
patterns/openings-extra.txt has a problem. Fix it and build again:
  - line 14: move 7.Nd5# is marked as mate, but it is not checkmate.
patterns/motifs.json has 2 problems. Fix them and build again:
  - line 9 ("fork"): "minGain" must be a number from 1 to 9, got 0.
  - line 31: unknown detector "forkk". Known detectors: smotheredMate, backRankMate, ...
```

### 2.3 Runtime

- `src/patterns/` holds the detectors (`board.ts`, `detect.ts`), the opening naming (`names.ts`) and the lazy entry (`library.ts`). The data files are compiled into a virtual module (`virtual:chss-patterns`) that only `library.ts` imports, so data and detectors are one separate chunk, loaded with a dynamic `import()` the first time a name is needed and never while the option is off. The service worker precaches it like every other app file, so it works offline.
- The opening book (`openings.json`, already loaded for the Book label) is reused; it is not loaded twice.
- `src/patterns/namer.ts` (in the main bundle, small) caches results per position, move and the first plies of the engine line, and computes missing names in idle time (`requestIdleCallback`, falling back to a timer) in small batches. Moves, the board, the engine and the labels never wait for it; names appear a moment later.
- Precedence: trap name, then the book's precise name, then an extra opening name; then motifs in `motifs.json` order, up to `maxNames`.
- Out of book: when the position is no longer in the book, the last name reached stays visible as "<name>: out of book" in the Analysis tab, and the feedback for the first move that leaves the book says so once.

### 2.4 Detectors and the "no false names" rule

A detector names a move only when every condition below holds; otherwise nothing is shown.

- **Material-winning motifs** (fork, pin, skewer, discovered attack, removing the defender) need the engine's line after the move, and the line must show the mover winning at least `minGain` pawns of material by the move that cashes in. A move that only looks like a fork is not called one.
- **Sacrifices** (Greek gift, exchange sacrifice, queen sacrifice) are named only for engine suggestions and for played moves the Coach did not mark as an inaccuracy, mistake, blunder or miss: a hung piece is not a sacrifice.
- **Mate patterns** are named on the final position only when chess.js confirms checkmate; for a move whose engine line ends in mate within `maxPlies`, the pattern of that mate is named.
- **Checks** (double check, discovered check) and **mechanisms** (en passant, underpromotion, castling, promotion) are exact.
- **Endgames** check the exact material (Lucena and Philidor: king, rook and pawn against king and rook; opposition: kings and pawns only) and the placement.

| Detector id | Name | Rule (CHSS's own) |
|---|---|---|
| `smotheredMate` | smothered mate | Mate by a knight; every square next to the king holds one of its own pieces. |
| `backRankMate` | back-rank mate | Mate by a rook or queen along the king's back rank; the king is on that rank; every square in front of it is blocked by its own pieces or covered, at least one by its own piece. |
| `anastasiaMate` | Anastasia's mate | King on the a- or h-file, mated by a rook or queen along that file; each square next to the king on the neighbouring file holds its own piece or is covered by a knight, at least one of each. |
| `arabianMate` | Arabian mate | King in a corner, mated by a rook next to it that a knight defends; the knight also covers the other square next to the king on the edge. |
| `bodenMate` | Boden's mate | Mate by a bishop with a second bishop; each free square next to the king is covered by a bishop; the two bishops work on crossing diagonals. |
| `doubleBishopMate` | double bishop mate | As Boden's mate, but on parallel diagonals. |
| `dovetailMate` | dovetail mate | Mate by a defended queen diagonally next to the king; the two squares behind the king away from the queen hold its own pieces. |
| `epauletteMate` | epaulette mate | King on its back rank, its own pieces on both sides of it on that rank, mated by a queen on its file. |
| `doubleCheck` | double check | After the move two pieces give check. |
| `discoveredCheck` | discovered check | After the move a piece other than the one that moved gives check. |
| `greekGift` | Greek gift sacrifice | A bishop takes the pawn on h7 (h2) with check, the king is on g8 (g1), and no other piece of the mover defends the bishop. |
| `queenSacrifice` | queen sacrifice | The queen is captured in the engine line and the mover is at least `minGain` down after four plies, or the line mates. |
| `exchangeSacrifice` | exchange sacrifice | Over the move and the next two plies the mover gives a rook for a knight or bishop. |
| `fork` | fork | The moved piece attacks two or more targets (the king, a piece worth more, or an undefended piece worth `minValue` or more), and on its next move takes one of them, winning `minGain`. |
| `skewer` | skewer | The moved line piece attacks a valuable piece (or the king) with a less valuable piece worth `minValue` or more behind it; the front piece moves and the one behind is taken, winning `minGain`. |
| `pin` | pin | The moved line piece pins a piece worth `minValue` or more to the king or to a more valuable piece, or attacks a piece pinned to its king; the pinned piece is taken within the mover's next two moves, winning `minGain`. |
| `discoveredAttack` | discovered attack | Moving the piece opens a line from another piece to a target (worth more than it, or undefended and worth `minValue`); the target or the moved piece's target is taken next, winning `minGain`. |
| `removingDefender` | removing the defender | The move captures the only defender of a piece worth `minValue` or more; that piece is taken on the mover's next move, winning `minGain`. |
| `backRankThreat` | back-rank weakness | After the move (not a check), the mover threatens a back-rank mate it did not threaten before. |
| `lucena` | Lucena position | King, rook and pawn against king and rook; the pawn (not on a rook's file) on its seventh rank, its king on the queening square, the other king cut off by the rook. |
| `philidor` | Philidor position | King, rook and pawn against king and rook; the defending king in front of the pawn on its own first two ranks, its rook on its third rank, the pawn and the attacking king not past their fifth rank. |
| `opposition` | opposition | Kings and pawns only; a king move leaves the kings on one file, rank or diagonal with one square between them (or 3 or 5 squares on a file or rank: distant opposition), with the other side to move. |
| `enPassant` | en passant | The move captures en passant. |
| `underPromotion` | underpromotion | A pawn promotes to a knight, bishop or rook. |
| `promotion` | promotion | A pawn promotes to a queen (off by default: the move says so). |
| `castling` | castling | The move castles (off by default). |

Left out because a clear, checkable rule could not be written (or verified) for this version: deflection, attraction, clearance, interference, x-ray, intermezzo, zugzwang, trapped piece, and the rarer mates (hook, Vuković, kill box, Opera, Pillsbury, Morphy, Balestra, blind swine, triangle, corner, swallow's tail). Each can be added later as a detector plus a `motifs.json` entry.

### 2.5 Where names are shown

- **Feedback** (Play tab): after the label, in brackets, for the move played ("e6 is a book move." keeps its book detail; "Nf7+ is the best move (fork)."), and after the better move for inaccuracies, mistakes, blunders and misses ("Best was Nd5, a fork, +1.20." and "Best was d4 (Queen's Gambit), +0.30.").
- **Analysis tab**: the opening line shows the name, or "<name>: out of book"; each engine line shows the names of its first move after the score.
- **Board**: a small tag at the end of the rank-1 hint arrow, when the hint arrows are on.
- Option off: no names, no detection, no extra download.

### 2.6 Measurements

Measured on the build of this change (Vite 8, `npm run build`) against main at 96b0e1b:

| What | Before | After | Added |
|---|---|---|---|
| Main script (`assets/index-*.js`) | 225,995 B (79.0 kB gzip) | 230,134 B (80.6 kB gzip) | +4,139 B (+1.6 kB gzip): the namer, the arrow tag, the feedback wording and the switch |
| Pattern chunk (`assets/library-*.js`, data and detectors) | — | 18.0 kB (5.8 kB gzip) | loaded only when the option is on |
| CSS and `index.html` | | | +395 B |
| Everything the service worker precaches on the first visit | 3,452,694 B | 3,475,250 B | +22,556 B (about 7.5 kB over the wire with gzip) |

Detection time (`test/patterns-timing.test.ts`, Node, 500 moves from pseudo-random games with 8-ply lines): 1.6 ms per move on average, 3.1 ms at the 95th percentile, 5.5 ms at most. In the dev server (Chromium, 108 moves and positions named while playing a French Defence): 2.9 ms on average, 7.7 ms at most, all in idle time; the chunk loaded in about 30 ms. The time from a typed move to the next frame was the same with the option on and off (median 17 to 19 ms), with no long tasks either way.
