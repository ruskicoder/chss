// Which build this is, fixed at build time by vite.config.mts (see the
// `define` there). Each value is a literal in the bundle, so code for the
// other builds is dropped, and the offline app has no remote address at all.
//
//   web      the site on GitHub Pages: service worker, Maia downloaded from the site,
//            Stockfish and Maia in WebAssembly workers
//   offline  the Android app with everything inside: Maia is a file of the app,
//            nothing is downloaded, the app has no internet permission
//   lite     the Android app without the Maia model: it is downloaded from the
//            site on first use and kept in app storage
// Both Android apps run Stockfish and Maia natively (src/engine/native.ts).

export type Flavour = 'web' | 'offline' | 'lite';

declare const __CHSS_FLAVOUR__: Flavour;
declare const __CHSS_MAIA_REMOTE__: string;
declare const __CHSS_ORT_VERSION__: string;
declare const __CHSS_ORT_FILES__: readonly { name: string; bytes: number }[];

export const FLAVOUR: Flavour = __CHSS_FLAVOUR__;

/** Lite only: the site the Maia model and ONNX Runtime are downloaded from (ends in '/'); '' otherwise. */
export const MAIA_REMOTE_BASE: string = __CHSS_MAIA_REMOTE__;

/** ONNX Runtime files to download from MAIA_REMOTE_BASE + 'ort/': none in any build now (kept for the worker's protocol). */
export const ORT_FILES: readonly { name: string; bytes: number }[] = __CHSS_ORT_FILES__;

/** Names the ONNX Runtime files above, so a saved copy of other files is replaced ('' in every build). */
export const ORT_VERSION: string = __CHSS_ORT_VERSION__;
