# CHSS piece sets

CHSS has two sets of its own:

- **CHSS modern (default)**: the leader's own hand-drawn set. Files: `public/pieces/chss-modern/{w,b}{K,Q,R,B,N,P}.svg`, mapped to chessground by `src/ui/pieces-chss-modern.css`. Picker name "CHSS modern (default)", id `chss-modern`.
- **CHSS classic**: the earlier CHSS set, with the knight from the leader's knight drawing. Files: `public/pieces/chss/{w,b}{K,Q,R,B,N,P}.svg`, mapped by `src/ui/pieces-chss-classic.css`. Picker name "CHSS classic", id `chss-classic`. Its shapes also come in two more styles, CHSS Flat and CHSS Outline (see Styles below).

A preview page with every piece on both boards is at `public/pieces/chss/preview.html` (in the app: `/chss/pieces/chss/preview.html`). It shows CHSS modern; add `?style=chss` for CHSS classic, `?style=chss-flat` or `?style=chss-outline` for the classic styles.

The id `chss` (the classic set while it was the default) is no longer offered: a stored `chss` setting falls back to the default, CHSS modern.

# CHSS modern

## Origin

The leader redrew the whole set by hand; these drawings are the design. Each piece was mapped from them at 1 unit per pixel of the 100 px square: the parts were read off the drawing at the centre of its outline, and the shadow and highlight regions at their edges. The pawn, rook, queen and king were made symmetric (the drawing averaged with its mirror image; the shading is kept as drawn), every piece was centred on its base (the drawn knight stood about 3 units right of centre and the bishop 1 unit left), and the rook, knight, bishop, queen and king share one base. The geometry is `scripts/pieces-modern.json`; `scripts/build-pieces.mjs` turns it into the SVGs. Released under the repository's licence, GPL-3.0 (see `LICENSE`).

## Look

- Rounded shapes with a dark outline and three tones per colour: the base colour, a shadow crescent down the right side of each part, and a light rim along the upper left edges and across the top of the base. Light comes from the upper left.
- Each piece is a stack of parts drawn back to front: each part is filled, its shadow and light regions are laid over it (clipped to the part), then it is outlined.
- No filters, gradients, raster images or external references. Each file is 6.5 to 11.6 KB.

## Proportions

Coordinates are in the 100 x 100 viewBox, at the centre of the outline.

| Part | Size |
|---|---|
| Base (rook, knight, bishop, queen, king) | x 21.6 to 78.5, y 72.1 to 89, a dome: rounded top corners, flat bottom |
| Baseline | y 89 (90.25 to the outer edge of the outline) |
| King | top of the cross y 8.1, crown x 12.1 to 87.9: two round lobes either side of a central band that rises into the cross, with a window in each lobe |
| Queen | top balls y 11.4, x 11.7 to 88.4: a crown of four points with balls, the inner two tall, the outer two lower and fanned out |
| Rook | top y 16.8: three merlons on a top block, a body that widens towards the base |
| Bishop | top of the ball y 9.1: a round mitre with a slit cut down from its upper right, a ball on a short neck |
| Knight | ear tip y 11.3, x 12.9 to 74.9: the same horse as the classic knight, one pricked ear, the jaw notch, a round eye |
| Pawn | top y 23.1: a round head, a collar with pointed ends and a bell-shaped body down to the baseline, no separate base |

Heights (baseline to top): pawn 65.9 units, rook 72.2, queen 77.6, knight 77.7, bishop 79.9, king 80.9.

## Outline and palette

Outline 2.5 units, round joins, on every part.

| Role | White pieces | Black pieces |
|---|---|---|
| Base colour | `#f9f9f9` | `#575452` |
| Shadow | `#d4d4d4` | `#464342` |
| Light rim | `#ffffff` | `#797675` |
| Outline, knight's eye | `#333333` | `#1a1a1a` |

## Ids

Every id starts with `chss-modern-` and the file name, for example `chss-modern-wK-1` (part) and `chss-modern-wK-1c` (its clip path).

# CHSS classic

## Licence and origin

The classic design follows the leader's own reference drawing of a full set on the green board: its proportions, silhouettes, the knight, the curved bishop slit, the five-ball queen crown, the two-lobed king crown with its cross, the grey shading and the dark outline. The shapes were redrawn as vector coordinates in `scripts/build-pieces.mjs` from that drawing. The knight is the leader's own drawing of a knight, mapped point by point: the centre of its outline was read off the drawing and scaled by 1.36 units per pixel onto the shared base, with only the two bottom corners pulled in onto the ring. No other set was traced or copied. The set is released under the repository's licence, GPL-3.0 (see `LICENSE`).

## Look

- Clean, rounded Staunton shapes with a dark outline and flat colour.
- One grey shadow band along the right side of every part, following its contour: each part is filled with the shadow grey, then covered with its base colour shifted left and clipped to the part. Light comes from the upper left.
- Each piece is a stack of parts drawn back to front: base slab, base ring, body, collar, head.
- No filters, gradients, raster images or external references. Each file is 2.0 to 3.7 KB.

## Proportions

All coordinates are in the 100 x 100 viewBox (one square).

| Part | Size |
|---|---|
| Base slab (all pieces) | x 20.5 to 79.5, y 80.5 to 89.5, rounded corners |
| Base ring (all pieces) | x 25.5 to 74.5, y 75 to 80.5 |
| Baseline | y 89.5 (91 to the outer edge of the outline) |
| King | top of cross y 3, cross bars 6 units thick, crown of two round lobes x 19.5 to 80.5 meeting in a dip under the cross, collar y 50.5 to 57.5 |
| Queen | top ball y 3.8, crown of five points with balls, the outer two fanned out to x 13.5 and 86.5 and lower (y 22.5), collar y 50.5 to 57.5 |
| Rook | top y 14, three merlons x 27 to 73 with two gaps 6 wide and 7 deep, a lip that steps in, a slightly concave body |
| Bishop | top of ball y 4.9, mitre x 33.5 to 66.5 with a curved slit from the upper right towards the centre, collar y 51.5 to 58 |
| Knight | the leader's drawing: ear tip y 6, x 7 to 77.9 (muzzle to back), faces left: one pricked ear, a long convex back from the poll to the ring, a straight face to a rounded muzzle, the jaw line rising from the chin to a sharp notch, the front of the neck sweeping down from the notch to the ring (x 28.5 to 72 at y 75), a round eye. One part; the shadow band runs down the back only, not under the jaw |
| Pawn | top y 20, round head x 38.5 to 61.5, collar y 44 to 51 |

Every piece uses the same base, so the base height and width are the same across the set. Heights: pawn 69.5 units, rook 75.5, bishop 84.6, knight 83.5, queen 85.7, king 86.5.

## Light and outline

- One light source from the upper left. The shadow band is 6 to 11 units wide on large parts (crown, mitre, body, base) and the knight, and 2.5 to 3.5 units on small ones (balls, cross). On the knight the base colour is laid with the jaw notch filled in, so no band appears under the jaw.
- Outline: 3 units (3% of the square), round joins, the same on every part and every piece. That is about 2.9 px at 96 px, 1.4 px at 48 px and 1 px at 32 px, so pieces read on light and dark squares.

## Palette

| Role | White pieces | Black pieces |
|---|---|---|
| Base fill | `#f8f7f4` | `#5a5754` |
| Shadow band | `#d2cec7` | `#43403d` |
| Outline | `#302d2a` | `#23201e` |
| Inner details (bishop slit, knight eye) | `#302d2a` | `#ebe8e3` |
| Knight eye pupil | none (solid eye, as in the drawing) | `#23201e` |

White is a near-white with a cool grey shadow, black a mid charcoal grey, never pure black.

## Ids

Every id in a file starts with `chss-` and the file name, for example `chss-wK-3` (part) and `chss-wK-3c` (its clip path), so the SVGs can be inlined together in one page without clashes.

## Styles

All three classic styles use the same shapes, plinth and details, built from one geometry.

| Style | Folder | Class | CSS | Look |
|---|---|---|---|---|
| CHSS classic | `public/pieces/chss/` | `pieces-chss-classic` | `src/ui/pieces-chss-classic.css` | flat fill with a grey shadow band, 3 unit outline |
| CHSS Flat | `public/pieces/chss-flat/` | `pieces-chss-flat` | `src/ui/pieces-chss-flat.css` | one flat fill per colour (white `#f3f1ec`, black `#4f4c49`), no shading, 3 unit outline `#302d2a` / `#1c1a18` |
| CHSS Outline | `public/pieces/chss-outline/` | `pieces-chss-outline` | `src/ui/pieces-chss-outline.css` | bold 4.5 unit outline; white is a light fill `#fffefb` with outline `#231f1c`; black is a dark fill `#383532` with outline `#161412`, and its inner part lines are drawn light (`#ece8e2`, 1.5 units) so the parts stay readable |

No style uses gradients or filters. Flat files are at most 1.8 KB, Outline files at most 4.4 KB. The only ids are in the black Outline files, prefixed `chss-outline-` and the file name.

# Switching sets

The four CHSS stylesheets are imported in `src/main.ts` after chessground's cburnett CSS, in the order CHSS modern, CHSS classic, Flat, Outline. Their rules only apply under their class:

```css
.pieces-chss-modern .cg-wrap piece.pawn.white { background-image: url('/pieces/chss-modern/wP.svg'); }
.pieces-chss-classic .cg-wrap piece.pawn.white { background-image: url('/pieces/chss/wP.svg'); }
.pieces-chss-flat .cg-wrap piece.pawn.white { background-image: url('/pieces/chss-flat/wP.svg'); }
.pieces-chss-outline .cg-wrap piece.pawn.white { background-image: url('/pieces/chss-outline/wP.svg'); }
```

- The app puts exactly one `pieces-<id>` class on the board column and the Setup pane (`index.html` starts with `pieces-chss-modern`, the default). If two are present, the one imported later wins.
- Remove all of them to go back to cburnett.
- The rules cover every `<piece>` inside a `.cg-wrap`: the board, the dragged piece and its ghost, the promotion picker (`.promo-box.cg-wrap`) and the Setup palette (`.palette .pc.cg-wrap`).
- The URLs are root-relative public paths, the Vite convention for files in `public/`. Vite adds the base (`/chss/`) when it processes the CSS, in dev and in the build, so the served URL is `/chss/pieces/chss-modern/wP.svg`.
- The service worker precaches the files with the rest of the build.

# Editing the sets

Change the classic shapes or colours in `scripts/build-pieces.mjs`, or the modern geometry in `scripts/pieces-modern.json` (its palette and outline are in `build-pieces.mjs`), then run:

```bash
node scripts/build-pieces.mjs
```

It rewrites the 48 SVGs (12 for CHSS modern, 12 for each classic style) and prints their sizes. Check the result on `preview.html` at 96, 48 and 32 px.
