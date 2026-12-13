// Original flat avatar art, one per persona. Head and shoulders on a 64x64 canvas.
// No external files, no fonts, no text. Each one stays under 2 KB.

const open = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false">';

/** chess, calm: a hooded figure, face in shadow, two pale eyes. */
export const CHESS_CALM_SVG =
  open +
  '<rect width="64" height="64" rx="12" fill="#1c1b22"/>' +
  '<path d="M6 64c2-15 11-22 26-22s24 7 26 22z" fill="#2d2a36"/>' +
  '<path d="M32 6c-13 0-21 11-21 25 0 9 3 15 7 19h28c4-4 7-10 7-19C53 17 45 6 32 6z" fill="#3b3746"/>' +
  '<path d="M32 13c-9 0-14 8-14 18 0 7 2 12 5 15h18c3-3 5-8 5-15 0-10-5-18-14-18z" fill="#0d0c11"/>' +
  '<path d="M24 30q3-2 6 0M34 30q3-2 6 0" stroke="#d4cbb8" stroke-width="2.2" stroke-linecap="round" fill="none"/>' +
  '<path d="M28 39q4 2 8 0" stroke="#d4cbb8" stroke-width="1.2" stroke-linecap="round" fill="none" opacity=".55"/>' +
  '<path d="M32 46l-6 18h12z" fill="#1c1b22"/>' +
  '<circle cx="32" cy="55" r="2" fill="#d4cbb8"/>' +
  '</svg>';

/** chess, evil: the same hood, red stare and a wide grin. Used by chessMood(). */
export const CHESS_EVIL_SVG =
  open +
  '<rect width="64" height="64" rx="12" fill="#200e12"/>' +
  '<path d="M6 64c2-15 11-22 26-22s24 7 26 22z" fill="#2d1a20"/>' +
  '<path d="M32 6c-13 0-21 11-21 25 0 9 3 15 7 19h28c4-4 7-10 7-19C53 17 45 6 32 6z" fill="#3e2229"/>' +
  '<path d="M32 13c-9 0-14 8-14 18 0 7 2 12 5 15h18c3-3 5-8 5-15 0-10-5-18-14-18z" fill="#09070a"/>' +
  '<path d="M23 27l7 3-7 2zM41 27l-7 3 7 2z" fill="#ff4d4d"/>' +
  '<path d="M25 37q7 6 14 0q-7 3-14 0z" fill="#f2e6d8"/>' +
  '<path d="M28 38.5v1.6M32 39.2v1.8M36 38.5v1.6" stroke="#09070a" stroke-width=".8"/>' +
  '<path d="M32 46l-6 18h12z" fill="#200e12"/>' +
  '<circle cx="32" cy="55" r="2" fill="#ff4d4d"/>' +
  '</svg>';

/** Hype coach: backwards cap, open mouth, whistle on a cord. */
const RALLY =
  open +
  '<rect width="64" height="64" rx="12" fill="#3b2a1a"/>' +
  '<path d="M10 64c0-14 10-21 22-21s22 7 22 21z" fill="#f08a24"/>' +
  '<rect x="27" y="36" width="10" height="9" fill="#b9805a"/>' +
  '<circle cx="32" cy="27" r="13" fill="#d9a066"/>' +
  '<path d="M18 24c0-9 6-14 14-14s14 5 14 14z" fill="#2c6fbe"/>' +
  '<path d="M44 21h8a2.5 2.5 0 0 1 0 5h-8z" fill="#1f5291"/>' +
  '<path d="M24 23l5-1.5M35 21.5l5 1.5" stroke="#2a1d14" stroke-width="1.6" stroke-linecap="round"/>' +
  '<circle cx="27" cy="28" r="1.8" fill="#2a1d14"/><circle cx="37" cy="28" r="1.8" fill="#2a1d14"/>' +
  '<path d="M27 33q5 7 10 0z" fill="#7a1f1f"/>' +
  '<path d="M24 45q8 9 16 0" stroke="#fff" stroke-width="1.5" fill="none"/>' +
  '<rect x="29" y="51" width="7" height="4" rx="1.5" fill="#d8d8d8"/>' +
  '</svg>';

/** Speed demon: swept spiky hair, dark shades, lightning bolt jacket. */
const FLICK =
  open +
  '<rect width="64" height="64" rx="12" fill="#13303a"/>' +
  '<path d="M10 64c0-14 10-21 22-21s22 7 22 21z" fill="#3fc1e8"/>' +
  '<path d="M24 43l8 8 8-8z" fill="#0f2a33"/>' +
  '<path d="M33 49l-5 7h4l-2 6 6-8h-4l2-5z" fill="#ffd84a"/>' +
  '<rect x="27" y="35" width="10" height="9" fill="#d7a983"/>' +
  '<circle cx="32" cy="26" r="13" fill="#f1c9a5"/>' +
  '<path d="M18 25c-1-10 6-16 15-15l4-5 1 5 7-3-2 6 7 1-6 4c1 3 1 5 0 7-3-4-9-6-14-6s-9 2-12 6z" fill="#1b1b1b"/>' +
  '<rect x="20" y="25" width="24" height="6" rx="3" fill="#111"/>' +
  '<path d="M23 26.5h5" stroke="#5fd8ff" stroke-width="1" stroke-linecap="round"/>' +
  '<path d="M28 35q5 2 9-1" stroke="#5a3a2a" stroke-width="1.6" stroke-linecap="round" fill="none"/>' +
  '</svg>';

/** Challenge host: tall top hat, big grin, bow tie, confetti. */
const CONFETTI =
  open +
  '<rect width="64" height="64" rx="12" fill="#3a1530"/>' +
  '<rect x="8" y="10" width="3" height="5" fill="#ffd84a" transform="rotate(20 9 12)"/>' +
  '<rect x="52" y="14" width="3" height="5" fill="#5fd8ff" transform="rotate(-25 53 16)"/>' +
  '<rect x="54" y="38" width="3" height="5" fill="#9fe870" transform="rotate(35 55 40)"/>' +
  '<circle cx="10" cy="40" r="1.8" fill="#ff8ac6"/>' +
  '<path d="M10 64c0-14 10-21 22-21s22 7 22 21z" fill="#f06bb4"/>' +
  '<path d="M26 47l6 3 6-3v6l-6-3-6 3z" fill="#ffd84a"/>' +
  '<rect x="27" y="36" width="10" height="9" fill="#6e4220"/>' +
  '<circle cx="32" cy="29" r="12" fill="#8d5524"/>' +
  '<rect x="21" y="5" width="22" height="15" rx="1" fill="#141014"/>' +
  '<rect x="21" y="15" width="22" height="3" fill="#f06bb4"/>' +
  '<rect x="16" y="19" width="32" height="3" rx="1.5" fill="#141014"/>' +
  '<circle cx="27" cy="27" r="1.7" fill="#1a0f0a"/><circle cx="37" cy="27" r="1.7" fill="#1a0f0a"/>' +
  '<path d="M25 32h14q-1 7-7 7t-7-7z" fill="#fff"/>' +
  '</svg>';

/** Grumpy club veteran: flat cap, round glasses, big grey moustache, cardigan. */
const BERTRAM =
  open +
  '<rect width="64" height="64" rx="12" fill="#2e261c"/>' +
  '<path d="M10 64c0-14 10-21 22-21s22 7 22 21z" fill="#c9a273"/>' +
  '<path d="M26 43l6 9 6-9z" fill="#f2efe8"/>' +
  '<path d="M31 47h2l1 8-2 3-2-3z" fill="#7a2f2f"/>' +
  '<rect x="27" y="36" width="10" height="8" fill="#d6a37e"/>' +
  '<circle cx="32" cy="28" r="13" fill="#e8b892"/>' +
  '<path d="M17 23c1-8 7-12 15-12s14 3 16 9l6 2c-1 3-4 3-8 3H17z" fill="#6b5233"/>' +
  '<path d="M23 25h6M35 25h6" stroke="#cfcfcf" stroke-width="1.6" stroke-linecap="round"/>' +
  '<circle cx="27" cy="29" r="3.6" stroke="#2b2b2b" stroke-width="1.2" fill="none"/>' +
  '<circle cx="37" cy="29" r="3.6" stroke="#2b2b2b" stroke-width="1.2" fill="none"/>' +
  '<path d="M30.6 29h2.8" stroke="#2b2b2b" stroke-width="1.2"/>' +
  '<circle cx="27" cy="29" r="1.1" fill="#2b2b2b"/><circle cx="37" cy="29" r="1.1" fill="#2b2b2b"/>' +
  '<path d="M24 36q4-4 8-1q4-3 8 1q-4 2-8 0q-4 2-8 0z" fill="#d9d9d9"/>' +
  '</svg>';

/** Calm sensei: top bun, closed eyes, wrapped robe. */
const JUNIPER =
  open +
  '<rect width="64" height="64" rx="12" fill="#24203a"/>' +
  '<path d="M10 64c0-14 10-21 22-21s22 7 22 21z" fill="#a593e0"/>' +
  '<path d="M23 44l9 20 9-20-3-1-6 13-6-13z" fill="#e9e4fb"/>' +
  '<rect x="27" y="36" width="10" height="8" fill="#a86e35"/>' +
  '<circle cx="32" cy="28" r="12.5" fill="#c68642"/>' +
  '<circle cx="32" cy="9" r="5.5" fill="#1d1a22"/>' +
  '<rect x="29" y="13" width="6" height="2.5" rx="1" fill="#a593e0"/>' +
  '<path d="M19.5 27c0-8 5-12 12.5-12s12.5 4 12.5 12c-3-4-8-6-12.5-6s-9.5 2-12.5 6z" fill="#1d1a22"/>' +
  '<path d="M24.5 29q2.5 2 5 0M34.5 29q2.5 2 5 0" stroke="#3a2412" stroke-width="1.5" stroke-linecap="round" fill="none"/>' +
  '<path d="M29 35q3 2 6 0" stroke="#3a2412" stroke-width="1.4" stroke-linecap="round" fill="none"/>' +
  '</svg>';

/** Park hustler: beanie with a pompom, striped scarf, sly half smile. */
const PAT =
  open +
  '<rect width="64" height="64" rx="12" fill="#2a2614"/>' +
  '<path d="M10 64c0-14 10-21 22-21s22 7 22 21z" fill="#4d5b3c"/>' +
  '<path d="M19 43q13 6 26 0v6q-13 6-26 0z" fill="#e6b422"/>' +
  '<path d="M25 45v6M32 46v6M39 45v6" stroke="#9c3b2a" stroke-width="2"/>' +
  '<rect x="27" y="35" width="10" height="8" fill="#8a5533"/>' +
  '<circle cx="32" cy="28" r="12.5" fill="#a0663f"/>' +
  '<path d="M23 32q9 9 18 0v4q-9 6-18 0z" fill="#5a3820" opacity=".45"/>' +
  '<path d="M19 24c0-9 6-14 13-14s13 5 13 14z" fill="#e6b422"/>' +
  '<rect x="18" y="21" width="28" height="5" rx="2" fill="#c99a14"/>' +
  '<circle cx="32" cy="8" r="4" fill="#f4f0e6"/>' +
  '<path d="M24 28.5l5-1M35 27l5-2" stroke="#2a1a10" stroke-width="1.5" stroke-linecap="round"/>' +
  '<circle cx="27" cy="31" r="1.6" fill="#2a1a10"/><circle cx="37" cy="31" r="1.6" fill="#2a1a10"/>' +
  '<path d="M28 36q5 1 9-2" stroke="#2a1a10" stroke-width="1.5" stroke-linecap="round" fill="none"/>' +
  '</svg>';

/** The Machine: boxy steel head, antenna with a light, visor with a scan line. */
const MACHINE =
  open +
  '<rect width="64" height="64" rx="12" fill="#1a2128"/>' +
  '<path d="M8 64v-12q0-8 8-8h32q8 0 8 8v12z" fill="#5c6b78"/>' +
  '<rect x="27" y="38" width="10" height="7" fill="#46525d"/>' +
  '<circle cx="18" cy="54" r="1.6" fill="#8fa3b5"/><circle cx="46" cy="54" r="1.6" fill="#8fa3b5"/>' +
  '<path d="M32 13V5" stroke="#8fa3b5" stroke-width="2"/>' +
  '<circle cx="32" cy="5" r="3" fill="#ff5a4f"/>' +
  '<rect x="16" y="13" width="32" height="26" rx="5" fill="#8fa3b5"/>' +
  '<rect x="20" y="19" width="24" height="8" rx="2" fill="#101418"/>' +
  '<path d="M23 23h18" stroke="#9fe870" stroke-width="2" stroke-linecap="round"/>' +
  '<path d="M25 32h14M25 35h14" stroke="#46525d" stroke-width="1.6"/>' +
  '<rect x="13" y="22" width="3" height="8" rx="1" fill="#5c6b78"/><rect x="48" y="22" width="3" height="8" rx="1" fill="#5c6b78"/>' +
  '</svg>';

/** Avatar per persona id. The chess entry is its calm face. */
export const AVATARS: Record<string, string> = {
  chess: CHESS_CALM_SVG,
  'coach-rally': RALLY,
  flick: FLICK,
  'captain-confetti': CONFETTI,
  'old-bertram': BERTRAM,
  'sensei-juniper': JUNIPER,
  'park-bench-pat': PAT,
  'the-machine': MACHINE,
};
