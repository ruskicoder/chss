# Notices

CHSS is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License version 3 (see `LICENSE`).

CHSS includes or downloads the following works. Each keeps its own licence.

| Component | Use in CHSS | Licence | Source |
|---|---|---|---|
| Stockfish 19 (stockfish.js 19.0.2 by Nathan Rugg and Chess.com, based on Stockfish by T. Romstad, M. Costalba, J. Kiiski, G. Linscott and contributors) | Analysis engine and God bot on the site, files `engine/stockfish-19-lite-single.js` and `.wasm` (not in the Android apps) | GPL-3.0 | https://github.com/nmrugg/stockfish.js, https://github.com/official-stockfish/Stockfish |
| Stockfish lite network nn-61e7af4bb97d (Chris Bao, sscg13) | Embedded in the Stockfish lite build | GPL-3.0 | https://tests.stockfishchess.org/nns?network_name=nn-61e7af4bb97d |
| Stockfish 19 (official release tag `sf_19`, commit edb0d9db6731067ec50ce619ff372b463bc4dd5d, unmodified; T. Romstad, M. Costalba, J. Kiiski, G. Linscott and contributors) | The Android apps: analysis engine and God bot, built with the Android NDK into `lib/<abi>/libchss_stockfish*.so` with the small JNI bridge `android-plugins/chss-engines/src/main/cpp/chss_stockfish.cpp` (this repository) | GPL-3.0 | https://github.com/official-stockfish/Stockfish/tree/sf_19 |
| Stockfish network nn-1a298aa575a0 (the Stockfish 19 default network, Stockfish contributors) | The Android apps: file `assets/stockfish/nn-1a298aa575a0.nnue` | GPL-3.0 | https://tests.stockfishchess.org/nns?network_name=nn-1a298aa575a0 |
| chessground 9.2.1 (Lichess) | Board | GPL-3.0 | https://github.com/lichess-org/chessground |
| Maia-3 model `maia3/maia3_simplified.onnx`, and the worker (`public/maia-worker.js`) and tensor code (`src/engine/maiaTensor.ts`, `src/engine/data/`) adapted from Maia's (CSSLab, University of Toronto) | Human, Balanced and Speed bots, human move arrow (the model is also inside the offline Android app, and downloaded by the lite one) | GPL-3.0 | https://github.com/CSSLab/maia-platform-frontend |
| onnxruntime-web 1.31.1 (Microsoft), files in `public/ort/` | Runs the Maia-3 model on the site (not in the Android apps) | MIT |
| ONNX Runtime for Android 1.32.0 (Microsoft, `com.microsoft.onnxruntime:onnxruntime-android`), with the libraries built into it (among them XNNPACK, BSD-3-Clause; listed in ONNX Runtime's `ThirdPartyNotices.txt`) | The Android apps: runs the Maia-3 model with the XNNPACK execution provider (64-bit ARM and x86_64 only); its telemetry is switched off and its startup provider removed | MIT | https://github.com/microsoft/onnxruntime | https://github.com/microsoft/onnxruntime |
| chess.js 1.4.0 (Jeff Hlywa) | Move rules, FEN and SAN | BSD-2-Clause | https://github.com/jhlywa/chess.js |
| cburnett piece set (Colin M.L. Burnett), as shipped in chessground | Piece style "cburnett" | GPL-2.0-or-later | https://github.com/lichess-org/chessground |
| fake-indexeddb (Jeremy Scheff) | Tests only (dev dependency, not shipped) | Apache-2.0 | https://github.com/dumbmatter/fakeIndexedDB |
| sharp 0.35.6 (Lovell Fuller and contributors), with its prebuilt libvips binaries (`@img/sharp-libvips-*`, John Cupitt and contributors) | Build only: crops and resizes the bot pictures (dev dependency, not shipped; only the WebP files it writes are) | Apache-2.0 (sharp), LGPL-3.0-or-later (libvips); both compatible with GPL-3.0 | https://github.com/lovell/sharp, https://github.com/libvips/libvips |
| lichess-org/chess-openings | Opening book, `openings.json` | CC0-1.0 | https://github.com/lichess-org/chess-openings |
| Capacitor 9.2.0 (`@capacitor/android`, `@capacitor/core`; `@capacitor/cli` at build time only), Drifty Co. (Ionic) | The Android apps: the native shell that shows CHSS in Android's WebView and serves its files from the app | MIT | https://github.com/ionic-team/capacitor |
| AndroidX libraries (AppCompat, Activity, Core, Core SplashScreen, CoordinatorLayout, WebKit and their dependencies), The Android Open Source Project | The Android apps: used by Capacitor and the app's activity | Apache-2.0 | https://developer.android.com/jetpack/androidx |

## Piece styles

Each set below was checked at its source before it was added. Licence texts and copyright notices that a licence asks to be kept are in `licenses/`. All files are SVG and contain no scripts, raster images or external references (checked by `test/pieceSets.test.ts`).

| Style | Files | Author | Licence | Source | Changes |
|---|---|---|---|---|---|
| CHSS modern (default) | `public/pieces/chss-modern/` | The leader's own hand-drawn set for CHSS, mapped to vectors (see `PIECES.md`) | GPL-3.0 (this repository) | this repository, `scripts/pieces-modern.json` and `scripts/build-pieces.mjs` | none |
| CHSS classic, CHSS Flat, CHSS Outline | `public/pieces/chss/`, `chss-flat/`, `chss-outline/` | Drawn for CHSS from the leader's own reference design (see `PIECES.md`) | GPL-3.0 (this repository) | this repository, `scripts/build-pieces.mjs` | none |
| cburnett | shipped inside chessground's CSS | Colin M.L. Burnett | GPL-2.0-or-later | https://github.com/lichess-org/chessground | none |
| Chessnut | `public/pieces/chessnut/` | Alexis Luengas | Apache-2.0 (`licenses/pieces-chessnut-Apache-2.0.txt`, `licenses/pieces-chessnut-COPYRIGHT.txt`) | https://github.com/LexLuengas/chessnut-pieces (commit 2b8eaf1) | none, the original SVG files |
| Fantasy, Spatial, Celtic | `public/pieces/fantasy/`, `spatial/`, `celtic/` | Maurizio Monge | MIT (`licenses/pieces-fantasy-spatial-celtic-MIT.txt`) | https://github.com/maurimo/chess-art; files as distributed in https://github.com/lichess-org/lila `public/piece/` (commit eab0a91), whose `COPYING.md` lists them as MIT by Maurizio Monge | none beyond lila's export |
| Firi | `public/pieces/firi/` | James Faure | CC BY 4.0 (`licenses/pieces-firi-CC-BY-4.0.txt`) | https://github.com/jfaure/Firi-pieceset; files from lichess-org/lila `public/piece/firi/` (commit eab0a91) | none |
| Shapes | `public/pieces/shapes/` | flugsio | CC BY-SA 4.0 (`licenses/pieces-shapes-CC-BY-SA-4.0.txt`) | https://github.com/flugsio/chess_shapes (commit 445c183) | none, the original SVG files |

Sets considered and left out: MPChess (lila lists it as GPL-3.0-or-later, but the licence file in its own repository is the LaTeX Project Public Licence 1.3c, which is not GPL-compatible), Merida (the original source and licence could not be verified), and every set licensed for non-commercial use only (such as the CC BY-NC sets in lila). Sets whose source could not be reached were also left out.

## Sounds

The sounds are real recordings of wooden chess pieces from Freesound, every one released under CC0 1.0 (public domain dedication; no attribution required, given here anyway). The licence was checked on each sound's Freesound page. `scripts/build-sounds.mjs` cuts, mixes and encodes them from Freesound's preview files: each file is mono, 44.1 kHz, peak-normalised, with short fades, in Ogg Vorbis and MP3 (`public/sounds/`, every file under 16 KB). The synthesised sounds in `src/ui/sound.ts` remain only as a fallback when a file cannot be loaded.

| Recording | Author | Licence | Used in |
|---|---|---|---|
| https://freesound.org/people/simone_ds/sounds/366065/ "Chess pieces being moved on a board" | simone_ds | CC0 1.0 | `capture`, `promote`, `tick` |
| https://freesound.org/people/JJTaynos/sounds/733927/ (moving chess pieces on a board) | JJTaynos | CC0 1.0 | `move`, `capture`, `castle` |
| https://freesound.org/people/JJTaynos/sounds/733932/ (moving chess pieces on a board) | JJTaynos | CC0 1.0 | `check`, `promote`, `start` |
| https://freesound.org/people/XfiXy8/sounds/467282/ (full chess set dropped on the board; recordist Peter Brucker) | XfiXy8 | CC0 1.0 | `end` |
| https://freesound.org/people/taure/sounds/569788/ (tapping a wooden game piece) | taure | CC0 1.0 | `illegal` |

| File (`public/sounds/`, `.ogg` and `.mp3`) | What it is | Cut from |
|---|---|---|
| `move` | one piece set down | 733927 at 30.12 s |
| `capture` | a bright clack, then the piece landing | 366065 at 18.71 s, 733927 at 24.40 s |
| `check` | a heavy slam | 733932 at 14.36 s |
| `castle` | king, then rook | 733927 at 40.94 s and 35.67 s |
| `promote` | a light tap, then the new piece | 366065 at 21.25 s, 733932 at 25.07 s |
| `start` | three pieces placed | 733932 at 19.49, 22.21 and 30.51 s |
| `end` | a set dropped on the board | 467282 from 0 s |
| `illegal` | two hesitant taps | 569788 at 2.85 and 3.02 s |
| `tick` (history steps, undo) | a soft touch | 366065 at 5.58 s |

Recordings considered and left out: the lichess sound sets (the default set is listed by lila as not free; others are AGPL or non-commercial), and repositories whose recordings had no traceable origin.

## Other work

Bot characters: the personas (`bots/bots.json`) and their lines (`bots/lines/`) are made for this app, under GPL-3.0. A picture a player chooses with "Use your own image" is stored only in that browser (IndexedDB) and is never part of the repository or uploaded anywhere.

## Bot pictures

Bot picture credits are in the `credits` field of each bot in `bots/bots.json`, and the app shows those credits in Settings > About ("Bot pictures: ..."). The originals are in `bots/avatars/`; the build ships only resized copies of them.

No pictures have been added yet, so there are no credits: every bot shows a placeholder (its initial on its accent colour). The earlier AI-made SVG avatars have been removed. When a picture is added, its licence terms, if they are not GPL-3.0, are listed here next to the illustrator's name.

The Stockfish files are copied from the `stockfish` npm package at build time and are not stored in this repository. Their source code is available at the links above, as the GPL requires. The Android apps' Stockfish is built from the official `sf_19` source and its network is fetched (and checked against its SHA-256) at build time by `android-plugins/chss-engines/build.gradle`; neither is stored in this repository. The exact source is the tagged commit linked above, and the build flags are in `android-plugins/chss-engines/src/main/cpp/CMakeLists.txt`.

The MIT licence of onnxruntime-web and of ONNX Runtime for Android asks that its copyright notice is kept (its header is also kept in `public/ort/ort.wasm.min.js`): Copyright (c) Microsoft Corporation. Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED.

The MIT licence of Capacitor asks that its copyright notice is kept: Copyright (c) 2017-present Drifty Co. Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

The BSD-2-Clause licence of chess.js asks that its copyright notice is kept: Copyright (c) 2025, Jeff Hlywa (jhlywa@gmail.com). All rights reserved. Redistribution and use in source and binary forms, with or without modification, are permitted provided that the conditions in the chess.js LICENSE file are met. THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES ARE DISCLAIMED.
