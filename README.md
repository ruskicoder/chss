# CHSS

Free, offline chess practice in the browser. Set up any position, play a human-like bot (Maia-3) or Stockfish, or move both sides yourself, and get an evaluation bar, best-move, threat and human-move arrows, engine lines and a label for every move (Book, Brilliant, Best, Blunder and so on).

Both engines run on your device in WebAssembly. The site is static files only: no backend, no accounts, no calls to outside services. After the first visit it works with no network.

Licence: GPL-3.0 (see `LICENSE`). Third-party licences: see `NOTICE.md`.

## Using it

- **Play tab.** Choose *Play vs bot* or *Manual (both sides)*. In Bot mode pick an opponent, your colour (from the next new game), the bot style and the rating (600 to 2600; typed values are clamped).
  - *Opponents.* Eight original characters, each with a style, a rating and its own commentary in a chat bubble beside the bot's name. Picking one sets the style and rating; you can still change them by hand.
  - *chess* is the default opponent. It opens with gambits (1.e4 and the Vienna Gambit, the Fantasy Variation against the Caro-Kann; the Stafford and Englund Gambits as Black), then always plays the most forcing move Stockfish rates within a pawn of the best: checks, captures, sacrifices (rooks first) and pawn storms at your king. It never trades down when it can keep attacking and avoids repeating positions. It comments on every move. Blunder once and its face changes: it plays at full strength until the game ends.
  - *Human*: plays like a real player at that rating, mistakes included.
  - *Balanced*: human-like candidate moves, Stockfish picks the strongest.
  - *Speed*: replies at once with the most likely human move.
  - *God*: Stockfish at full strength; the rating is ignored.
  If the human model cannot load, the app says so and offers Stockfish at limited strength or God instead.
- **Moving.** Drag or click pieces, or type a move in SAN (`Nf3`, `exd5`, `O-O`, `e8=Q`) or UCI (`g1f3`) in the *Type a move* box. Right-drag draws your own arrows and circles; a left click clears them.
- **History.** One row under the board. Click a move, use the buttons, or the Left, Right, Home and End keys. In Manual mode, playing from an earlier position replaces the later moves. *Undo* in Bot mode takes back the bot's move and yours.
- **Feedback.** Every move gets a label after Stockfish has checked it (a faded badge means it is still checking). For inaccuracies, mistakes, blunders and misses the message names the better move, and *Show best move* displays it on the board.
- **Analysis tab.** Evaluation, depth, opening name and the top engine lines (1 to 5, set in Settings). The numbers 1 to 3 beside the lines match the best-move arrows. Click a move in a line to preview the position after it.
- **Setup tab.** Board editor: place pieces from the palette, drag pieces off to remove them, set side to move, castling and en passant, or paste a FEN. *Done* starts a game from the position; illegal positions are refused with the reason.
- **Settings tab.** Green or blue board, piece style (a visual picker with a king, queen, knight and pawn of each style on your board colours: CHSS modern (the default), CHSS classic, CHSS Flat, CHSS Outline, cburnett, Chessnut, Fantasy, Spatial, Celtic, Firi and Shapes; the style is used on the board, in the promotion picker and in the Setup palette), legal move dots, labels on the board, evaluation bar, always promote to queen, bot commentary, sounds and volume, number of engine lines. Settings are kept in your browser. The speaker button in the header mutes and unmutes sounds.
- **Sounds.** Real recordings of wooden pieces (CC0, from Freesound) for a move, capture, check, castling, promotion, game start, game end and an illegal move. If a file cannot be loaded, a synthesised sound plays instead.
- **Your own bot picture.** Every bot card in the Play tab has *Use your own image*: pick a picture on your device and it becomes that bot's avatar (cropped to a square and resized to 128 px). For chess it is used in every mood, with a red tint and glow when chess turns evil. The picture is stored only in this browser (IndexedDB) and never uploaded; *Reset to default* brings the original avatar back.

The human model (Maia-3, 45.7 MB, plus a 14.8 MB runtime, or about 3.8 MB if the server compresses `.wasm`) is downloaded only when the bot first needs it with a Human, Balanced or Speed style, or when you turn on the human move arrow. The Play tab shows the download progress and has a Cancel button. The model is then kept in the browser's storage, so later visits start it in about 1.5 s. A Stockfish-only visit downloads under 3 MB in total (about 1.4 MB with the gzip compression most servers apply).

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

`npm run dev` and `npm run build` first copy the Stockfish files from the `stockfish` npm package into `public/engine/` (they are not committed). `npm run smoke` runs Stockfish in Node on a few positions, and `npm run smoke:maia` runs the Maia-3 model in Node (Node 22.18 or later). The Maia model (`public/maia3/`) and its ONNX runtime (`public/ort/`, copied by `npm run vendor:ort`) are committed; see `MAIA-INTEGRATION.md` for how the engine is wired. `npm run openings` rebuilds `public/openings.json` from lichess-org/chess-openings; it needs network access, and the result is committed so normal builds do not.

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
