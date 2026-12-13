# CHSS piece set

The CHSS set is a faceted, shaded vector set drawn for CHSS. Files: `public/pieces/chss/{w,b}{K,Q,R,B,N,P}.svg`, mapped to chessground by `src/ui/pieces-chss.css`. A preview page with every piece on both boards is at `public/pieces/chss/preview.html` (in the app: `/chss/pieces/chss/preview.html`; add `?style=chss-flat` or `?style=chss-outline` for the other styles).

The same shapes also come in two more styles, CHSS Flat and CHSS Outline (see Styles below).

## Licence and origin

The set is original work made for CHSS and is released under the repository's licence, GPL-3.0 (see `LICENSE`). The shapes were drawn from scratch as coordinates in `scripts/build-pieces.mjs`. They were not traced from, copied from or modelled on any other set (cburnett, Merida, Alpha, the lichess sets, chess.com's sets or others).

## Look

- Low-poly, cut-gem style: round forms are built from flat planes (the pawn's head is a ten-sided gem, the crown balls are octagons, the knight's mane is one smooth band, a lit upper plane over a shaded lower plane).
- Each piece is a stack of parts drawn back to front: plinth, ring, body, collar, head. Each part is filled with one gradient, then two or three flat facet shapes clipped to the part, then the outline on top.
- No filters, no raster images, no external references. Each file is under 6 KB (2.4 to 5.0 KB).

## Proportions

All coordinates are in the 100 x 100 viewBox (one square).

| Part | Size |
|---|---|
| Plinth slab (all pieces) | x 20 to 80, y 79 to 88, chamfered top corners |
| Plinth ring (all pieces) | x 27 to 73, y 72 to 79 |
| Baseline | y 88 (89.5 to the outer edge of the outline) |
| King | top of cross y 2.5, cup x 27.5 to 72.5, cross bars 8 units thick |
| Queen | top ball y 4, crown x 21 to 79 with balls, five points with octagonal balls |
| Rook | top y 16, battlements x 27 to 73, two gaps 6.5 wide and 8 deep |
| Bishop | top of finial y 6, mitre x 34.5 to 65.5 |
| Knight | ear tip y 3.5, x 13 to 77.5 (muzzle to crest), faces left: a classic Staunton head with one ear, a straight nose bridge to a rounded muzzle, the jaw curving back to the throat, a smooth arched neck with a mane band along the back, almond eye, nostril, mouth line |
| Pawn | top y 21.5, head x 36.5 to 63.5 |

Every piece uses the same plinth, so the base height and width are the same across the set. Heights: pawn 66.5 units, rook 72, bishop 82, knight 84.5, queen 84, king 85.5.

## Light and outline

- One light source from the upper left. The main gradient runs from (28, 8) to (74, 92). Left planes and top bevels get a light facet, right planes a shadow facet, and a deep shadow facet marks where a part sits under the one above it (contact shadow) and the bottom of the plinth.
- Outline: 3 units (3% of the square), round joins, the same on every part and every piece. That is about 2.9 px at 96 px, 1.4 px at 48 px and 1 px at 32 px, so pieces read on light and dark squares.

## Palette

| Role | White pieces | Black pieces |
|---|---|---|
| Gradient top left | `#fffaf0` | `#736c65` |
| Gradient middle | `#f1e7d4` | `#47433e` |
| Gradient bottom right | `#d5c4a4` | `#2a2724` |
| Outline | `#29231d` | `#16130f` |
| Light facet | `#ffffff` at 60% | `#ffffff` at 15% |
| Shadow facet | `#7a6446` at 34% | `#000000` at 28% |
| Deep shadow facet | `#5c4931` at 42% | `#000000` at 42% |
| Inner details (bishop slit, knight inner ear, eye, mouth, nostril, rook band) | `#29231d` | `#e9dfcd` |
| Knight eye catchlight or pupil | `#fffaf0` catchlight | `#16130f` pupil |

White is a warm off-white, black a deep charcoal, never pure black.

## Gradient ids

Every id in a file starts with `chss-` and the file name, for example `chss-wK-g` (gradient), `chss-wK-3` (part) and `chss-wK-3c` (its clip path), so the SVGs can be inlined together in one page without clashes.

## Styles

All three styles use the same shapes, plinth and details, built from one geometry.

| Style | Folder | Class | CSS | Look |
|---|---|---|---|---|
| CHSS | `public/pieces/chss/` | `pieces-chss` | `src/ui/pieces-chss.css` | gradient, facets, 3 unit outline |
| CHSS Flat | `public/pieces/chss-flat/` | `pieces-chss-flat` | `src/ui/pieces-chss-flat.css` | one flat fill per colour (white `#f3ead9`, black `#4a4540`), no gradients or facets, 3 unit outline `#29231d` / `#16130f` |
| CHSS Outline | `public/pieces/chss-outline/` | `pieces-chss-outline` | `src/ui/pieces-chss-outline.css` | bold 4.5 unit outline; white is a light fill `#fffdf8` with outline `#231e19`; black is a dark fill `#36322e` with outline `#16130f`, and its inner part lines are drawn light (`#ece4d6`, 1.5 units) so the parts stay readable |

The Flat and Outline files use no gradients. Each file is at most 4.4 KB. The only ids are in the black Outline files, prefixed `chss-outline-` and the file name.

## Switching sets

The three CSS files are imported in `src/main.ts` after chessground's cburnett CSS, in the order CHSS, Flat, Outline. Their rules only apply under their class:

```css
.pieces-chss .cg-wrap piece.pawn.white { background-image: url('/pieces/chss/wP.svg'); }
.pieces-chss-flat .cg-wrap piece.pawn.white { background-image: url('/pieces/chss-flat/wP.svg'); }
.pieces-chss-outline .cg-wrap piece.pawn.white { background-image: url('/pieces/chss-outline/wP.svg'); }
```

- To pick a style, put exactly one of `pieces-chss`, `pieces-chss-flat` or `pieces-chss-outline` on `<body>` (or any element around the board, or the `.cg-wrap` element itself), for example `document.body.classList.toggle('pieces-chss-flat', settings.pieces === 'chss-flat')`. If two are present, the one imported later wins.
- Remove all three classes to go back to cburnett.
- The rules cover every `<piece>` inside a `.cg-wrap`: the board, the dragged piece and its ghost, the promotion picker (`.promo-box.cg-wrap`) and the Setup palette (`.palette .pc.cg-wrap`).
- The URLs are root-relative public paths, the Vite convention for files in `public/`. Vite adds the base (`/chss/`) when it processes the CSS, in dev and in the build, so the served URL is `/chss/pieces/chss/wP.svg`.
- The service worker precaches the files with the rest of the build.

## Editing the set

Change the shapes or colours in `scripts/build-pieces.mjs`, then run:

```bash
node scripts/build-pieces.mjs
```

It rewrites the 36 SVGs (12 per style) and prints their sizes. Check the result on `preview.html` at 96, 48 and 32 px.
