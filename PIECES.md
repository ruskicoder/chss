# CHSS piece set

The CHSS set is a shaded vector set drawn for CHSS. Files: `public/pieces/chss/{w,b}{K,Q,R,B,N,P}.svg`, mapped to chessground by `src/ui/pieces-chss.css`. A preview page with every piece on both boards is at `public/pieces/chss/preview.html` (in the app: `/chss/pieces/chss/preview.html`; add `?style=chss-flat` or `?style=chss-outline` for the other styles).

The same shapes also come in two more styles, CHSS Flat and CHSS Outline (see Styles below).

## Licence and origin

The design follows the leader's own reference drawing of a full set on the green board: its proportions, silhouettes, the knight, the curved bishop slit, the five-ball queen crown, the two-lobed king crown with its cross, the grey shading and the dark outline. The shapes were redrawn as vector coordinates in `scripts/build-pieces.mjs` from that drawing. The knight was redrawn later after the leader's own drawing of a knight: its gesture (one pricked ear, the head angled down and forward, one long convex back curve with a mane band inside it, a notch under the jaw) was redesigned as a slimmer, lighter horse with new anchor points. No other set was traced or copied. The set is released under the repository's licence, GPL-3.0 (see `LICENSE`).

## Look

- Clean, rounded Staunton shapes with a dark outline and flat colour.
- One grey shadow band along the right side of every part, following its contour: each part is filled with the shadow grey, then covered with its base colour shifted left and clipped to the part. Light comes from the upper left.
- Each piece is a stack of parts drawn back to front: base slab, base ring, body, collar, head.
- No filters, gradients, raster images or external references. Each file is 2.0 to 4.6 KB (the knight is the largest).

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
| Knight | ear tips y 4 (near) and 5 (far), x 12.3 to 70.9 (muzzle to mane), faces left: a slim neck that leans forward in one line of action from the middle of the ring to the ear tips, a narrow head angled down with a long tapered muzzle and a small mouth, a throat notch cut in under the jaw so the head reads as lifted, a chest that narrows into the ring (x 41.6 to 62.4 at y 75), a slim mane band along the convex back curve with five swept-back locks, tapering into the ring; details: inner ear, almond eye, nostril, mouth line, one cheek line. Filled area above the ring 2313 square units (the previous knight 3417), widest 57.5 units (previous 69.1) |
| Pawn | top y 20, round head x 38.5 to 61.5, collar y 44 to 51 |

Every piece uses the same base, so the base height and width are the same across the set. Heights: pawn 69.5 units, rook 75.5, bishop 84.6, knight 85.5, queen 85.7, king 86.5.

## Light and outline

- One light source from the upper left. The shadow band is 6 to 11 units wide on large parts (crown, mitre, body, base), 7 on the knight's head and neck and 4.5 on its mane, and 2.5 to 3.5 units on small ones (balls, cross, the knight's far ear).
- Outline: 3 units (3% of the square), round joins, the same on every part and every piece. That is about 2.9 px at 96 px, 1.4 px at 48 px and 1 px at 32 px, so pieces read on light and dark squares.

## Palette

| Role | White pieces | Black pieces |
|---|---|---|
| Base fill | `#f8f7f4` | `#5a5754` |
| Shadow band | `#d2cec7` | `#43403d` |
| Outline | `#302d2a` | `#23201e` |
| Inner details (bishop slit, knight inner ear, cheek line, mouth line, eye, nostril) | `#302d2a` | `#ebe8e3` |
| Knight eye catchlight or pupil | `#ffffff` catchlight | `#23201e` pupil |

White is a near-white with a cool grey shadow, black a mid charcoal grey, never pure black.

## Ids

Every id in a file starts with `chss-` and the file name, for example `chss-wK-3` (part) and `chss-wK-3c` (its clip path), so the SVGs can be inlined together in one page without clashes.

## Styles

All three styles use the same shapes, plinth and details, built from one geometry.

| Style | Folder | Class | CSS | Look |
|---|---|---|---|---|
| CHSS | `public/pieces/chss/` | `pieces-chss` | `src/ui/pieces-chss.css` | flat fill with a grey shadow band, 3 unit outline |
| CHSS Flat | `public/pieces/chss-flat/` | `pieces-chss-flat` | `src/ui/pieces-chss-flat.css` | one flat fill per colour (white `#f3f1ec`, black `#4f4c49`), no shading, 3 unit outline `#302d2a` / `#1c1a18` |
| CHSS Outline | `public/pieces/chss-outline/` | `pieces-chss-outline` | `src/ui/pieces-chss-outline.css` | bold 4.5 unit outline; white is a light fill `#fffefb` with outline `#231f1c`; black is a dark fill `#383532` with outline `#161412`, and its inner part lines are drawn light (`#ece8e2`, 1.5 units) so the parts stay readable |

No style uses gradients or filters. Flat files are at most 1.1 KB except the knight (3.2 KB), Outline files at most 4.5 KB. The only ids are in the black Outline files, prefixed `chss-outline-` and the file name.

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
