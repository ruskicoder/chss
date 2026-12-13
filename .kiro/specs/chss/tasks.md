# Implementation Plan

Each task ends with the app building and running. Requirement numbers in brackets.

- [ ] 1. Project skeleton
  - [ ] 1.1 Vite + TypeScript app, `base: '/chss/'`, `npm install` once (NTFS rule), dependencies `chess.js@1.4.0`, `chessground@9.2.1`, dev `vitest`, `stockfish@19.0.2` (only the lite single-threaded files copied to `public/engine/` by a script). [9.1]
  - [ ] 1.2 Page layout from Draft A: eval bar, board slot, player strips, history row, tabbed panel, responsive breakpoints at 900 px and 600 px. [8.1, 8.5]
  - [ ] 1.3 Settings module with `localStorage`, green and blue themes, cburnett pieces. [8.2, 8.6]

- [ ] 2. Board and game state
  - [ ] 2.1 `GameStore` with play, goto, undo, load, reset, truncation; unit tests. [1.2, 1.4, 6.4, 6.5]
  - [ ] 2.2 `Board` wrapper on chessground: legal dests, promotion picker, always-queen, flip, user arrows. [1.4, 1.5, 4.5, 4.6, 8.3]
  - [ ] 2.3 History row with move numbers, click to jump, first/prev/next/last buttons, arrow keys, "Type a move" box. [6.1, 6.2, 6.3]
  - [ ] 2.4 Game end detection and result banner. [3.4]

- [ ] 3. Stockfish analysis
  - [ ] 3.1 `EngineQueue` worker wrapper, UCI parser with unit tests, restart on position change. [3.1, 9.5]
  - [ ] 3.2 Eval bar, depth, MultiPV lines in the Analysis tab, click a line to preview. [3.2, 3.3, 3.5]
  - [ ] 3.3 Best-move arrow and threat arrow (null-move search), legend, defaults per mode. [4.1, 4.2, 4.4, 4.7]

- [ ] 4. Move labels
  - [ ] 4.1 Opening book build script and lazy loader; Book label and opening name. [5.2]
  - [ ] 4.2 `Coach` label table with unit tests; badges on the board and in the history; feedback card with "Show best move". [5.1, 5.3, 5.4, 5.5]
  - [ ] 4.3 Game summary with label counts per side. [5.6]

- [ ] 5. Bot
  - [ ] 5.1 Bot mode: colour choice, new game, bot turn handling, thinking indicator, no bot move while viewing history. [1.1, 1.3, 2.8, 6.6]
  - [ ] 5.2 God style on Stockfish. [2.5]
  - [ ] 5.3 Maia worker (adapted from Maia's, GPL-3.0), ORT 1.31.1 files in `public/ort/`, model in `public/maia3/`, input port to chess.js with unit tests against Maia's test cases, download progress, IndexedDB cache. [9.3]
  - [ ] 5.4 Human, Balanced and Speed styles; rating slider and number input in sync with clamp. [2.1 to 2.4, 2.6, 2.7]
  - [ ] 5.5 Human-move arrow from Maia. [4.3]
  - [ ] 5.6 Maia failure handling and Stockfish fallback. [9.4]

- [ ] 6. Setup tab
  - [ ] 6.1 Board editor: piece palette, erase, clear, start position, side to move, castling, en passant. [7.1, 7.2]
  - [ ] 6.2 FEN paste and copy, legality checks with messages. [7.3, 7.4, 7.5]

- [ ] 7. Offline and publishing
  - [ ] 7.1 Service worker precache and Maia runtime cache. [9.2]
  - [ ] 7.2 GitHub Actions workflow to GitHub Pages; README self-hosting section (nginx, Caddy, busybox httpd, `application/wasm`); `NOTICE.md`. [9.6]

- [ ] 8. Verification
  - [ ] 8.1 Unit tests pass; production build; browser pane check of every Flow Map state at 1440 px and 390 px, console clean, offline reload, accessibility checks from the design.
