// Own inscriptional capitals, generated from centre lines: narrow, flared, V-cut and weathered. Cap height 100, y down, baseline 100.
type P = [number, number];

// smooth 2D value noise in -1..1: the same field moves outline, ridge and facets, so the erosion agrees everywhere
const hash = (x: number, y: number) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 2147483648 - 1; };
function noise(x: number, y: number) {
  const X = Math.floor(x), Y = Math.floor(y), s = (t: number) => t * t * (3 - 2 * t), u = s(x - X), v = s(y - Y);
  return (hash(X, Y) * (1 - u) + hash(X + 1, Y) * u) * (1 - v) + (hash(X, Y + 1) * (1 - u) + hash(X + 1, Y + 1) * u) * v;
}
/** x offset of the letter inside the word keeps repeated letters different from each other */
function worn([x, y]: P, ox: number, low = 100.4): P {
  const X = x + ox * 3.7, patch = Math.max(0, noise(X / 13, y / 13 + 40) - .1), a = .10 + 1.1 * patch * patch, bite = Math.max(0, noise(X / 1.7 + 9, y / 1.7) - .62) * 1.9;
  return [x + a * (noise(X / 1.9, y / 1.9) + .4 * noise(X / 6, y / 6 + 9)) + bite * (hash(Math.round(X / 4), Math.round(y / 4)) > 0 ? 1 : -1) * .9, Math.max(-.4, Math.min(low, y + a * .7 * noise(X / 1.9 + 50, y / 1.9)))];
}

/** One chisel stroke along a centre line. w = widths at parameter 0..1, f0/f1 = flare at the ends, fl = flare length */
interface Stroke { c: (t: number) => P; w: (t: number) => number; f0: number; f1: number; fl?: number; /** how far below the baseline it may reach */ low?: number }
const line = (a: P, b: P, w: number, f0 = .85, f1 = .85, fl = 10, w1 = w): Stroke => ({ c: t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], w: t => w + (w1 - w) * t, f0, f1, fl });
const THICK = 7.2, THIN = 3.2, HAIR = 2.3;
const stem = (x: number, w = THICK, y0 = 0, y1 = 100) => line([x, y0], [x, y1], w);
const arm = (y: number, x1: number, w = HAIR) => line([0, y], [x1, y], w, 0, 2.7, 4.6);
const arc = (cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, f0: number, f1: number): Stroke => ({
  c: t => { const a = (a0 + (a1 - a0) * t) * Math.PI / 180; return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]; },
  w: t => { const a = (a0 + (a1 - a0) * t) * Math.PI / 180; return HAIR + (THICK + .8 - HAIR) * Math.pow(Math.abs(Math.cos(a)), 1.5); }, f0, f1, fl: 5 });
const cup: Stroke = { c: t => { // U: stem, bowl, stem in one breath
    const L = 66, B = 62, s = t * (2 * L + B); if (s < L) return [0, s]; if (s > L + B) return [38, L - (s - L - B)];
    const a = Math.PI * (1 - (s - L) / B); return [19 + 19 * Math.cos(a), L + 32.5 * Math.sin(a)]; },
  w: t => t < .34 ? THICK : t > .62 ? THIN + .5 : THICK + (THIN + .5 - THICK) * Math.sin((t - .34) / .28 * Math.PI / 2), f0: .85, f1: 1.5, fl: 10 };

/** S: two bowls and a diagonal back, one Catmull-Rom line. The lower bowl is wider and hangs a little to the left, as cut capitals do */
const SP: P[] = [[34, -4], [28.6, 9.5], [22.5, 3.2], [14.5, 1.2], [5.4, 7.2], [2.4, 21], [6.8, 35.5], [16, 47.5], [25.4, 60], [29.6, 76], [26, 91.5], [15.8, 98.8], [6.6, 96.2], [.4, 86], [-6, 72]];
const spine = (t: number): P => { const n = SP.length - 3, k = Math.min(n - 1e-6, Math.max(0, t * n)), i = Math.floor(k), f = k - i, h = (j: 0 | 1) => { const a = SP[i][j], b = SP[i + 1][j], c = SP[i + 2][j], d = SP[i + 3][j]; return .5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (3 * b - a - 3 * c + d) * f * f * f); }; return [h(0), h(1)]; };
/** Q: the tail leaves the bowl like a drawn blade and sweeps under the next letter */
const tail = (t: number): P => { const u = 1 - t, b = (a: number, c: number, d: number, e: number) => u * u * u * a + 3 * u * u * t * c + 3 * u * t * t * d + t * t * t * e; return [b(17, 34, 44, 82), b(77, 88, 121, 113)]; };
const G: Record<string, { w: number; l?: number; r?: number; s: Stroke[] }> = {
  I: { w: 0, s: [stem(0)] },
  N: { w: 40, s: [stem(0, THIN), stem(40, THIN), line([.2, -2], [40.2, 102], THICK + .4, .1, -.25, 7)] },
  U: { w: 38, s: [cup] },
  K: { w: 35, r: -4, s: [line([2.5, 58], [34.6, -3], THIN, -.5, 1.3, 9), line([10.5, 44], [39.5, 102.5], THICK, -.2, .5, 11), stem(0)] },
  E: { w: 27, r: -3, s: [arm(1.6, 26), arm(47, 21), arm(98.4, 28.5), stem(0)] },
  F: { w: 26, r: -4, s: [arm(1.6, 27), arm(48, 21), stem(0)] },
  L: { w: 27, r: -6, s: [arm(98.4, 28), stem(0)] },
  A: { w: 42, l: -5, r: -5, s: [line([7, 66], [34, 66], HAIR, 0, 0), line([20.5, 1], [.4, 103], THIN, 0, 1.3, 9), line([19.3, -2], [41.6, 103], THICK, -.1, .6, 11)] },
  Æ: { w: 57, l: -5, r: -3, s: [line([8.5, 66], [31, 66], HAIR, 0, 0), line([30, 0], [.4, 103], THIN, 0, 1.3, 9), ...([[1.6, 56], [47, 50], [98.4, 58.5]] as P[]).map(([y, x]) => line([31, y], [x, y], HAIR, 0, 2.7, 4.6)), stem(31)] },
  V: { w: 42, l: -5, r: -5, s: [line([41.6, -3], [21.5, 99], THIN, 1.3, 0, 9), line([.4, -3], [22.5, 102], THICK, .6, -.1, 11)] },
  G: { w: 39, l: -1, s: [arc(22, 50, 22.5, 50.2, -46, -314, 1.1, 0), line([38.4, 56], [38.4, 90], THICK - 1, .85, -.1, 9)] },
  S: { w: 30, l: 1, s: [{ c: t => spine(t), w: t => HAIR + .5 + (THICK + 1.4 - HAIR) * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, (t - .20) / .60))), 1.35), f0: 1.9, f1: 1.9, fl: 5 }] },
  H: { w: 38, s: [line([0, 48.5], [38, 48.5], HAIR, 0, 0), stem(0), stem(38, THICK - .6)] },
  Q: { w: 46, l: -1, r: 1, s: [{ c: tail, w: t => t < .5 ? THIN + (THICK + .6 - THIN) * Math.sin(t * Math.PI) : HAIR * .7 + (THICK + .6 - HAIR * .7) * Math.pow(Math.max(0, Math.sin(t * Math.PI)), 1.3), f0: .1, f1: .2, fl: 5, low: 130 }, arc(23, 50, 23, 50.4, -90, 90, 0, 0), arc(23, 50, 23, 50.4, 90, 270, 0, 0)] },
  D: { w: 39, r: -1, s: [arc(7, 50, 32.5, 48.6, -96, 96, 0, 0), stem(0)] },
};

const fmt = (p: P) => p[0].toFixed(2) + ' ' + p[1].toFixed(2);
const poly = (a: P[]) => 'M' + a.map(fmt).join('L') + 'Z';
function area(a: P[]) { let s = 0; for (let i = 0; i < a.length; i++) { const p = a[i], q = a[(i + 1) % a.length]; s += p[0] * q[1] - q[0] * p[1]; } return s; }

function cut(s: Stroke, ox: number) {
  let len = 0, q = s.c(0); for (let i = 1; i <= 40; i++) { const p = s.c(i / 40); len += Math.hypot(p[0] - q[0], p[1] - q[1]); q = p; }
  const n = Math.max(8, Math.round(len / 1.1)), fl = s.fl ?? 8, L: P[] = [], R: P[] = [], C: P[] = [], side: boolean[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, p = s.c(t), a = s.c(Math.max(0, t - .004)), b = s.c(Math.min(1, t + .004)), d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = (b[1] - a[1]) / d, ny = -(b[0] - a[0]) / d;
    const h = s.w(t) / 2 * (1 + s.f0 * Math.exp(-t * len / fl * 1.6) + s.f1 * Math.exp(-(1 - t) * len / fl * 1.6));
    L.push(worn([p[0] + nx * h, p[1] + ny * h], ox, s.low)); R.push(worn([p[0] - nx * h, p[1] - ny * h], ox, s.low)); C.push([p[0], Math.max(0, Math.min(s.low ?? 100, p[1]))]);
    side.push(nx * .9 + ny * .45 > 0); // which wall of the cut lies in shade
  }
  const o = [...L, ...R.slice().reverse()]; if (area(o) < 0) o.reverse();
  let facet = ''; // shaded wall of the V-cut, dying out toward the ends so that joints stay clean
  for (let i = 0; i < n;) { let j = i; while (j < n && side[j + 1] === side[i]) j++; const e = Math.min(n, j), W = side[i] ? L : R; if (e > i) facet += poly([...W.slice(i, e + 1), ...C.slice(i, e + 1).reverse()]); i = j + 1; }
  return { o: poly(o), facet };
}

export interface Letter { x: number; w: number; face: string; shade: string }
export interface Word { letters: Letter[]; width: number }
/** null when the text needs a letter this alphabet does not have (callers then fall back to the font) */
export function word(text: string, gap = 27): Word | null {
  const letters: Letter[] = []; let x = 0;
  for (const ch of text) {
    if (ch === ' ') { x += gap * 1.25; continue; }
    const g = G[ch]; if (!g) return null;
    x += g.l ?? 0; const cs = g.s.map(s => cut(s, x));
    letters.push({ x, w: g.w, face: cs.map(c => c.o).join(''), shade: cs.map(c => c.facet).join('') });
    x += g.w + (g.r ?? 0) + gap;
  }
  return { letters, width: x - gap };
}

/** tile of old iron: rust bloom, pits and long scratches, dark on transparent. Drawn once, used as an SVG pattern over the letters */
export function ironTile(size = 384): string {
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d')!, im = g.createImageData(size, size), d = im.data;
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i += 4) {
    const n = .5 * noise(x / 46, y / 46) + .3 * noise(x / 17 + 7, y / 17) + .2 * noise(x / 6, y / 6 + 3), pit = noise(x / 3.1, y / 3.1 + 20) - .52 + n * .5, scr = noise(x / 1.6, y / 60 + 80) - .66;
    const a = Math.max(0, n + .1) * .62 + Math.max(0, pit) * 1.25 + Math.max(0, scr) * 1.2 + (hash(x, y) + 1) * .035;
    d[i] = 44; d[i + 1] = 28; d[i + 2] = 17; d[i + 3] = Math.min(215, a * 255);
  }
  g.putImageData(im, 0, 0); return c.toDataURL();
}
