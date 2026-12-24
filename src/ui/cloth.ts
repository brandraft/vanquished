// The standard's torn cloth as a line drawing. Unit: cloth width 100, height 160, origin = middle of the yard. Wind blows toward +x.
const TEAR = Array.from({ length: 41 }, (_, i) => { const r = (k: number) => { const s = Math.sin((i + 1) * k) * 43758.5; return s - Math.floor(s); };
  const u = i / 40; let l = .80 + .17 * Math.sin(u * 9 + .6) * .6 + (r(12.99) - .5) * .13; if (i === 9 || i === 10) l -= .3; if (i === 22) l -= .46; if (i === 21 || i === 23) l -= .16; if (i === 33) l -= .24; if (i > 36) l -= (i - 36) * .055; return l; });
const pt = (u: number, v: number, t: number, wind: number) => {
  const s = v * v * .5 + v * .3, ph = v * 4.6 - t * 1.5;
  const x = (u - .5) * 100 * (1 - .10 * v) + wind * s * 74 + (Math.sin(ph + u * 2.6) * 7 + Math.sin(ph * 2.1 + u * 5) * 2.2) * v;
  const y = v * 160 - wind * wind * s * 14 + Math.sin(ph * 1.2 + u * 5.2) * 4 * v + Math.sin(u * Math.PI * 5) * 1.6 * (1 - v);
  return x.toFixed(1) + ' ' + y.toFixed(1);
};
const FOLDS: [number, number, number][] = [[.13, .04, .55], [.24, .02, .40], [.37, .05, .74], [.49, .02, .32], [.62, .04, .66], [.74, .02, .44], [.87, .05, .60]];
export function cloth(t: number, wind = .55): { edge: string; folds: string } {
  let e = 'M' + pt(0, 0, t, wind);
  for (let i = 1; i <= 10; i++) e += 'L' + pt(0, TEAR[0] * i / 10, t, wind);
  for (let i = 1; i <= 40; i++) e += 'L' + pt(i / 40, TEAR[i], t, wind);
  for (let i = 9; i >= 0; i--) e += 'L' + pt(1, TEAR[40] * i / 10, t, wind);
  for (let i = 7; i >= 0; i--) e += 'L' + pt(i / 8, 0, t, wind);
  let f = ''; for (const [u, a, b] of FOLDS) { f += 'M'; for (let i = 0; i <= 8; i++) f += (i ? 'L' : '') + pt(u, a + (b - a) * i / 8, t, wind); }
  return { edge: e + 'Z', folds: f };
}
