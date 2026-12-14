// The small name tag drawn with the rank-1 hint arrow (chessground customSvg: viewBox
// 0 0 100 100 is one square; the tag may run past the square, see .cg-custom-svgs in style.css).

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function patternTagSvg(text: string): string {
  const t = text.length > 24 ? text.slice(0, 23) + '…' : text;
  const fs = 17;
  const w = Math.round(t.length * fs * 0.56 + 14);
  const x = 50 - w / 2;
  return (
    `<g class="ptag-svg"><rect x="${x}" y="72" width="${w}" height="26" rx="13" fill="rgba(20,20,20,.82)" stroke="#fff" stroke-width="1.5"/>` +
    `<text x="50" y="90" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="700" font-size="${fs}" fill="#fff">${esc(t)}</text></g>`
  );
}
