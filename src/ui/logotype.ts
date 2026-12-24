// The original 384px tile from letters.ironTile, baked once to avoid
// millions of noise samples on every cold start.
import iron from './iron.png';
import { word } from './letters.ts';

let markup = '';
export function logotype() {
  if (markup) return markup;
  const w = word('VANQUISHED', 27)!, pole = w.letters[5].x, W = Math.ceil(w.width);
  return markup = `<svg class="logo" viewBox="-8 -76 ${W + 16} 206" role="img" aria-label="VANQUISHED"><defs><pattern id="t-iron" width="96" height="96" patternUnits="userSpaceOnUse"><image href="${iron}" width="96" height="96"/></pattern><linearGradient id="t-dusk" x1="0" y1="0" x2="0" y2="1"><stop offset=".35" stop-color="#1a120b" stop-opacity="0"/><stop offset="1" stop-color="#1a120b" stop-opacity=".5"/></linearGradient></defs>
<g transform="translate(${pole} 0)"><path class="po" d="M-1.300-34H1.300V-4H-1.300ZM-1 104H1V116L0 126-1 116Z"/><path class="po" d="M0-72Q6-55 4.800-47.500L1.500-39V-33H-1.500V-39L-4.800-47.500Q-6-55 0-72Z"/></g>
<g class="face">${w.letters.map(l => `<path transform="translate(${l.x} 0)" d="${l.face}"/>`).join('')}</g><g class="shade">${w.letters.map(l => `<path transform="translate(${l.x} 0)" d="${l.shade}"/>`).join('')}</g><g class="iron">${w.letters.map(l => `<path transform="translate(${l.x} 0)" d="${l.face}"/>`).join('')}</g><g class="dusk">${w.letters.map(l => `<path transform="translate(${l.x} 0)" d="${l.face}"/>`).join('')}</g></svg>`;
}

