# CHSS

Free, offline chess practice in the browser. Set up any position, play a human-like bot (Maia-3) or Stockfish, or move both sides yourself, and get an evaluation bar, best-move, threat and human-move arrows, engine lines and a label for every move (Book, Brilliant, Best, Blunder and so on).

Both engines run on your device in WebAssembly. The site is static files only: no backend, no accounts, no calls to outside services. After the first visit it works with no network.

Licence: GPL-3.0 (see `LICENSE`). Third-party licences: see `NOTICE.md`.

## Using it

- **Play tab.** Choose *Play vs bot* or *Manual (both sides)*. In Bot mode pick an opponent, your colour (from the next new game), the bot style and the rating (600 to 2600; typed values are clamped).
  - *Opponents.* Bot characters, each with a style, a rating and its own commentary in a chat bubble beside the bot's name. Their names, ratings, colours and pictures are set in `bots/bots.json` (see [Changing the bots](#changing-the-bots)). Picking one sets the style and rating; you can still change them by hand.
  - *chess* is the default opponent. It opens with gambits (1.e4 and the Vienna Gambit, the Fantasy Variation against the Caro-Kann; the Stafford and Englund Gambits as Black), then always plays the most forcing move Stockfish rates within a pawn of the best: checks, captures, sacrifices (rooks first) and pawn storms at your king. It never trades down when it can keep attacking and avoids repeating positions. It comments on every move. Blunder once and its face changes: it plays at full strength until the game ends.
  - *Human*: plays like a real player at that rating, mistakes included.
  - *Balanced*: human-like candidate moves, Stockfish picks the strongest.
  - *Speed*: replies at once with the most likely human move.
  - *God*: Stockfish at full strength; the rating is ignored.
  If the human model cannot load, the app says so and offers Stockfish at limited strength or God instead.
- **Moving.** Drag or click pieces, or type a move in SAN (`Nf3`, `exd5`, `O-O`, `e8=Q`) or UCI (`g1f3`) in the *Type a move* box. Right-drag draws your own arrows and circles; a left click clears them.
- **History.** One row under the board. Click a move, use the buttons, or the Left, Right, Home and End keys. In Manual mode, playing from an earlier position replaces the later moves. *Undo* in Bot mode takes back the bot's move and yours.
- **Feedback.** Every move gets a label after Stockfish has checked it (a faded badge means it is still checking). For inaccuracies, mistakes, blunders and misses the message names the better move, and *Show best move* displays it on the board. A label search goes to depth 14 (16 for a move that gives up material) but stops after 1 second (1.5 seconds), and the label is then fixed at the depth reached. The bot never waits for a label: a running label or threat search is stopped for the bot's search and run again after the bot's move. Every bot search stops within 1.5 seconds; if the engine does not answer, it is restarted and the bot tries once more before a message offers *Try again*.
- **Analysis tab.** Evaluation, depth, opening name and the top engine lines (1 to 5, set in Settings). The numbers 1 to 3 beside the lines match the best-move arrows. Click a move in a line to preview the position after it.
- **Setup tab.** Board editor: place pieces from the palette, drag pieces off to remove them, set side to move, castling and en passant, or paste a FEN. *Done* starts a game from the position; illegal positions are refused with the reason.
- **Settings tab.** Green or blue board, piece style (a visual picker with a king, queen, knight and pawn of each style on your board colours: CHSS modern (the default), CHSS classic, CHSS Flat, CHSS Outline, cburnett, Chessnut, Fantasy, Spatial, Celtic, Firi and Shapes; the style is used on the board, in the promotion picker and in the Setup palette), legal move dots, labels on the board, evaluation bar, always promote to queen, premoves, bot commentary, sounds and volume, number of engine lines. Settings are kept in your browser. The speaker button in the header mutes and unmutes sounds.
- **Premoves.** While the bot thinks you can already move a piece (drag it, or tap it and then its square): the premove is shown in blue and played the moment the bot's move lands, if it is legal then; otherwise it is dropped. A right-click or a tap on the board cancels it, and a pawn premoved to the last rank becomes a queen. On by default; *Premoves* in the Settings tab turns them off.
- **Layout.** The app always fits the window and the page never scrolls; only the panel (or its sheet) scrolls. On a wide screen the panel sits beside the board. On phones, tablets held upright and narrow windows, the board fills the screen with the latest move feedback (with *Show best move*), *New game*, *Undo* and *Flip* under it, and the tab bar at the bottom opens the panel as a sheet: tap a tab to open it on that tab; tap the open tab, ✕, the dimmed area or press Escape to close it. Analysis and Setup open below the board so it stays in view. Phones held sideways show the board on the left at full height and everything else, the sheet included, on the right. Dragging a piece or drawing an arrow never scrolls or zooms the page. At very high zoom on a small window, where even a small board does not fit, the app area scrolls instead.
- **Sounds.** Real recordings of wooden pieces (CC0, from Freesound) for a move, capture, check, castling, promotion, game start, game end and an illegal move. If a file cannot be loaded, a synthesised sound plays instead.
- **Your own bot picture.** Every bot card in the Play tab has *Use your own image*: pick a picture on your device and it becomes that bot's avatar (cropped to a square and resized to 128 px). For chess it is used in every mood, with a red tint and glow when chess turns evil. The picture is stored only in this browser (IndexedDB) and never uploaded; *Reset to default* brings back the bot's own picture (or its placeholder).

The human model (Maia-3, 45.7 MB, plus a 14.8 MB runtime, or about 3.8 MB if the server compresses `.wasm`) is downloaded only when you choose a Human, Balanced or Speed style (the download then runs while you make your first move), when the bot first needs it, or when you turn on the human move arrow. The Play tab shows the download progress and has a Cancel button. The model is then kept in the browser's storage, so later visits start it in about 1.5 s. A Stockfish-only visit downloads under 3 MB in total (about 1.4 MB with the gzip compression most servers apply).

## Changing the bots

Everything about the bots that a person may change lives in one folder, `bots/` at the repository root: plain files, edited by hand. No code needs to change, not even to add a bot.

- `bots/bots.json`: the one config file for all bots: who they are and how they behave. The first entry is the default opponent.
- `bots/lines/<id>.txt`: what each bot says, one file per bot.
- `bots/repertoire/`: opening repertoires (optional).
- `bots/avatars/`: one original picture per bot (optional).

After a change, run `npm run build`, or just save while `npm run dev` runs: the page reloads by itself on any change under `bots/`. If something is wrong, the build stops (in dev, the page shows the error) and names the file, the entry and field or the line number, and the problem, for example:

```
bots/bots.json has a problem. Fix it and build again:
  - entry 3 ("flick"), field "rating": must be a whole number from 600 to 2600 (no quotes), got 3000.
```

```
bots/lines/flick.txt has a problem. Fix it and build again:
  - line 42: unknown section [user.blundr]. Did you mean [user.blunder]? The sections are listed at the top of the file.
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
| `id` | yes | lower-case letters, digits and hyphens, starting with a letter; different for every bot. The bot's lines file must be `bots/lines/<id>.txt`. | **Avoid renaming.** Players' saved choice of bot and their own pictures are stored under the id, so a renamed bot loses them. If you must, rename its lines file too. A new id is fine (see "Adding a new bot"). |
| `name` | yes | text, up to 30 characters | yes |
| `title` | yes | text, up to 60 characters; the short line under the name | yes |
| `bio` | yes | text, up to 400 characters; shown under the cards for the chosen bot | yes |
| `style` | yes | `"human"`, `"balanced"`, `"speed"` or `"god"` | yes |
| `rating` | yes | a whole number from 600 to 2600, without quotes. A `"god"` bot ignores it and shows "max". | yes |
| `color` | yes | the accent colour as `#` and six hex digits, like `"#a9c23f"`. It must be light enough to read on the dark panels (contrast 4.5:1 against `#2e2b28`); the build says so if it is too dark. | yes |
| `avatar` | yes | the file name of the bot's picture in `bots/avatars/` (PNG, JPG or WebP), or `""` for no picture yet | yes |
| `avatarEvil` | no, bots with `moods` only | a second picture for the evil mood, or `""`. Without it, the evil mood uses the calm picture with a red tint and glow. A bot without moods that has this field is refused. | yes |
| `credits` | no | the name of whoever drew the picture(s); shown in Settings > About as "Bot pictures: Flick by Jane Example." Leave `""` until there is a picture. | yes |

Moving an entry up or down changes the card order; moving another bot to the top makes it the default opponent for new players. Removing an entry removes the bot. Fields not in the tables are refused, so a misspelt name (`"colour"`) is caught.

### Behaviour fields

These say how a bot behaves. All are optional: leave a field out and the bot gets the default, which is how the plain bots (Coach Rally, Flick and the others) behave. Any bot may use any of them. chess uses them all:

```json
{
  "id": "chess",
  "name": "chess",
  "...": "the fields above",
  "talk": "every move",
  "moods": { "evilAt": 15, "uneasyBelow": 40, "uneasyFromMove": 25 },
  "fullStrengthAfterBlunder": true,
  "forcing": {
    "margin": 1.0,
    "marginAfterBlunder": 0.3,
    "winningFrom": 2.0,
    "notLosingFrom": -0.5,
    "depth": 12,
    "lines": 5,
    "think": [0.6, 1.8],
    "weights": {
      "check": 3, "capture": 2, "sacrifice": 3, "rookSacrifice": 4, "kingZone": 1,
      "pawnStorm": 1, "quietRetreat": -2, "simplifyingTrade": -2, "closerToKing": 1
    }
  },
  "repertoire": "chess.txt",
  "info": "Gambits and forcing moves: always the most violent move within a pawn of the best. One blunder and it plays at full strength until the game ends.",
  "tag": "Gambits",
  "extraLines": { "mateAt": 10, "winningAt": 30 }
}
```

| Field | Allowed values | Default | What it does |
| --- | --- | --- | --- |
| `talk` | `"every move"`, or `"1 in N"` with N from 2 to 10 | `"1 in 3"` | How often the bot comments. It always comments on a new game, the end of the game, brilliant moves, blunders, misses and big swings; everything else gets a line 1 time in N (and never more than 5 quiet events in a row). `"every move"`: a line on every event, still one per move. |
| `moods` | `false`, `true` (the default numbers), or `{ "evilAt": 15, "uneasyBelow": 40, "uneasyFromMove": 25 }` (any of the three; the others keep their default) | `false` | Gives the bot three moods: calm, uneasy and evil. It is **evil** from the player's first blunder to the end of the game, for the move it blunders itself, and while its own chance to win is at or below `evilAt` (0 to 100). It is **uneasy** while its chance is below `uneasyBelow` (0 to 100), from move `uneasyFromMove` on (a whole number from 1), and after a brilliant or great move by the player. Otherwise calm. Its lines file then needs `[evil ...]` sections and may have `[uneasy ...]` ones, and it may have an `avatarEvil` picture. |
| `fullStrengthAfterBlunder` | `true` or `false` | `false` | One blunder and the player is gone: from the player's first blunder until the game ends, the bot plays at full strength (no repertoire, no pause, Stockfish at its best). The player row then says "full strength". |
| `forcing` | `false`, `true` (the default numbers), or `{ }` with any of the numbers below | `false` | The bot plays forcing chess: among Stockfish's best moves, the one with the highest score from `weights`. |
| `forcing.margin` | a number of pawns, 0 to 10 | `1.0` | Only moves at most this much worse than the best move are considered. |
| `forcing.marginAfterBlunder` | pawns, 0 to 10 | `0.3` | The same, at full strength. |
| `forcing.winningFrom` | pawns, -100 to 100 | `2.0` | From this advantage the bot counts itself winning: `simplifyingTrade` and `closerToKing` count. |
| `forcing.notLosingFrom` | pawns, -100 to 100 | `-0.5` | From this score up the bot avoids repeating a position and stalemate. |
| `forcing.depth` | a whole number, 1 to 30 | `12` | How deep Stockfish looks (more is stronger and slower). |
| `forcing.lines` | a whole number, 1 to 10 | `5` | How many of Stockfish's best moves are considered. |
| `forcing.think` | `[shortest, longest]` in seconds, 0 to 10 | `[0.6, 1.8]` | The pause before each move, picked at random in between (none at full strength). |
| `forcing.weights` | whole numbers, -100 to 100, for any of: `check` (a check or a mate threat), `capture`, `sacrifice`, `rookSacrifice`, `kingZone` (hits a square next to the enemy king), `pawnStorm` (a pawn push on the enemy king's side), `quietRetreat` (a quiet backward move), `simplifyingTrade` (a like-for-like trade while winning), `closerToKing` (a piece joins the attack while winning) | `3, 2, 3, 4, 1, 1, -2, -2, 1` in that order | Points for each kind of move. 0 turns a kind off; a negative number avoids it. Ties go to Stockfish's order. |
| `repertoire` | a file name in `bots/repertoire/`, or `""` | `""` | An opening repertoire (format below). The bot plays it in its own style, until the game leaves it, then plays as usual. |
| `info` | text, up to 300 characters, or `""` | `""` | Shown in the Play tab instead of the style's description, while the bot plays in its own style. |
| `tag` | text, up to 24 characters, or `""` | `""` | Shown in the player row after the rating ("1800 · Gambits") instead of the style name, while the bot plays in its own style. |
| `extraLines` | `{ "mateAt": 10, "winningAt": 30 }` (either one; the other keeps its default) | both | The player's chance to win (0 to 100) at or below which the bot uses `[extra.mate]` and `[extra.winning]` lines. Only matters if the lines file has those sections. |

"In its own style" means the style in `bots.json`: if the player picks another style for the bot by hand, the repertoire, forcing moves, info and tag step aside until they pick the bot again (full strength after a blunder still applies).

### Lines files

Each bot has one file, `bots/lines/<id>.txt`, with everything it says. The top of every file explains the format; in short:

```
# Lines starting with # are comments. Blank lines are ignored.
[gameStart]
Welcome back. Sit. The lesson begins now.
A new game. I will teach you. Pay attention.

[user.blunder]
{san}. Something is left undefended.

[evil user.blunder]
{san}. Hehe. Thank you.

[extra.draw]
A draw. I do not accept draws.
```

- **One line is one phrase.** Write it as it should appear: no quotes, no escaping, any punctuation. For each event the bot picks one phrase at random from the fitting section, and never repeats one of its last 10.
- **A name in square brackets starts a section**, and the phrases under it are for that event. Each section may appear once per file, and must have at least one phrase.
- **Placeholders** are filled in for each event: `{san}` the move (like Nf3), `{opening}` the opening name, `{move}` the move number, `{reason}` how the game ended (like checkmate), `{win}` the player's chance to win in percent. A phrase whose placeholder has no value for an event is skipped for that event (for example `{opening}` once the game has left the known openings). No other `{` or `}` is allowed.
- **Sections** (`*` = required in every file):

  | Section | When |
  | --- | --- |
  | `[gameStart]`* | a new game |
  | `[user.any]`* | any move of the player |
  | `[user.book]`, `[user.brilliant]`, `[user.great]`, `[user.best]`, `[user.excellent]`, `[user.good]`, `[user.inaccuracy]`, `[user.mistake]`, `[user.blunder]`, `[user.miss]` | the player's move, by the coach's label |
  | `[bot.normal]`* | the bot's own move |
  | `[bot.strong]`, `[bot.bad]` | the bot's own brilliant or great move; its inaccuracy, mistake, blunder or miss |
  | `[capture]`, `[check]`, `[castle]`, `[promotion]` | a move of that kind, by either side |
  | `[swing.up]`, `[swing.down]` | the player's chance to win rose or fell by 20 points or more |
  | `[end.user-won]`*, `[end.bot-won]`*, `[end.draw]`* | the game is over |
  | `[undo]` | the player took back a move |
  | `[idle]` | the player has been thinking for 30 seconds |

  The bot tries the most fitting section first, then more general ones: for a player's blunder `[user.blunder]`, then `[user.mistake]`, then `[user.any]`. Leave a section out and the bot uses a more general one, or stays quiet for that event if there is none.
- **Mood sections** (only for a bot with `moods`): the mood, a space, and a section name, like `[uneasy user.any]` or `[evil user.blunder]`. In the uneasy mood the bot tries `[uneasy ...]` first, then the normal section. In the evil mood it uses only `[evil ...]` sections, so the six required sections are required in evil form too: `[evil gameStart]`, `[evil user.any]`, `[evil bot.normal]`, `[evil end.user-won]`, `[evil end.bot-won]`, `[evil end.draw]`.
- **Extra sections** (any bot, every mood, tried before all the others):

  | Section | When |
  | --- | --- |
  | `[extra.first-blunder]` | the player's first blunder of the game |
  | `[extra.blunder-again]` | the player's later blunders |
  | `[extra.passive]` | a quiet move by the player (no capture, check, castling or promotion) labelled good, excellent or inaccuracy, or not labelled yet |
  | `[extra.hesitation]` | the player has been thinking for 30 seconds |
  | `[extra.sacrifice]`, `[extra.rook-sacrifice]` | the bot's own brilliant move; the same with a rook |
  | `[extra.mate]` | the bot gives check, or the player's chance to win is at or below `extraLines.mateAt` |
  | `[extra.winning]` | the player's chance to win is at or below `extraLines.winningAt` after the bot's move, and when the bot wins |
  | `[extra.draw]` | the game is drawn |

The build checks every lines file and stops, naming the file and the line, for an unknown section or mood, an unknown placeholder, a stray `{` or `}`, a section with no phrases or used twice, a phrase above the first section, a mood section in a bot without moods, and a missing required section. Lines must stay friendly and PG; `npm test` checks that the phrases use only known placeholders and no em or en dashes.

### Repertoire files

A repertoire is a text file in `bots/repertoire/`, named in a bot's `repertoire` field. One line per position: the moves so far, `->`, and the bot's reply.

```
# Lines starting with # are comments.
-> e4
e4 e5 -> Nc3
1. e4 e5 2. Nc3 Nf6 -> f4
e4 -> e5
```

- Moves are in SAN, the notation of the move list (`e4`, `Nf3`, `exd5`, `O-O`, `e8=Q`), from the starting position, separated by spaces. Move numbers are optional.
- Nothing before the arrow means the first move of the game (`-> e4`: the bot opens 1.e4 as White).
- The bot plays the reply whenever the game reaches that position, by any move order, and leaves the repertoire as soon as the game does. Lines for White and for Black can share one file.
- The build checks every move with the rules of chess and stops, naming the file and the line, for a missing `->`, a missing or extra reply, an illegal or unreadable move, or a second, different reply for a position already in the file.

### Adding a new bot

No code change is needed. For a bot with the id `night-owl`:

1. **Add an entry to `bots/bots.json`**: copy another bot's entry (mind the commas between entries), then change `id` to `"night-owl"` and fill in `name`, `title`, `bio`, `style`, `rating` and `color`. Set `"avatar": ""` for now. Add behaviour fields if you want them (see the table above); with none, it behaves like the plain bots.
2. **Add its lines file**: copy `bots/lines/flick.txt` (or any other) to `bots/lines/night-owl.txt`, keep the explanation at the top, and replace the phrases with the new bot's own. Keep the six required sections. If you gave it `moods`, also write the `[evil ...]` versions of them (see `bots/lines/chess.txt`).
3. **Optionally, a repertoire**: write `bots/repertoire/night-owl.txt` and add `"repertoire": "night-owl.txt"` to its entry.
4. **Optionally, a picture**: see "Pictures" below.
5. **Check it**: run `npm run build` (or watch the dev page). Fix anything it reports; it names the file and the line or field. Then pick the new bot in the Play tab and play a few moves.

The order of the entries in `bots.json` is the order of the cards; put the new bot first to make it the default opponent.

### Pictures

To add or replace a picture:

1. Put the original file in `bots/avatars/`: PNG, JPG or WebP, any size and any shape (256 px or more on the short side looks best).
2. Write its file name in the bot's `avatar` field (for example `"avatar": "flick.png"`; upper and lower case must match), and the illustrator's name in `credits`.
3. Build, or reload the dev server.

The build crops the centre square and makes 64, 128 and 256 px WebP files (for normal and high-density screens) in `dist/assets/bots/`, and the offline cache includes them. The originals in `bots/avatars/` are never shipped. A bot with no picture shows a plain placeholder: its initial on its accent colour.

*Use your own image* on a card still overrides a bot's picture, on that device only.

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

The bot pictures in `bots/avatars/` are resized at build time with `sharp` (a dev dependency). `npm run dev` and `npm run build` first copy the Stockfish files from the `stockfish` npm package into `public/engine/` (they are not committed). `npm run smoke` runs Stockfish in Node on a few positions, and `npm run smoke:maia` runs the Maia-3 model in Node (Node 22.18 or later). The Maia model (`public/maia3/`) and its ONNX runtime (`public/ort/`, copied by `npm run vendor:ort`) are committed; see `MAIA-INTEGRATION.md` for how the engine is wired. `npm run openings` rebuilds `public/openings.json` from lichess-org/chess-openings; it needs network access, and the result is committed so normal builds do not.

The layout is in `src/style.css`: its media queries choose the wide, drawer or landscape layout and name it in `--layout`; `src/ui/layout.ts` measures the space left for the board (`--fit-h`) and runs the drawer.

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

A service worker caches the app, Stockfish and the opening book on the first visit. The human model's runtime is cached after its first download, never before, and the model itself is kept in the browser's IndexedDB storage (not a second time in the cache). If the browser refuses to store the model (for example in private mode), it works for that visit and the app says so. After that the site works with no network on the same device and browser. A new deploy replaces the cached app files on the next visit.

## Android app

CHSS is also an Android app, made with [Capacitor](https://capacitorjs.com/) from the same code (the project is in `android/`). There are two APKs:

| APK | What is inside | Permissions | Size |
|---|---|---|---|
| `chss-<version>-offline.apk` | Everything: the app, native Stockfish 19 with its network, native ONNX Runtime, the Maia human model, the opening book, pieces and sounds | none: no internet permission, so it never uses the network | about 140 MB |
| `chss-<version>-lite.apk` | The same app without the Maia model | internet | about 95 MB |

(The exact sizes of each build are in the workflow's job summary.)

Both apps run the engines natively, not in the WebView: Stockfish 19 is built from the official `sf_19` source with the Android NDK and runs in a thread of the app, and the Maia model runs on ONNX Runtime for Android with the XNNPACK execution provider. The web part reaches them through a small Capacitor plugin (`android-plugins/chss-engines`, used by `src/engine/native.ts`); the screens are the same as on the site, which keeps the WebAssembly engines. Stockfish uses the number of big CPU cores minus one (at least 1, at most 4) as `Threads` and a 64 MB `Hash`. On phones with at least 5 GB of memory as Android reports it (phones sold with 6 GB or more) and three big cores, a second Stockfish, in a process of its own, does the evaluations (live analysis, move labels, threats) while the first plays the bot's moves; the big cores less one are split between them (on a phone with six big cores, 3 threads for the bot and 2 for evaluations, with a 32 MB `Hash`). Each engine holds its own copy of the network, about 240 MB with its hash. If the second engine's process ends, evaluations go back to the first until it is started again. On 32-bit ARM phones Stockfish works but the Maia bots do not (ONNX Runtime is shipped for 64-bit ARM only).

Stockfish and its network are inside both apps. The lite app downloads the Maia model (45.7 MB) from this site (`https://ruskicoder.github.io/chss/maia3/`) the first time a Human, Balanced or Speed style is chosen or the human move arrow is used, with the usual progress bar and Cancel button, opens it from memory and then keeps it in the app's storage; if the app's data is cleared it downloads it again. The offline app reads it from inside the APK and never downloads anything, also after its data is cleared. Both are the same app (`io.github.ruskicoder.chss`), so installing one replaces the other.

The lite app checks the size of the model it downloads against the model it was built with. If the site later ships a different Maia model, older lite APKs can no longer download it (they say the model is not available and offer Stockfish instead): publish new APKs when the model changes.

The system bars stay dark with light icons, and the app is laid out between them: Capacitor's SystemBars plugin (`insetsHandling: "native"`) pads the WebView by the status bar, the navigation bar and any display cutout, on all four sides and in both orientations. It does so only if the page does not ask for `viewport-fit=cover` (with that, and WebView 140 or later, it hands the insets to the page instead), so the Android builds leave `viewport-fit=cover` out of the viewport; the site keeps it.

### Installing (sideloading)

The APKs are not in an app store. On the phone, open the APK file (from the GitHub Release or from the workflow artifacts below) and allow the browser or file manager to install unknown apps when Android asks. Or, with USB debugging on:

```bash
adb install chss-0.1.0-offline.apk
```

An APK signed with another key (for example a debug-signed test build over a release build) cannot install over the app: uninstall it first.

### How the APKs are built

APKs are built only by GitHub Actions, never on a developer's machine: `.github/workflows/android.yml` builds the web part in both flavours, copies each into the Android project (`npx cap sync android`), assembles both release APKs, signs them, verifies the signatures with `apksigner`, and checks them: `aapt2 dump permissions` must show no `android.permission.INTERNET` in the offline APK, the offline APK must contain the Maia model and the lite APK must not, neither may contain the WebAssembly engines or ONNX Runtime Web, both must contain native Stockfish, its network and ONNX Runtime, and every `http://` or `https://` in the web part of each APK must be a known one (`scripts/check-android-web.mjs`). The job summary lists both APKs with their sizes and SHA-256 sums. A second job runs both apps on Android emulators (API 34, and API 36 where edge-to-edge is enforced) with a tall display cutout: the offline app with networking off and gesture navigation, the lite app with networking on and three-button navigation. Each plays a move against Stockfish and against a Maia bot, and in portrait and landscape checks that no control of the page lies under the status bar, the navigation bar or the cutout and taps the mute button on the screen (output in the job summary, screenshots in the `e2e-screenshots-api*` artifacts). In the offline app it also measures the engines with `scripts/bench-app.mjs`: Stockfish's nodes per second on one position over 5 seconds and the median Maia inference time of 20 runs, for the old WebAssembly engines (loaded into the app's WebView for the test) and the native ones, in the job summary. And it measures, for this build and for the debuggable APK of an older build (head `40b916e`), in the job summary: with `scripts/lag-bench.mjs`, how the page keeps up late in a long game (a fixed 120-ply game typed into the move field in Manual mode: the time from a press of the back button to the next frame for 100 steps back, held and tapped, and the frames over 50 ms in 10 seconds while the engine analyses the last position, with the board in view and with the Analysis tab open); and with `scripts/bot-timing.mjs`, the bot's replies late in a game: 20 replies of Stockfish (God style, a 1.5 s search) with move labels on, 4 moves in each of 5 endgame and late-middlegame positions, from the moment the player's move lands to the moment the bot's move lands (the emulators have 4 GB of memory, so the app runs one engine there and the bot's search stops a running label search). Each of these timing runs, for each build, starts a fresh emulator of its own (`scripts/ci-measure.sh`), apart from the end-to-end tests; if that emulator goes away during the run, the run is repeated once on a new one, and the job summary says so. All emulators run without Vulkan (`-feature -Vulkan`): with it, the emulator process ended during the end-to-end tests on API 34. When an end-to-end test fails on a device, it says whether the device still answers adb and whether the app's process is still there. For the slowest history steps the job summary lists the ply, the click handler's time and, where the WebView reports long animation frames, the scripts that ran in them; one more held run under the V8 profiler, not counted, splits the slowest steps into garbage collection, rendering and script. The bot timing lists every reply's time, the change per reply from the old build to this one and the slowest reply, in the job summary and in the log. The job fails if one history step of this build takes longer than 100 ms, or a reply longer than 3.5 seconds (the budget plus 2 seconds). Both scripts also run against a site in desktop Chromium (`--url`). The release APKs hold `arm64-v8a` and `armeabi-v7a` native code; the debug builds used on the emulators also hold `x86_64`.

The workflow runs:

- on a version tag `v*`: it also publishes a GitHub Release with both APKs, `SHA256SUMS.txt` and release notes. The tag must match the version in `package.json`:

  ```bash
  git tag v0.1.0
  ```

  ```bash
  git push origin v0.1.0
  ```

- by hand: Actions, *Android APKs*, *Run workflow*, or

  ```bash
  gh workflow run android.yml --ref main
  ```

- on every push to the `build/apk` branch.

To download the APKs of a run, open the run in the Actions tab and download the `chss-<version>-apks` artifact (a zip with both APKs and `SHA256SUMS.txt`), or:

```bash
gh run download <run-id> --name chss-0.1.0-apks
```

The version name is the `version` in `package.json` (with `-offline` or `-lite` added); the version code is the workflow's run number, which grows with every run, tags included, so a newer APK always installs over an older one.

### Release key and secrets

The workflow signs with the release key stored in four repository secrets. Without them (in forks, or before they are set) it signs with the runner's debug key, uploads the APKs as workflow artifacts only and publishes no release.

Make the key once and keep the keystore file and its passwords safe and private: updates to the app must be signed with the same key.

```bash
keytool -genkeypair -v -keystore chss-release.jks -alias chss -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=CHSS"
```

Then store it in the repository's secrets (`gh` asks for each password, so it is not saved in the shell history):

```bash
base64 -w0 chss-release.jks | gh secret set ANDROID_KEYSTORE_BASE64
```

```bash
gh secret set ANDROID_KEYSTORE_PASSWORD
```

```bash
gh secret set ANDROID_KEY_ALIAS --body chss
```

```bash
gh secret set ANDROID_KEY_PASSWORD
```

(On macOS, `base64 -i chss-release.jks | gh secret set ANDROID_KEYSTORE_BASE64`.) A keystore made by `keytool` today is PKCS12, whose key password is the keystore password: set both secrets to the same value. The workflow decodes the keystore into the runner's temporary folder, never prints it, and deletes it after signing.

### The web part on your machine

The web part of each app can be built and checked locally with the npm scripts below; they need no Android tools. `npx cap sync android` (the Capacitor CLI) needs Node.js 24.

```bash
npm run build:android:offline
```

```bash
npm run build:android:lite
```

Both write `dist-android/` (base `/`, no service worker) and run `scripts/check-android-web.mjs` on it. The flavour is fixed at build time (`src/flavour.ts`): the offline bundle contains no remote address for Maia at all. The GitHub Pages build (`npm run build`) is not affected. `npm run android:icons` remakes the launcher and splash icons in `android/app/src/main/res/` from `public/icon-512.png` and `public/favicon.svg`.
