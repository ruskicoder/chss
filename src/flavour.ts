// Which build this is, fixed at build time by vite.config.mts (see the
// `define` there). Each value is a literal in the bundle, so code for the
// other builds is dropped, and the offline app has no remote address at all.
//
//   web      the site on GitHub Pages: service worker, Maia downloaded from the site
//   offline  the Android app with everything inside: Maia is a file of the app,
//            nothing is downloaded, the app has no internet permission
//   lite     the Android app without Maia: the model and ONNX Runtime are
//            downloaded from the site on first use and kept in IndexedDB

export type Flavour = 'web' | 'offline' | 'lite';

declare const __CHSS_FLAVOUR__: Flavour;
declare const __CHSS_MAIA_REMOTE__: string;
declare const __CHSS_ORT_VERSION__: string;
declare const __CHSS_ORT_FILES__: readonly { name: string; bytes: number }[];

export const FLAVOUR: Flavour = __CHSS_FLAVOUR__;

/** Lite only: the site the Maia model and ONNX Runtime are downloaded from (ends in '/'); '' otherwise. */
export const MAIA_REMOTE_BASE: string = __CHSS_MAIA_REMOTE__;

/** Lite only: the ONNX Runtime files to download from MAIA_REMOTE_BASE + 'ort/', with their sizes. */
export const ORT_FILES: readonly { name: string; bytes: number }[] = __CHSS_ORT_FILES__;

/** Lite only: names the ONNX Runtime files above, so a saved copy of other files is replaced. */
export const ORT_VERSION: string = __CHSS_ORT_VERSION__;
