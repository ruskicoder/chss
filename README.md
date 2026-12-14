# CHSS

Free, offline chess practice in the browser. Set up any position, play a human-like bot (Maia-3) or Stockfish, or move both sides yourself, and get an evaluation bar, best-move, threat and human-move arrows, engine lines and a label for every move (Book, Brilliant, Best, Blunder and so on).

Both engines run on your device in WebAssembly. The site is static files only: no backend, no accounts, no calls to outside services. After the first visit it works with no network.

Licence: GPL-3.0 (see `LICENSE`). Third-party licences: see `NOTICE.md`.

## Using it

- **Play tab.** Choose *Play vs bot* or *Manual (both sides)*. In Bot mode pick an opponent, your colour (from the next new game), the bot style and the rating (600 to 2600; typed values are clamped).
  - *Opponents.* Eight original characters, each with a style, a rating and its own commentary in a chat bubble beside the bot's name. Their names, ratings, colours and pictures are set in `bots/bots.json` (see [Changing the bots](#changing-the-bots)). Picking one sets the style and rating; you can still change them by hand.
  - *chess* is the default opponent. It opens with gambits (1.e4 and the Vienna Gambit, the Fantasy Variation against the Caro-Kann; the Stafford and Englund Gambits as Black), then always plays the most forcing move Stockfish rates within a pawn of the best: checks, captures, sacrifices (rooks first) and pawn storms at your king. It never trades down when it can keep attacking and avoids repeating positions. It comments on every move. Blunder once and its face changes: it plays at full strength until the game ends.
  - *Human*: plays like a real player at that rating, mistakes included.
  - *Balanced*: human-like candidate moves, Stockfish picks the strongest.
  - *Speed*: replies at once with the most likely human move.
  - *God*: Stockfish at full strength; the rating is ignored.
  If the human model cannot load, the app says so and offers Stockfish at limited strength or God instead.
- **Moving.** Drag or click pieces, or type a move in SAN (`Nf3`, `exd5`, `O-O`, `e8=Q`) or UCI (`g1f3`) in the *Type a move* box. Right-drag draws your own arrows and circles; a left click clears them.
- **History.** One row under the board. Click a move, use the buttons, or the Left, Right, Home and End keys. In Manual mode, playing from an earlier position replaces the later moves. *Undo* in Bot mode takes back the bot's move and yours.
- **Feedback.** Every move gets a label after Stockfish has checked it (a faded badge means it is still checking). For inaccuracies, mistakes, blunders and misses the message names the better move, and *Show best move* displays it on the board.
- **Name patterns.** A switch under *Help while playing*, kept per mode like the arrows: on by default in Manual mode, off in Bot mode. It names what is going on: the opening, defence, gambit, variation or trap a move reaches, and tactical and endgame patterns when they are clear (fork, pin, skewer, discovered attack or check, double check, removing the defender, back-rank weakness, smothered, back-rank, Anastasia's, Arabian, Boden's, double bishop, dovetail and epaulette mates, the Greek gift, exchange and queen sacrifices, the Lucena and Philidor positions, the opposition, en passant and underpromotion). The names appear in the feedback ("Nf7+ is the best move (fork).", "Best was Nd5, a fork, +1.20.", "Best was c4 (Queen's Gambit), +0.30."), beside each engine line in the Analysis tab, and as a small tag on the best-move arrow. After the game leaves the book, the Analysis tab keeps the last opening name ("Sicilian Defence, Najdorf Variation: out of book"). A tactic is only named when Stockfish's line shows it working; when in doubt nothing is shown. With the switch off nothing is named and nothing extra is downloaded. The names, wording and thresholds come from the files in `patterns/` (see [Changing the pattern names](#changing-the-pattern-names)); `PATTERNS.md` has the rules of each detector and the research behind them.
- **Analysis tab.** Evaluation, depth, opening name and the top engine lines (1 to 5, set in Settings). The numbers 1 to 3 beside the lines match the best-move arrows. Click a move in a line to preview the position after it.
- **Setup tab.** Board editor: place pieces from the palette, drag pieces off to remove them, set side to move, castling and en passant, or paste a FEN. *Done* starts a game from the position; illegal positions are refused with the reason.
- **Settings tab.** Green or blue board, piece style (a visual picker with a king, queen, knight and pawn of each style on your board colours: CHSS modern (the default), CHSS classic, CHSS Flat, CHSS Outline, cburnett, Chessnut, Fantasy, Spatial, Celtic, Firi and Shapes; the style is used on the board, in the promotion picker and in the Setup palette), legal move dots, labels on the board, evaluation bar, always promote to queen, bot commentary, sounds and volume, number of engine lines. Settings are kept in your browser. The speaker button in the header mutes and unmutes sounds.
- **Sounds.** Real recordings of wooden pieces (CC0, from Freesound) for a move, capture, check, castling, promotion, game start, game end and an illegal move. If a file cannot be loaded, a synthesised sound plays instead.
- **Your own bot picture.** Every bot card in the Play tab has *Use your own image*: pick a picture on your device and it becomes that bot's avatar (cropped to a square and resized to 128 px). For chess it is used in every mood, with a red tint and glow when chess turns evil. The picture is stored only in this browser (IndexedDB) and never uploaded; *Reset to default* brings back the bot's own picture (or its placeholder).

The human model (Maia-3, 45.7 MB, plus a 14.8 MB runtime, or about 3.8 MB if the server compresses `.wasm`) is downloaded only when the bot first needs it with a Human, Balanced or Speed style, or when you turn on the human move arrow. The Play tab shows the download progress and has a Cancel button. The model is then kept in the browser's storage, so later visits start it in about 1.5 s. A Stockfish-only visit downloads under 3 MB in total (about 1.4 MB with the gzip compression most servers apply).

## Changing the bots

Everything about the bots that a person may change lives in one folder, `bots/` at the repository root. No code needs to change.

- `bots/bots.json`: the one config file for all bots.
- `bots/avatars/`: one original picture per bot.

After a change, run `npm run build` (or reload the page while `npm run dev` runs). If something in `bots.json` is wrong, the build stops and says which entry and which field, for example:

```
bots/bots.json has a problem. Fix it and build again:
  - entry 3 ("flick"), field "rating": must be a whole number from 600 to 2600 (no quotes), got 3000.
```

### bots.json

A list of bots in square brackets. The order of the list is the order of the cards in the Play tab, and the **first bot is the default opponent**. One entry looks like this:

```json
{
  "id": "flick",
  "name": "Flick",
  "title": "Blitz specialist",
  "bio": "Moves before you finish blinking. Casual, a bit smug, and secretly impressed when you find something good.",
  "style": "speed",
  "rating": 2500,
  "color": "#3fc1e8",
  "avatar": "flick.png",
  "credits": "Jane Example"
}
```

| Field | Required | Allowed values | Safe to change? |
| --- | --- | --- | --- |
| `id` | yes | lower-case letters, digits and hyphens, starting with a letter; different for every bot | **No. Never rename an id.** The code ties behaviour to it (each bot's commentary lines, chess's moods and openings), and players' saved settings and pictures are stored under it. A new id needs a developer to add commentary lines first; the build refuses unknown ids. |
| `name` | yes | text, up to 30 characters | yes |
| `title` | yes | text, up to 60 characters; the short line under the name | yes |
| `bio` | yes | text, up to 400 characters; shown under the cards for the chosen bot | yes |
| `style` | yes | `"human"`, `"balanced"`, `"speed"` or `"god"` | yes |
| `rating` | yes | a whole number from 600 to 2600, without quotes. A `"god"` bot ignores it and shows "max". | yes |
| `color` | yes | the accent colour as `#` and six hex digits, like `"#a9c23f"`. It must be light enough to read on the dark panels (contrast 4.5:1 against `#2e2b28`); the build says so if it is too dark. | yes |
| `avatar` | yes | the file name of the bot's picture in `bots/avatars/` (PNG, JPG or WebP), or `""` for no picture yet | yes |
| `avatarEvil` | no, chess only | a second picture for chess's evil mood, or `""`. Without it, the evil mood uses the calm picture with a red tint and glow. Any other bot with this field is refused. | yes |
| `credits` | no | the name of whoever drew the picture(s); shown in Settings > About as "Bot pictures: Flick by Jane Example." Leave `""` until there is a picture. | yes |

Moving an entry up or down changes the card order; moving another bot to the top makes it the default opponent for new players. Removing an entry removes the bot. Fields not in the table are refused, so a misspelt name (`"colour"`) is caught.

### Pictures

Bot pictures must be **drawn by human illustrators, never AI-generated**, and must not show real people or existing characters.

To add or replace a picture:

1. Put the original file in `bots/avatars/`: PNG, JPG or WebP, any size and any shape (256 px or more on the short side looks best).
2. Write its file name in the bot's `avatar` field (for example `"avatar": "flick.png"`; upper and lower case must match), and the illustrator's name in `credits`.
3. Build, or reload the dev server.

The build crops the centre square and makes 64, 128 and 256 px WebP files (for normal and high-density screens) in `dist/assets/bots/`, and the offline cache includes them. The originals in `bots/avatars/` are never shipped. A bot with no picture shows a plain placeholder: its initial on its accent colour.

*Use your own image* on a card still overrides a bot's picture, on that device only.

## Changing the pattern names

Everything a person may change about *Name patterns* lives in `patterns/` at the repository root, in two plain files. No code needs to change. After a change, run `npm run build` (or save while `npm run dev` runs: the page reloads). If something is wrong, the build stops and says which file, which line and what, for example:

```
patterns/openings-extra.txt has a problem. Fix it and build again:
  - line 41: move 7.Nd5# is marked as mate, but it is not checkmate.
```

### patterns/openings-extra.txt

Extra opening names, traps, aliases and spellings, one per line, three parts separated by `|`. Lines starting with `#` are comments.

```
spell   | Defense | Defence
alias   | Barnes Opening: Fool's Mate | Fool's Mate
opening | My Opening Name | 1.e4 e5 2.Nf3 Nc6 3.a3
trap    | Légal's Mate | 1.e4 e5 2.Nf3 d6 3.Bc4 Bg4 4.Nc3 g6 5.*Nxe5 Bxd1 6.Bxf7+ Ke7 7.Nd5#
```

| Kind | What it does |
| --- | --- |
| `opening` | Names the position after the moves. If the opening book (`public/openings.json`) already names that position, the book's name is kept and the build prints a note. |
| `trap` | Names the positions of a trap line. Put `*` before the move from which the name is shown (the move that sets or springs the trap); without `*`, only the final position is named. A trap name is shown before the book's name. |
| `alias` | Shows a book name under another name. Write the book name exactly as in `public/openings.json`. |
| `spell` | Replaces a word (or a sign, such as `:`) in every name shown. CHSS uses it for the British *Defence* and to show "Sicilian Defence, Najdorf Variation" instead of "Sicilian Defense: Najdorf Variation". Rules apply in file order. |

Moves are SAN (`Nf3`, `exd5`, `O-O`, `e8=Q`), with or without move numbers. `+` must really be check and `#` really mate. Names belong to positions, so other move orders that reach the same position get the name too. Names may be up to 80 characters.

### patterns/motifs.json

One entry per detector, in priority order: when a move has more names than `maxNames` (1 to 4), the earlier entries win.

```json
"fork": { "on": true, "name": "fork", "phrase": "a fork", "minValue": 3, "minGain": 2 }
```

| Field | Allowed values |
| --- | --- |
| `on` | `true` or `false` (no quotes). A detector that is off never runs. *promotion* and *castling* are off by default. |
| `name` | text up to 40 characters; shown in brackets after a move, beside engine lines and on the arrow tag |
| `phrase` | text up to 60 characters; used in sentences, as in "Best was Nd5, a fork, +1.20." |
| `minValue` | the least value a target piece must have, in pawns (pawn 1, knight and bishop 3, rook 5, queen 9); 1 to 9 |
| `minGain` | the material, in pawns, Stockfish's line must win for the motif to be named (for *queenSacrifice*: how far down the mover must be); 1 to 9 |
| `maxPlies` | for mates: how many half-moves down Stockfish's line the mate may come and still be named for the first move; 1 to 15 |

Each detector has exactly the thresholds listed in its entry; the build says which field is missing, unknown or out of range. Every detector must have an entry; keys starting with `_` are notes and are ignored. The detectors themselves are code (`src/patterns/detect.ts`); a new detector needs a developer, then an entry here.

## Development

Requires Node.js 22.

```bash
npm install
```

```bash
npm run dev
```

```bash
npm test
```

```bash
npm run build
```

```bash
npm run smoke
```

```bash
npm run smoke:maia
```

The bot pictures in `bots/avatars/` are resized at build time with `sharp` (a dev dependency). `npm run dev` and `npm run build` first copy the Stockfish files from the `stockfish` npm package into `public/engine/` (they are not committed). `npm run smoke` runs Stockfish in Node on a few positions, and `npm run smoke:maia` runs the Maia-3 model in Node (Node 22.18 or later). The Maia model (`public/maia3/`) and its ONNX runtime (`public/ort/`, copied by `npm run vendor:ort`) are committed; see `MAIA-INTEGRATION.md` for how the engine is wired. `npm run openings` rebuilds `public/openings.json` from lichess-org/chess-openings; it needs network access, and the result is committed so normal builds do not. The pattern library in `patterns/` is checked and compiled by `scripts/vite-patterns-plugin.mts` into a separate chunk (about 18 KB, 6 KB gzipped) that the app loads only when *Name patterns* is on.

The build is written to `dist/` for the path `/chss/` (set by `base` in `vite.config.mts`). To serve it at another path, change `base` and rebuild.

## Publishing on GitHub Pages

`.github/workflows/pages.yml` tests, builds and deploys the site on every push to `main`. In the repository settings, under Pages, set the source to *GitHub Actions*.

## Self-hosting

Copy the contents of `dist/` to a folder named `chss` under your web root, so the site is at `https://your.host/chss/`. Any static web server works. Two things matter:

1. **`.wasm` files must be served as `application/wasm`, and `.mjs` files as JavaScript (`text/javascript`).** Browsers refuse to compile WebAssembly served with another type, and the engines will not start. The human model's runtime loads `ort/ort-wasm-simd-threaded.mjs` as a module, which fails with any non-JavaScript type.
2. **Serve it over HTTP(S).** Opening `index.html` straight from disk (`file://`) does not work: browsers block module scripts, Web Workers and the service worker on `file://` pages. Use a local server even for testing, for example `npm run preview` or one of the examples below.

No special headers (such as cross-origin isolation) are needed: both engines run single-threaded.

### nginx

Recent nginx versions include `application/wasm` and `mjs` in `mime.types`. If yours does not, add them:

```nginx
types {
    application/wasm wasm;
    text/javascript  js mjs;
}

server {
    listen 80;
    root /var/www;

    location /chss/ {
        try_files $uri $uri/ /chss/index.html;
    }

    # Let browsers revalidate the service worker on every visit.
    location = /chss/sw.js {
        add_header Cache-Control "no-cache";
    }
}
```

### Caddy

Caddy serves `.wasm` as `application/wasm` and `.mjs` as JavaScript by default.

```caddy
your.host {
    root * /var/www
    file_server
    header /chss/sw.js Cache-Control "no-cache"
}
```

### busybox httpd

Good for a small device. busybox httpd does not know `.wasm` or `.mjs`, so add the types in its config file:

```bash
printf '.wasm:application/wasm\n.mjs:text/javascript\n' >> /etc/httpd.conf
```

```bash
busybox httpd -f -p 8080 -h /var/www -c /etc/httpd.conf
```

The site is then at `http://your.host:8080/chss/`.

### Checking the MIME type

```bash
curl -sI https://your.host/chss/engine/stockfish-19-lite-single.wasm | grep -i content-type
```

It should print `Content-Type: application/wasm`. Check `ort/ort-wasm-simd-threaded.mjs` the same way; it should print a JavaScript type.

The site needs no backend, but it serves about 63 MB of files in total, most of it the human model. Servers that compress responses save about 11 MB on the runtime; the model itself barely compresses.

## Offline use

A service worker caches the app, Stockfish, the opening book and the pattern names on the first visit. The human model's runtime is cached after its first download, never before, and the model itself is kept in the browser's IndexedDB storage (not a second time in the cache). If the browser refuses to store the model (for example in private mode), it works for that visit and the app says so. After that the site works with no network on the same device and browser. A new deploy replaces the cached app files on the next visit.
