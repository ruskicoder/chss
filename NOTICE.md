# Notices

CHSS is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License version 3 (see `LICENSE`).

CHSS includes or downloads the following works. Each keeps its own licence.

| Component | Use in CHSS | Licence | Source |
|---|---|---|---|
| Stockfish 19 (stockfish.js 19.0.2 by Nathan Rugg and Chess.com, based on Stockfish by T. Romstad, M. Costalba, J. Kiiski, G. Linscott and contributors) | Analysis engine and God bot, files `engine/stockfish-19-lite-single.js` and `.wasm` | GPL-3.0 | https://github.com/nmrugg/stockfish.js, https://github.com/official-stockfish/Stockfish |
| Stockfish lite network nn-61e7af4bb97d (Chris Bao, sscg13) | Embedded in the Stockfish lite build | GPL-3.0 | https://tests.stockfishchess.org/nns?network_name=nn-61e7af4bb97d |
| chessground 9.2.1 (Lichess) | Board | GPL-3.0 | https://github.com/lichess-org/chessground |
| Maia-3 model `maia3/maia3_simplified.onnx`, and the worker (`public/maia-worker.js`) and tensor code (`src/engine/maiaTensor.ts`, `src/engine/data/`) adapted from Maia's (CSSLab, University of Toronto) | Human, Balanced and Speed bots, human move arrow | GPL-3.0 | https://github.com/CSSLab/maia-platform-frontend |
| onnxruntime-web 1.31.1 (Microsoft), files in `public/ort/` | Runs the Maia-3 model | MIT | https://github.com/microsoft/onnxruntime |
| chess.js 1.4.0 (Jeff Hlywa) | Move rules, FEN and SAN | BSD-2-Clause | https://github.com/jhlywa/chess.js |
| cburnett piece set (Colin M.L. Burnett), as shipped in chessground | Pieces (option in Settings) | GPL-2.0-or-later | https://github.com/lichess-org/chessground |
| lichess-org/chess-openings | Opening book, `openings.json` | CC0-1.0 | https://github.com/lichess-org/chess-openings |

Pieces: the default CHSS piece set (`public/pieces/chss/`) is original work made for this app, released under GPL-3.0 with the rest of the repository; see `PIECES.md`.

Bot characters: the personas, their avatars (`src/persona/avatars.ts`) and their lines are original work made for this app, under GPL-3.0. None depicts or names a real person.

Sounds: CHSS uses no audio files. Every sound is synthesised in code with the Web Audio API (`src/ui/sound.ts`), so there is nothing to attribute.

The Stockfish files are copied from the `stockfish` npm package at build time and are not stored in this repository. Their source code is available at the links above, as the GPL requires.

The MIT licence of onnxruntime-web asks that its copyright notice is kept (its header is also kept in `public/ort/ort.wasm.min.js`): Copyright (c) Microsoft Corporation. Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED.

The BSD-2-Clause licence of chess.js asks that its copyright notice is kept: Copyright (c) 2025, Jeff Hlywa (jhlywa@gmail.com). All rights reserved. Redistribution and use in source and binary forms, with or without modification, are permitted provided that the conditions in the chess.js LICENSE file are met. THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES ARE DISCLAIMED.
