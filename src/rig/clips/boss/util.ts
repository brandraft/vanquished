// Small vocabulary for authoring the boss: directions by angle instead of by vector.
import { sampleRoot, tangents, hermite, type ClipBook, type ClipDef } from '../../clip.ts';
import type { Key } from '../../pose.ts';
import type { Move } from '../../../core/moves.ts';
import type { V3 } from '../../skeleton.ts';
const D = Math.PI / 180, r = (x: number) => Math.round(x * 1e4) / 1e4;
/** v given in a frame turned by `yaw` degrees (usually the rib-cage yaw) -> root axes */
export const at = (yaw: number, x: number, y: number, z: number): V3 => { const c = Math.cos(yaw * D), s = Math.sin(yaw * D); return [r(x * c + z * s), y, r(-x * s + z * c)]; };
/** direction at heading `yaw` (0 ahead, + to his left) raised by `el` degrees */
export const dir = (yaw: number, el: number): V3 => { const c = Math.cos(el * D); return [r(Math.sin(yaw * D) * c), r(Math.sin(el * D)), r(Math.cos(yaw * D) * c)]; };
/** weapon pointing at heading/elevation, its edge (or the plane of the banner) facing sideways along a horizontal cut. s = 1 travels to his left, -1 to his right; tilt raises the edge */
export const cut = (yaw: number, el: number, s = 1, tilt = 0) => ({ tip: dir(yaw, el), edge: [r(Math.cos(yaw * D) * s), Math.tan(tilt * D), r(-Math.sin(yaw * D) * s)] as V3 });
/** weapon swinging in a vertical plane at heading `yaw`; angle from straight up, + falls forward. Edge leads the fall. */
export const chop = (deg: number, yaw = 0) => { const a = 90 - deg; const t = dir(yaw, a), e = dir(yaw, a - 90); return { tip: t, edge: e }; };

/** a stretch of time in which a foot stands on one spot; `home` = its place under the body (defaults to the clip's), `lift` = height of the step that ends there */
export type Plant = [from: number, to: number, home?: V3, lift?: number];
/** Keys for a turning body whose feet really step: plants = [from, to] intervals in which each foot stands on one spot of the ground and pivots on its ball. */
export function whirl(move: Move, turn: [number, number][], plantL: Plant[], plantR: Plant[], home: { L: V3; R: V3 }, dt = 1 / 30): [number, Key][] {
  const T = Float64Array.from(turn, k => k[0]), V = Float64Array.from(turn, k => k[1]), tr = { at: 0, n: 1, t: T, v: V, m: tangents(T, V, 1, false), k: 0 }, o = new Float64Array(1), rt = [0, 0], u = 1.88;
  const yaw = (t: number) => { hermite(o, tr, t); return o[0]; }, clampT = (t: number) => Math.min(move.dur, Math.max(0, t));
  const C = (t: number) => { sampleRoot(move, clampT(t), rt); return [rt[1] / u, rt[0] / u]; };
  const rot = (x: number, z: number, d: number) => [x * Math.cos(d * D) + z * Math.sin(d * D), -x * Math.sin(d * D) + z * Math.cos(d * D)];
  const foot = (t: number, pl: Plant[], h0: V3): [number, number, number, number, number] => {
    const y = yaw(clampT(t)), c = C(t);
    const planted = (p: Plant) => { const h = p[2] ?? h0, mid = p[0] < 0 ? 0 : p[1] > 8 ? move.dur : (p[0] + p[1]) / 2, ym = yaw(mid), cm = C(mid), w = rot(h[0], h[1], ym), l = rot(cm[0] + w[0] - c[0], cm[1] + w[1] - c[1], -y), d = ym - y; return [l[0], l[1], h[2] + Math.sign(d) * Math.max(0, Math.abs(d) - 38), d] as const; };
    const i = pl.findIndex(p => t <= p[1]), p = pl[i];
    if (t >= p[0]) { const a = planted(p); return [r(a[0]), r(a[1]), 0, r(a[2]), Math.min(30, Math.abs(a[3]) * 0.3)]; }
    const a = pl[i - 1], q = (t - a[1]) / (p[0] - a[1]), e = q * q * (3 - 2 * q), A = planted(a), B = planted(p), far = 1 + 0.25 * Math.sin(Math.PI * q);
    return [r((A[0] + (B[0] - A[0]) * e) * far), r((A[1] + (B[1] - A[1]) * e) * far), r((p[3] ?? 0.09) * Math.sin(Math.PI * q)), r(A[2] + (B[2] - A[2]) * e), 30 * (1 - q)];
  };
  const out: [number, Key][] = [], n = Math.round(move.dur / dt);
  for (let i = 0; i <= n; i++) { const t = (i / n) * move.dur; out.push([t, { turn: yaw(t), footL: foot(t, plantL, home.L), footR: foot(t, plantR, home.R) }]); }
  return out;
}
/** Steps for a sprint inside a clip: landing times per foot; each foot stands `stance` seconds and lands where the body will be above it. */
export function strides(move: Move, land: number[], x: number, off: number, stance = 0.12, lift = 0.24, z = 0.04): [number, number, number, number, number, number][] {
  const rt = [0, 0]; let from = off;
  return land.map(t => { sampleRoot(move, t + stance / 2, rt); const s: [number, number, number, number, number, number] = [from, t, x, r(rt[0] / 1.88 + z), 0, lift]; from = t + stance; return s; });
}

/** Grips are switches, not journeys: where attach / mainRoot / offRoot / the relaxed wrists change between two distant keys, hold the old value until `lag` seconds before the new one. */
const SWITCH = { attach: 0, mainRoot: 0, offRoot: 0, mainFree: 0, offFree: 0.35 } as const;
export const crisp = (b: ClipBook, lag = 0.26): ClipBook => {
  const one = (d: ClipDef): ClipDef => {
    const keys = [...d.keys].sort((p, q) => p[0] - q[0]), add: [number, Key][] = [];
    for (const c in SWITCH) { const n = c as keyof typeof SWITCH; let t0 = 0, v = SWITCH[n] as number;
      for (const [t, k] of keys) { const w = k[n]; if (w === undefined) continue; if (w !== v) { // a change of frame starts where the hand last had a place, so frame and place travel together
          const pos = n === 'mainRoot' ? 'main' : n === 'offRoot' ? 'off' : null, h = pos ? Math.max(t0, ...keys.filter(q => q[0] < t && q[1][pos]).map(q => q[0]), 0) : t - lag;
          if (h > t0 + 0.02) add.push([h, { [n]: v }]); } t0 = t; v = w; } }
    return { ...d, keys: [...keys, ...add] };
  };
  return Object.fromEntries(Object.entries(b).map(([n, d]) => [n, typeof d === 'function' ? (s: string) => one(d(s)) : one(d)]));
};
