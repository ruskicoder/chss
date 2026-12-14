// Avatar markup for a bot: its picture from bots/avatars/ (made into WebP sizes by the build),
// or, until it has one, a plain placeholder with its initial on its accent colour.
import type { ChessMood } from './chessChar';
import type { AvatarImage, Persona } from './types';

export interface AvatarView {
  /** Static markup for the avatar box. */
  html: string;
  /** chess is evil and has no evil picture: the box gets the red tint and glow. */
  tint: boolean;
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/** The placeholder letter: the first character of the name, upper case. */
export function initialOf(name: string): string {
  return (Array.from(name.trim())[0] ?? '?').toLocaleUpperCase();
}

/** The placeholder: the bot's initial on its accent colour (the box's --pc-color), no illustration. */
export function placeholderHtml(p: Pick<Persona, 'name'>): string {
  return `<span class="pc-ph">${esc(initialOf(p.name))}</span>`;
}

/** An img of every generated size. The largest box is 44 CSS px, so 64 at 1x, 128 at 2x, 256 at 3x. */
export function imageHtml(img: AvatarImage): string {
  return `<img class="pc-av-img" src="${esc(img.src)}" srcset="${esc(img.srcset)}" sizes="44px" alt="" draggable="false">`;
}

/**
 * The avatar for a mood. Evil uses avatarEvil when the bot has one, else the calm picture
 * (or the placeholder) with the red tint and glow. Calm and uneasy share the calm picture.
 */
export function avatarView(p: Persona, mood: ChessMood = 'calm'): AvatarView {
  if (mood === 'evil' && p.avatarEvil) return { html: imageHtml(p.avatarEvil), tint: false };
  return { html: p.avatar ? imageHtml(p.avatar) : placeholderHtml(p), tint: mood === 'evil' };
}

/** "Bot pictures: chess by A; Flick by B." for bots with credits, or '' when none has one. */
export function creditsLine(personas: Persona[]): string {
  const parts = personas.filter((p) => p.credits.trim()).map((p) => `${p.name} by ${p.credits.trim()}`);
  return parts.length ? `Bot pictures: ${parts.join('; ')}.` : '';
}
