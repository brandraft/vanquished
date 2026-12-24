import type { Vec3 } from '../../core/types.ts';
import type { Move } from '../../core/moves.ts';
import { sampleRoot } from '../../rig/clip.ts';
export const DT = 1 / 60, TAU = Math.PI * 2, DEG = Math.PI / 180, EPS = 1e-6;
export const clamp = (v: number, a: number, b: number) => v < a ? a : v > b ? b : v;
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const wrap = (a: number) => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };
export const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** rotate a toward b by at most `max` radians */
export const turnTo = (a: number, b: number, max: number) => { const d = wrap(b - a); return wrap(a + clamp(d, -max, max)); };
export class Rng { s: number; constructor(seed: number) { this.s = seed >>> 0 || 1; }
  next() { let t = (this.s = (this.s + 0x6d2b79f5) >>> 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  range(a: number, b: number) { return a + (b - a) * this.next(); }
  gauss() { return Math.sqrt(-2 * Math.log(1 - this.next())) * Math.cos(TAU * this.next()); } }

/** cumulative root motion at time t, out = [fwd, left]. The rig owns the curve so planted feet and root agree. */
export function rootAt(m: Move, t: number, out: [number, number]) { sampleRoot(m, t, out); return out; }

/** squared distance between segments pq and rs; the closest point on rs goes to out */
export function segSeg(p: Vec3, q: Vec3, r: Vec3, s: Vec3, out: Vec3): number {
  const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], vx = s[0] - r[0], vy = s[1] - r[1], vz = s[2] - r[2];
  const wx = p[0] - r[0], wy = p[1] - r[1], wz = p[2] - r[2];
  const a = ux * ux + uy * uy + uz * uz, e = vx * vx + vy * vy + vz * vz, f = vx * wx + vy * wy + vz * wz;
  let S = 0, T = 0;
  if (a < EPS && e < EPS) { /* points */ } else if (a < EPS) T = clamp(f / e, 0, 1);
  else { const c = ux * wx + uy * wy + uz * wz;
    if (e < EPS) S = clamp(-c / a, 0, 1);
    else { const b = ux * vx + uy * vy + uz * vz, den = a * e - b * b;
      S = den > EPS ? clamp((b * f - c * e) / den, 0, 1) : 0; T = (b * S + f) / e;
      if (T < 0) { T = 0; S = clamp(-c / a, 0, 1); } else if (T > 1) { T = 1; S = clamp((b - c) / a, 0, 1); } } }
  out[0] = r[0] + vx * T; out[1] = r[1] + vy * T; out[2] = r[2] + vz * T;
  const dx = p[0] + ux * S - out[0], dy = p[1] + uy * S - out[1], dz = p[2] + uz * S - out[2];
  return dx * dx + dy * dy + dz * dz;
}
export interface Capsule { a: Vec3; b: Vec3; r: number; part: string }
const A: Vec3 = [0, 0, 0], B: Vec3 = [0, 0, 0], O: Vec3 = [0, 0, 0];
/** swept weapon segment (prev → now, 4 sub-samples) against capsules. Returns the capsule index or -1; `at` = contact point */
export function sweep(a: Vec3, b: Vec3, pa: Vec3, pb: Vec3, r: number, caps: Capsule[], n: number, at: Vec3): number {
  for (let k = 1; k <= 4; k++) { const t = k / 4;
    for (let c = 0; c < 3; c++) { A[c] = pa[c] + (a[c] - pa[c]) * t; B[c] = pb[c] + (b[c] - pb[c]) * t; }
    let best = 1e9, bi = -1;
    for (let i = 0; i < n; i++) { const cp = caps[i], rr = r + cp.r, d = segSeg(A, B, cp.a, cp.b, O);
      if (d < rr * rr && d < best) { best = d; bi = i; at[0] = O[0]; at[1] = O[1]; at[2] = O[2]; } }
    if (bi >= 0) { // move the point to the surface facing the blade
      const cp = caps[bi]; let mx = (A[0] + B[0]) / 2 - at[0], my = 0, mz = (A[2] + B[2]) / 2 - at[2]; const l = Math.hypot(mx, my, mz) || 1; at[0] += mx / l * cp.r; at[2] += mz / l * cp.r; return bi; }
  }
  return -1;
}
